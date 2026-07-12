import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import path from "node:path";

const JSON_LIMIT = 35 * 1024 * 1024;
const KIND_MAP = new Map([
  ["milestone", "milestone"], ["decision", "decision"],
  ["blocker", "blocker"], ["lesson", "lesson"],
]);
const ASSET_KIND_MAP = new Map([
  ["image", "image"], ["video", "video"], ["audio", "any"],
  ["image_or_video", "image_or_video"],
]);

export function createRelayCrewService({ convex, api, config, tts, renderer, blueskyPublisher, linkupSearcher }) {
  if (!config.convexBridgeSecret || config.convexBridgeSecret.length < 32) {
    throw new Error("Convex bridge capability is not configured");
  }
  const authenticated = (input = {}) => ({ bridgeSecret: config.convexBridgeSecret, ...input });
  const receipts = new Map();
  const localAssets = new Map();

  async function recordTelemetry(contentRunId, step) {
    if (!contentRunId) return;
    try {
      await convex.action(api.bridge.recordTelemetry, authenticated({
        contentRunId,
        stepKey: step.stepKey,
        actorRole: step.actorRole ?? "correspondent",
        operation: step.operation,
        provider: step.provider,
        startedAt: step.startedAt,
        completedAt: step.completedAt,
        costUsd: step.costUsd,
        costSource: step.costSource,
        status: step.status ?? "ok",
      }));
    } catch (error) {
      // A telemetry outage must not duplicate an already-paid provider action.
      console.warn(`[constella] telemetry receipt failed: ${safeError(error)}`);
    }
  }

  async function getRun(runId) {
    const run = await convex.query(api.runs.get, { contentRunId: required(runId, "run_id") });
    if (!run) throw httpError(404, "Run not found", "RUN_NOT_FOUND");
    return { ...run, run_id: run._id };
  }

  async function uploadAsset(bytes, metadata) {
    const uploadUrl = await convex.action(api.bridge.generateUploadUrl, authenticated());
    const uploaded = await fetch(uploadUrl, {
      method: "POST",
      headers: { "content-type": metadata.contentType },
      body: bytes,
    });
    if (!uploaded.ok) throw new Error(`Convex upload failed (${uploaded.status})`);
    const { storageId } = await uploaded.json();
    if (!storageId) throw new Error("Convex upload did not return a storageId");
    return await convex.action(api.bridge.ingestAsset, authenticated({
      source: metadata.source,
      sourceAssetId: metadata.sourceAssetId,
      kind: metadata.kind,
      purpose: metadata.purpose,
      storageId,
      externalUrl: metadata.externalUrl,
      contentType: metadata.contentType,
      fileName: metadata.fileName,
      sizeBytes: bytes.byteLength,
      correlationToken: metadata.correlationToken,
      journalEventId: metadata.journalEventId,
    }));
  }

  return {
    async researchWeb(body) {
      const startedAt = Date.now();
      try {
        const result = await requireLinkup(linkupSearcher).search(body);
        const completedAt = Date.now();
        const usage = result.usage ?? {};
        await recordTelemetry(body.run_id, {
          stepKey: `linkup.${randomUUID()}`,
          operation: "research-current-context",
          provider: "linkup",
          startedAt,
          completedAt,
          costUsd: usage.cost_usd ?? 0,
          costSource: usage.cost_source ?? "linkup/provider-cost-unreported",
        });
        return {
          ...result,
          telemetry: {
            latency_ms: completedAt - startedAt,
            cost_usd: usage.cost_usd ?? null,
            cost_source: usage.cost_source ?? "linkup/provider-cost-unreported",
          },
        };
      } catch (error) {
        const completedAt = Date.now();
        await recordTelemetry(body.run_id, {
          stepKey: `linkup.${randomUUID()}`,
          operation: "research-current-context",
          provider: "linkup",
          startedAt,
          completedAt,
          costUsd: 0,
          costSource: "linkup/failed-requests-not-charged",
          status: "error",
        });
        throw error;
      }
    },

    async journalEvent(body) {
      required(body.event_type, "event_type");
      required(body.summary, "summary");
      const details = compactJson({
        event_type: body.event_type,
        run_id: body.run_id,
        evidence_ids: body.evidence_ids,
        metadata: body.metadata,
      });
      const eventId = await convex.action(api.bridge.recordJournal, authenticated({
        source: "system",
        sourceEventId: randomUUID(),
        kind: KIND_MAP.get(String(body.event_type).toLowerCase()) ?? "progress",
        summary: body.summary.trim(),
        details,
        occurredAt: Date.now(),
      }));
      return { event_id: eventId, id: eventId, status: "recorded" };
    },

    async journalQuery(body) {
      const limit = clampInteger(body.limit, 20, 1, 100);
      let events = await convex.query(api.journal.recent, { limit: Math.min(limit * 5, 200) });
      const query = String(body.query ?? "").trim().toLowerCase();
      const types = new Set((body.event_types ?? []).map((value) => String(value).toLowerCase()));
      events = events.filter((event) => {
        const details = parseDetails(event.details);
        if (body.run_id && details.run_id !== body.run_id) return false;
        if (types.size && !types.has(String(details.event_type ?? event.kind).toLowerCase())) return false;
        if (query && !`${event.summary} ${event.details ?? ""}`.toLowerCase().includes(query)) return false;
        return true;
      }).slice(0, limit);
      return { events: events.map((event) => ({ ...event, event_id: event._id })), count: events.length };
    },

    async createRun(body) {
      required(body.title, "title");
      required(body.brief, "brief");
      required(body.format, "format");
      const runKey = `hermes-${Date.now()}-${randomUUID().slice(0, 8)}`;
      const runId = await convex.action(api.bridge.createRun, authenticated({
        runKey,
        requestSequence: Date.now(),
        journalEventIds: body.source_event_ids ?? [],
      }));
      await convex.action(api.bridge.saveStory, authenticated({
        contentRunId: runId,
        expectedStateVersion: 0,
        title: body.title,
        angle: `[${body.format}] ${body.brief}`,
      }));
      return await getRun(runId);
    },

    getRun,

    async requestAsset(runId, body) {
      const run = await getRun(runId);
      required(body.description, "description");
      const token = randomUUID();
      const prompt = [body.description, body.why_needed, ...(body.acceptance_criteria ?? [])]
        .filter(Boolean).join("\n");
      await convex.action(api.bridge.requestAsset, authenticated({
        contentRunId: runId,
        expectedStateVersion: run.stateVersion,
        token,
        kind: ASSET_KIND_MAP.get(body.asset_kind) ?? "any",
        prompt,
      }));
      return { run_id: runId, status: "waiting_for_asset", request_token: token, blocking: body.blocking !== false };
    },

    /** JSON upload boundary used by the Telegram adapter and the local demo. */
    async ingestAsset(body) {
      const bytes = await readIncomingAsset(body, config);
      const sourceAssetId = body.source_asset_id?.trim() || `upload-${randomUUID()}`;
      const extension = incomingExtension(body.file_name, body.content_type, body.kind);
      const fileName = `${safeName(sourceAssetId)}${extension}`;
      await mkdir(config.mediaDir, { recursive: true });
      const localPath = path.join(config.mediaDir, fileName);
      await writeFile(localPath, bytes);
      const externalUrl = `${config.localBaseUrl}/media/${encodeURIComponent(fileName)}`;
      const ingested = await uploadAsset(bytes, {
        source: normalizeIncomingSource(body.source),
        sourceAssetId,
        kind: normalizeIncomingKind(body.kind, body.content_type),
        purpose: normalizeIncomingPurpose(body.purpose),
        contentType: body.content_type ?? incomingContentType(extension),
        fileName,
        externalUrl,
        correlationToken: body.correlation_token,
        journalEventId: body.journal_event_id,
      });
      localAssets.set(String(ingested.assetId), localPath);
      return {
        asset_id: ingested.assetId,
        content_run_id: ingested.contentRunId ?? null,
        run_id: ingested.contentRunId ?? null,
        status: ingested.contentRunId ? "asset_attached" : "asset_stored",
        media_url: externalUrl,
      };
    },

    async narrate(runId, body) {
      required(body.script, "script");
      let run = await getRun(runId);
      await convex.action(api.bridge.saveScript, authenticated({
        contentRunId: runId,
        expectedStateVersion: run.stateVersion,
        script: body.script,
        caption: run.caption ?? body.script.slice(0, 280),
      }));
      const ttsStartedAt = Date.now();
      const ttsResult = await tts({
        script: body.script,
        voice: body.voice,
        language: body.language ?? "en",
        pace: body.pace ?? "natural",
      });
      const ttsCompletedAt = Date.now();
      const audio = Buffer.isBuffer(ttsResult) ? ttsResult : ttsResult.audio;
      const ttsUsage = Buffer.isBuffer(ttsResult) ? null : ttsResult.usage;
      if (!Buffer.isBuffer(audio)) throw new Error("ElevenLabs TTS returned invalid audio");
      await recordTelemetry(runId, {
        stepKey: `elevenlabs.tts.${run.stateVersion}`,
        operation: "generate-narration",
        provider: "elevenlabs",
        startedAt: ttsStartedAt,
        completedAt: ttsCompletedAt,
        costUsd: ttsUsage?.costUsd ?? 0,
        costSource: ttsUsage?.costSource ?? "elevenlabs/provider-cost-unreported",
      });
      const sourceAssetId = `tts-${randomUUID()}`;
      const fileName = `${sourceAssetId}.mp3`;
      const localPath = path.join(config.mediaDir, fileName);
      await mkdir(config.mediaDir, { recursive: true });
      await writeFile(localPath, audio);
      const externalUrl = `${config.localBaseUrl}/media/${encodeURIComponent(fileName)}`;
      const ingested = await uploadAsset(audio, {
        source: "elevenlabs", sourceAssetId, kind: "audio", purpose: "narration",
        contentType: "audio/mpeg", fileName, externalUrl,
      });
      localAssets.set(String(ingested.assetId), localPath);
      run = await getRun(runId);
      await convex.action(api.bridge.attachNarration, authenticated({
        contentRunId: runId,
        expectedStateVersion: run.stateVersion,
        assetId: ingested.assetId,
      }));
      return { narration_id: ingested.assetId, asset_id: ingested.assetId, run_id: runId, status: "generated", media_url: externalUrl };
    },

    async render(runId, body) {
      const run = await getRun(runId);
      const assetIds = body.asset_ids ?? [];
      if (!assetIds.length) throw httpError(400, "asset_ids is required", "REQUIRED_FIELD");
      const assets = await convex.query(api.assets.forRun, { contentRunId: runId });
      const byId = new Map(assets.map((asset) => [String(asset._id), asset]));
      const resolvedAssets = [];
      for (const id of assetIds.slice(0, 3)) {
        resolvedAssets.push(await resolveMediaPath(String(id), byId.get(String(id)), localAssets, config));
      }
      const narrationId = body.narration_id ?? run.narrationAssetId;
      const audioPath = narrationId ? await resolveMediaPath(String(narrationId), byId.get(String(narrationId)), localAssets, config, false) : null;
      const renderStartedAt = Date.now();
      const result = await renderer({
        run,
        assets: resolvedAssets,
        audioPath,
        captions: body.captions !== false,
        notes: body.render_notes,
        workDir: path.join(config.workDir, safeName(runId)),
      });
      const renderCompletedAt = Date.now();
      await recordTelemetry(runId, {
        stepKey: `hyperframes.render.${run.artifactVersion + 1}`,
        operation: "render-vertical-reel",
        provider: "hyperframes-on-oci-ampere",
        startedAt: renderStartedAt,
        completedAt: renderCompletedAt,
        costUsd: 0,
        costSource: "oci-ampere-always-free/no-incremental-render-charge",
      });
      const video = await readFile(result.outputPath);
      const sourceAssetId = `render-${randomUUID()}`;
      const fileName = `${sourceAssetId}.mp4`;
      const localPath = path.join(config.mediaDir, fileName);
      await mkdir(config.mediaDir, { recursive: true });
      await writeFile(localPath, video);
      const externalUrl = `${config.localBaseUrl}/media/${encodeURIComponent(fileName)}`;
      const ingested = await uploadAsset(video, {
        source: "renderer", sourceAssetId, kind: "rendered_video", purpose: "render",
        contentType: "video/mp4", fileName, externalUrl,
      });
      localAssets.set(String(ingested.assetId), localPath);
      const current = await getRun(runId);
      await convex.action(api.bridge.attachRender, authenticated({
        contentRunId: runId,
        expectedStateVersion: current.stateVersion,
        assetId: ingested.assetId,
      }));
      return { render_id: ingested.assetId, asset_id: ingested.assetId, run_id: runId, status: "awaiting_approval", degraded: Boolean(result.degraded), media_url: externalUrl };
    },

    async approve(runId, body) {
      const run = await getRun(runId);
      if (run.status !== "awaiting_approval" || !run.currentArtifactAssetId || !run.artifactVersion) {
        throw httpError(409, "Run has no current render awaiting approval", "RUN_NOT_AWAITING_APPROVAL");
      }
      requireApprovalArtifactVersion(body, run.artifactVersion);
      const approvalId = await convex.action(api.bridge.approveArtifact, authenticated({
        contentRunId: runId,
        artifactVersion: run.artifactVersion,
        artifactAssetId: run.currentArtifactAssetId,
        approvalKey: `hermes-${randomUUID()}`,
        approvedBy: "hermes-human-gate",
        channel: "dashboard",
      }));
      const receipt = randomUUID() + randomUUID().replaceAll("-", "");
      receipts.set(receipt, {
        approvalId,
        runId,
        idempotencyKey: `hermes-publish-${randomUUID()}`,
        inUse: false,
      });
      return { approval_id: approvalId, approval_receipt: receipt, status: "approved" };
    },

    async publish(runId, body) {
      const receipt = required(body.approval_receipt, "approval_receipt");
      const capability = receipts.get(receipt);
      if (!capability || capability.runId !== runId) {
        throw httpError(403, "Publishing blocked: missing, invalid, or consumed approval receipt", "APPROVAL_REQUIRED");
      }
      if (capability.inUse) {
        throw httpError(409, "Publishing is already in progress for this approval", "PUBLICATION_IN_PROGRESS");
      }
      const publishToBluesky = String(body.channel ?? "").trim().toLowerCase() === "bluesky";
      if (publishToBluesky && !blueskyPublisher?.configured) {
        throw httpError(503, "Bluesky publishing is not configured", "BLUESKY_NOT_CONFIGURED");
      }

      capability.inUse = true;
      try {
        let blueskyInput;
        if (publishToBluesky) {
          const run = await getRun(runId);
          const assets = await convex.query(api.assets.forRun, { contentRunId: runId });
          const artifact = assets.find((asset) => String(asset._id) === String(run.currentArtifactAssetId));
          if (!artifact || !String(artifact.contentType ?? "").startsWith("video/")) {
            throw httpError(409, "The approved Bluesky artifact must be a video", "BLUESKY_VIDEO_REQUIRED");
          }
          const videoPath = await resolveMediaPath(String(artifact._id), artifact, localAssets, config);
          blueskyInput = {
            text: body.caption ?? run.caption ?? run.storyTitle ?? "Constella build update",
            videoBytes: await readFile(videoPath),
            contentType: artifact.contentType,
            alt: body.alt ?? run.storyTitle ?? "Constella build update",
          };
        }

        // The durable public journal remains the source of truth for every publish.
        const publication = await convex.action(api.bridge.publishApproved, authenticated({
          approvalId: capability.approvalId,
          idempotencyKey: capability.idempotencyKey,
        }));
        const publicUrl = `${config.convexSiteUrl.replace(/\/$/, "")}/reels/${encodeURIComponent(publication.publicSlug)}`;
        const bluesky = publishToBluesky
          ? await blueskyPublisher.publishVideo(blueskyInput)
          : undefined;
        receipts.delete(receipt);
        return {
          run_id: runId,
          publication_id: publication._id,
          status: publication.status,
          public_url: publicUrl,
          url: bluesky?.url ?? publicUrl,
          ...(bluesky ? { channel: "bluesky", external_url: bluesky.url, bluesky } : {}),
        };
      } catch (error) {
        capability.inUse = false;
        throw error;
      }
    },
  };
}

export function createBridgeServer({ service, config }) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, config.localBaseUrl);
      if (request.method === "GET" && ["/health", "/api/hermes/health"].includes(url.pathname)) return sendJson(response, 200, { ok: true, service: "relaycrew-hermes-bridge", mode: service.mode ?? "convex" });
      if (request.method === "GET" && url.pathname.startsWith("/media/")) return serveMedia(response, url.pathname, config.mediaDir);
      if (request.method === "GET" && url.pathname.startsWith("/reels/") && service.getPublication) {
        const slug = decodeURIComponent(url.pathname.slice("/reels/".length));
        return servePublication(response, await service.getPublication(slug));
      }
      if (request.method === "GET" && url.pathname.startsWith("/api/reels/") && service.getPublication) {
        const slug = decodeURIComponent(url.pathname.slice("/api/reels/".length));
        return sendJson(response, 200, await service.getPublication(slug));
      }
      if (!url.pathname.startsWith("/api/hermes")) throw httpError(404, "Not found", "NOT_FOUND");
      authorize(request, config);
      const route = url.pathname.slice("/api/hermes".length) || "/";
      const body = request.method === "POST" ? await readJson(request) : {};
      let data;
      let status = 200;
      if (request.method === "POST" && route === "/journal/events") data = await service.journalEvent(body);
      else if (request.method === "POST" && route === "/journal/query") data = await service.journalQuery(body);
      else if (request.method === "POST" && route === "/research/search") data = await service.researchWeb(body);
      else if (request.method === "POST" && route === "/assets" && service.ingestAsset) { data = await service.ingestAsset(body); status = 201; }
      else if (request.method === "POST" && route === "/runs") { data = await service.createRun(body); status = 201; }
      else {
        const match = route.match(/^\/runs\/([^/]+)(?:\/(asset-requests|narrations|renders|approvals|publish))?$/);
        if (!match) throw httpError(404, "Not found", "NOT_FOUND");
        const runId = decodeURIComponent(match[1]);
        const action = match[2];
        if (request.method === "GET" && !action) data = await service.getRun(runId);
        else if (request.method === "POST" && action === "asset-requests") data = await service.requestAsset(runId, body);
        else if (request.method === "POST" && action === "narrations") data = await service.narrate(runId, body);
        else if (request.method === "POST" && action === "renders") data = await service.render(runId, body);
        else if (request.method === "POST" && action === "approvals") data = await service.approve(runId, body);
        else if (request.method === "POST" && action === "publish") data = await service.publish(runId, body);
        else throw httpError(405, "Method not allowed", "METHOD_NOT_ALLOWED");
      }
      sendJson(response, status, data);
    } catch (error) {
      const status = error.statusCode ?? 500;
      sendJson(response, status, { error: status === 500 ? "Constella bridge operation failed" : error.message, code: error.code ?? "INTERNAL_ERROR" });
      if (status === 500) console.error(`[constella] request failed: ${safeError(error)}`);
    }
  });
}

function requireLinkup(searcher) {
  if (!searcher?.configured || typeof searcher.search !== "function") {
    throw httpError(503, "Linkup is not configured", "LINKUP_NOT_CONFIGURED");
  }
  return searcher;
}

function servePublication(response, { publication, run, asset }) {
  const title = escapeHtml(run.storyTitle ?? "Constella update");
  const caption = escapeHtml(publication.caption ?? run.caption ?? "");
  const mediaUrl = escapeHtml(asset?.externalUrl ?? "");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;background:#090b14;color:#f7f7fb;font:16px system-ui;display:grid;min-height:100vh;place-items:center}.card{width:min(92vw,430px);padding:24px;border:1px solid #2c3150;border-radius:24px;background:#111528;box-shadow:0 24px 80px #0008}video{width:100%;border-radius:16px;background:#000}h1{font-size:1.5rem}p{color:#c7cae1;line-height:1.5}.tag{color:#87f5c6;font-weight:700}</style></head><body><main class="card"><div class="tag">Constella · approved by human</div><h1>${title}</h1><video src="${mediaUrl}" controls autoplay muted loop playsinline></video><p>${caption}</p></main></body></html>`;
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(html), "cache-control": "no-store" });
  response.end(html);
}

export function createElevenLabsTts(config) {
  return async ({ script, voice, pace }) => {
    const voiceId = config.voiceAliases?.[voice] ?? config.elevenLabsVoiceId;
    if (!config.elevenLabsApiKey || !voiceId) throw httpError(503, "ElevenLabs is not configured", "TTS_NOT_CONFIGURED");
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "audio/mpeg", "xi-api-key": config.elevenLabsApiKey },
      body: JSON.stringify({ text: script, model_id: "eleven_multilingual_v2", voice_settings: { speed: pace === "slow" ? 0.85 : pace === "fast" ? 1.15 : 1 } }),
    });
    if (!response.ok) throw new Error(`ElevenLabs TTS failed (${response.status})`);
    const rawCharacterCost = Number(response.headers.get("character-cost"));
    const characterCost =
      Number.isFinite(rawCharacterCost) && rawCharacterCost >= 0
        ? rawCharacterCost
        : Array.from(script).length;
    return {
      audio: Buffer.from(await response.arrayBuffer()),
      usage: {
        characterCost,
        // Multilingual v2 public PAYG rate: $0.10 per 1,000 characters.
        costUsd: Math.round(characterCost * 0.0001 * 1_000_000) / 1_000_000,
        costSource:
          response.headers.get("character-cost") !== null
            ? "elevenlabs-character-cost-header@$0.10-per-1k-multilingual-v2"
            : "elevenlabs-input-character-estimate@$0.10-per-1k-multilingual-v2",
      },
    };
  };
}

export function createCliRenderer(config) {
  return async ({ run, assets, audioPath, captions, notes, workDir }) => {
    await mkdir(workDir, { recursive: true });
    const outputPath = path.join(workDir, `render-${Date.now()}.mp4`);
    const inputPath = path.join(workDir, `input-${Date.now()}.json`);
    const script = run.script ?? notes ?? run.storyAngle ?? run.storyTitle;
    const input = {
      story: {
        title: run.storyTitle ?? "Constella update",
        hook: run.storyAngle ?? run.storyTitle ?? "Build update",
        narration: script,
        captions: captions ? splitCaptions(script) : [run.storyTitle ?? "Constella update"],
      },
      assets: assets.map((assetPath) => ({ path: assetPath, type: /\.(mp4|mov|webm)$/i.test(assetPath) ? "video" : "image", fit: "cover" })),
      audioPath: audioPath ?? null,
      outputPath,
      durationSeconds: 12,
    };
    await writeFile(inputPath, JSON.stringify(input, null, 2));
    const result = await runProcess(process.execPath, [config.renderCli, "render", inputPath, "--timeout", String(config.renderTimeoutMs)], path.dirname(config.renderCli), config.renderTimeoutMs + 10_000);
    const line = result.stdout.trim().split(/\r?\n/).at(-1);
    let report;
    try { report = JSON.parse(line); } catch { throw new Error("Renderer returned invalid output"); }
    const produced = report.outputPath ?? report.fallback?.outputPath;
    if (!produced || !existsSync(produced)) throw new Error("Renderer produced neither a render nor an MP4 fallback");
    return { outputPath: produced, degraded: Boolean(report.degraded) };
  };
}

async function resolveMediaPath(id, asset, localAssets, config, requiredAsset = true) {
  if (localAssets.has(id) && existsSync(localAssets.get(id))) return localAssets.get(id);
  if (asset?.externalUrl) {
    const url = new URL(asset.externalUrl);
    if (["127.0.0.1", "localhost"].includes(url.hostname) && url.pathname.startsWith("/media/")) {
      const candidate = path.join(config.mediaDir, path.basename(decodeURIComponent(url.pathname)));
      if (existsSync(candidate)) return candidate;
    }
    const response = await fetch(url);
    if (response.ok) {
      const extension = path.extname(asset.fileName ?? url.pathname) || ".bin";
      const target = path.join(config.workDir, "downloads", `${safeName(id)}${extension}`);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, Buffer.from(await response.arrayBuffer()));
      return target;
    }
  }
  if (!requiredAsset) return null;
  return path.join(config.workDir, "missing", `${safeName(id)}.png`);
}

function authorize(request, config) {
  if (config.workspaceId && request.headers["x-relaycrew-workspace"] !== config.workspaceId) throw httpError(403, "Workspace rejected", "WORKSPACE_REJECTED");
  if (config.apiToken) {
    const actual = request.headers.authorization ?? "";
    const expected = `Bearer ${config.apiToken}`;
    const a = Buffer.from(actual); const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw httpError(401, "Unauthorized", "UNAUTHORIZED");
  }
}

async function readJson(request) {
  const chunks = []; let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > JSON_LIMIT) throw httpError(413, "Request body too large", "BODY_TOO_LARGE");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw httpError(400, "Invalid JSON", "INVALID_JSON"); }
}

async function serveMedia(response, pathname, mediaDir) {
  const name = path.basename(decodeURIComponent(pathname));
  const target = path.join(mediaDir, name);
  if (!name || !existsSync(target)) return sendJson(response, 404, { error: "Media not found", code: "NOT_FOUND" });
  const info = await stat(target);
  const type = name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".mp4") ? "video/mp4" : "application/octet-stream";
  response.writeHead(200, { "content-type": type, "content-length": info.size, "cache-control": "private, max-age=3600" });
  createReadStream(target).pipe(response);
}

function runProcess(command, args, cwd, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = ""; let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`Renderer exited ${code}: ${stderr.slice(-500)}`)); });
  });
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body), "cache-control": "no-store" });
  response.end(body);
}

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw httpError(400, `${name} is required`, "REQUIRED_FIELD");
  return value.trim();
}

function requireApprovalArtifactVersion(body, currentArtifactVersion) {
  if (!Number.isSafeInteger(body?.artifact_version)) {
    throw httpError(400, "artifact_version is required for approval", "ARTIFACT_VERSION_REQUIRED");
  }
  if (body.artifact_version !== currentArtifactVersion) {
    throw httpError(409, "Approval does not match the current artifact version", "APPROVAL_ARTIFACT_MISMATCH");
  }
}
function httpError(statusCode, message, code) { return Object.assign(new Error(message), { statusCode, code }); }
function clampInteger(value, fallback, min, max) { const n = Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback; return Math.min(Math.max(n, min), max); }
function compactJson(value) { const filtered = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)); return Object.keys(filtered).length ? JSON.stringify(filtered) : undefined; }
function parseDetails(value) { try { return JSON.parse(value ?? "{}"); } catch { return {}; } }
function safeName(value) { return String(value).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100); }
function splitCaptions(text) { return String(text).split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 12).map((item) => item.slice(0, 180)).length ? String(text).split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 12).map((item) => item.slice(0, 180)) : ["Constella update"]; }
function safeError(error) { return `${error?.name ?? "Error"}${error?.code ? ` (${error.code})` : ""}`; }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]); }

async function readIncomingAsset(body, config) {
  let bytes;
  if (body.data_base64) {
    bytes = Buffer.from(body.data_base64, "base64");
  } else if (body.file_path) {
    const candidate = path.resolve(body.file_path);
    const root = path.resolve(config.assetRoot);
    const relative = path.relative(root, candidate);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw httpError(403, "file_path must be inside the Constella workspace", "ASSET_PATH_REJECTED");
    bytes = await readFile(candidate);
  } else if (body.url) {
    const url = new URL(body.url);
    if (!["http:", "https:"].includes(url.protocol)) throw httpError(400, "url must be HTTP(S)", "INVALID_ASSET_URL");
    const response = await fetch(url);
    if (!response.ok) throw httpError(400, `Asset download failed (${response.status})`, "ASSET_DOWNLOAD_FAILED");
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    throw httpError(400, "One of data_base64, file_path, or url is required", "REQUIRED_FIELD");
  }
  if (!bytes.length || bytes.byteLength > 30 * 1024 * 1024) throw httpError(413, "Asset must be 1 byte to 30 MB", "ASSET_SIZE_REJECTED");
  return bytes;
}
function incomingExtension(fileName, contentType, kind) {
  const extension = path.extname(String(fileName ?? "")).toLowerCase();
  if (/^\.(png|jpe?g|webp|gif|svg|mp4|mov|webm|mp3|wav|m4a)$/.test(extension)) return extension;
  if (contentType === "image/png") return ".png";
  if (contentType === "image/svg+xml") return ".svg";
  if (contentType?.startsWith("image/")) return ".jpg";
  if (contentType?.startsWith("video/") || kind === "video") return ".mp4";
  if (contentType?.startsWith("audio/") || kind === "audio") return ".mp3";
  return ".bin";
}
function normalizeIncomingSource(value) { return ["telegram", "github", "upload", "manual"].includes(value) ? value : "upload"; }
function normalizeIncomingKind(value, contentType) {
  if (["image", "video", "audio", "file"].includes(value)) return value;
  if (contentType?.startsWith("video/")) return "video";
  if (contentType?.startsWith("audio/")) return "audio";
  if (contentType?.startsWith("image/")) return "image";
  return "file";
}
function normalizeIncomingPurpose(value) { return ["evidence", "thumbnail", "other"].includes(value) ? value : "evidence"; }
function incomingContentType(extension) { return extension === ".mp4" ? "video/mp4" : extension === ".mp3" ? "audio/mpeg" : extension === ".svg" ? "image/svg+xml" : extension === ".png" ? "image/png" : extension === ".bin" ? "application/octet-stream" : "image/jpeg"; }
