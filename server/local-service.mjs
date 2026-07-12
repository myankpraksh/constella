import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Local POC implementation of the same service boundary as the Convex adapter.
 * It is intentionally honest about its scope: durable JSON on one machine, with
 * the exact five POC collections used by the Convex schema.
 */
export function createLocalRelayCrewService({ config, tts, renderer, blueskyPublisher, linkupSearcher }) {
  const store = createJsonStore(config.localStatePath);
  const receipts = new Map();

  async function getRun(runId) {
    const state = await store.read();
    const run = state.contentRuns.find((item) => item._id === required(runId, "run_id"));
    if (!run) throw httpError(404, "Run not found", "RUN_NOT_FOUND");
    return { ...run, run_id: run._id };
  }

  async function saveMedia(bytes, { id, extension }) {
    await mkdir(config.mediaDir, { recursive: true });
    const fileName = `${safeName(id)}${extension}`;
    const localPath = path.join(config.mediaDir, fileName);
    await writeFile(localPath, bytes);
    return {
      fileName,
      localPath,
      mediaUrl: `${config.localBaseUrl}/media/${encodeURIComponent(fileName)}`,
    };
  }

  return {
    mode: "local-poc",

    async researchWeb(body) {
      if (!linkupSearcher?.configured || typeof linkupSearcher.search !== "function") {
        throw httpError(503, "Linkup is not configured", "LINKUP_NOT_CONFIGURED");
      }
      return await linkupSearcher.search(body);
    },

    async journalEvent(body) {
      const summary = required(body.summary, "summary");
      const eventType = required(body.event_type, "event_type");
      return await store.update((state) => {
        const event = {
          _id: id("event"),
          workspaceId: config.workspaceId,
          source: "hermes",
          kind: eventType,
          summary,
          details: compactJson({ run_id: body.run_id, evidence_ids: body.evidence_ids, metadata: body.metadata }),
          occurredAt: Date.now(),
          createdAt: Date.now(),
        };
        state.journalEvents.push(event);
        return { event_id: event._id, id: event._id, status: "recorded" };
      });
    },

    async journalQuery(body) {
      const state = await store.read();
      const query = String(body.query ?? "").trim().toLowerCase();
      const types = new Set((body.event_types ?? []).map((value) => String(value).toLowerCase()));
      const events = state.journalEvents
        .filter((event) => {
          const details = parseDetails(event.details);
          if (body.run_id && details.run_id !== body.run_id) return false;
          if (types.size && !types.has(String(event.kind).toLowerCase())) return false;
          return !query || `${event.summary} ${event.details ?? ""}`.toLowerCase().includes(query);
        })
        .sort((a, b) => b.occurredAt - a.occurredAt)
        .slice(0, clampInteger(body.limit, 20, 1, 100));
      return { events: events.map((event) => ({ ...event, event_id: event._id })), count: events.length };
    },

    async createRun(body) {
      const title = required(body.title, "title");
      const brief = required(body.brief, "brief");
      const format = required(body.format, "format");
      return await store.update((state) => {
        const now = Date.now();
        const run = {
          _id: id("run"),
          workspaceId: config.workspaceId,
          runKey: `hermes-${now}-${randomUUID().slice(0, 8)}`,
          status: "selecting_story",
          stateVersion: 1,
          artifactVersion: 0,
          journalEventIds: Array.isArray(body.source_event_ids) ? body.source_event_ids : [],
          evidenceAssetIds: [],
          pendingAssetRequest: null,
          storyTitle: title,
          storyAngle: `[${format}] ${brief}`,
          createdAt: now,
          updatedAt: now,
        };
        state.contentRuns.push(run);
        return { ...run, run_id: run._id };
      });
    },

    getRun,

    async requestAsset(runId, body) {
      const description = required(body.description, "description");
      return await store.update((state) => {
        const run = requireRun(state, runId);
        if (!["selecting_story", "scripting"].includes(run.status)) {
          throw httpError(409, `Run cannot request an asset from ${run.status}`, "INVALID_RUN_TRANSITION");
        }
        const token = randomUUID();
        run.status = "waiting_for_asset";
        run.stateVersion += 1;
        run.pendingAssetRequest = {
          token,
          kind: body.asset_kind ?? "image_or_video",
          prompt: [description, body.why_needed, ...(body.acceptance_criteria ?? [])].filter(Boolean).join("\n"),
          requestedAt: Date.now(),
        };
        run.updatedAt = Date.now();
        return { run_id: runId, status: run.status, request_token: token, blocking: body.blocking !== false };
      });
    },

    /** JSON-only POC ingestion endpoint used by the Telegram adapter or curl. */
    async ingestAsset(body) {
      const bytes = await readAssetBytes(body, config);
      const assetId = id("asset");
      const extension = safeExtension(body.file_name, body.content_type, body.kind);
      const saved = await saveMedia(bytes, { id: assetId, extension });
      return await store.update((state) => {
        const waiting = state.contentRuns.filter((run) => run.status === "waiting_for_asset");
        let run = null;
        if (body.run_id) run = waiting.find((item) => item._id === body.run_id) ?? null;
        else if (body.correlation_token) run = waiting.find((item) => item.pendingAssetRequest?.token === body.correlation_token) ?? null;
        else if (waiting.length === 1) [run] = waiting;
        const asset = {
          _id: assetId,
          workspaceId: config.workspaceId,
          source: body.source ?? "telegram",
          sourceAssetId: body.source_asset_id ?? assetId,
          kind: normalizeAssetKind(body.kind, body.content_type),
          purpose: body.purpose ?? "evidence",
          contentType: body.content_type ?? contentTypeFor(extension),
          fileName: saved.fileName,
          sizeBytes: bytes.byteLength,
          externalUrl: saved.mediaUrl,
          localPath: saved.localPath,
          contentRunId: run?._id,
          correlationToken: body.correlation_token,
          createdAt: Date.now(),
        };
        state.assets.push(asset);
        if (run) {
          run.evidenceAssetIds.push(asset._id);
          run.status = "scripting";
          run.stateVersion += 1;
          run.pendingAssetRequest = null;
          run.updatedAt = Date.now();
        }
        return {
          asset_id: asset._id,
          content_run_id: run?._id ?? null,
          run_id: run?._id ?? null,
          status: run ? "asset_attached" : "asset_stored",
          media_url: saved.mediaUrl,
        };
      });
    },

    async narrate(runId, body) {
      const script = required(body.script, "script");
      const run = await getRun(runId);
      if (run.status === "waiting_for_asset") {
        throw httpError(409, "The requested evidence must be attached before narration", "ASSET_REQUIRED");
      }
      if (!["selecting_story", "scripting", "generating_audio"].includes(run.status)) {
        throw httpError(409, `Run cannot generate narration from ${run.status}`, "INVALID_RUN_TRANSITION");
      }
      const ttsResult = await tts({ script, voice: body.voice, language: body.language ?? "en", pace: body.pace ?? "natural" });
      const audio = Buffer.isBuffer(ttsResult) ? ttsResult : ttsResult.audio;
      if (!Buffer.isBuffer(audio)) throw new Error("ElevenLabs TTS returned invalid audio");
      const assetId = id("asset");
      const saved = await saveMedia(audio, { id: assetId, extension: ".mp3" });
      await store.update((state) => {
        const current = requireRun(state, runId);
        current.script = script;
        current.caption = current.caption ?? script.slice(0, 280);
        current.status = "generating_audio";
        current.stateVersion += 1;
        current.narrationAssetId = assetId;
        current.updatedAt = Date.now();
        state.assets.push({
          _id: assetId, workspaceId: config.workspaceId, source: "elevenlabs",
          sourceAssetId: assetId, kind: "audio", purpose: "narration",
          contentType: "audio/mpeg", fileName: saved.fileName, sizeBytes: audio.byteLength,
          externalUrl: saved.mediaUrl, localPath: saved.localPath, contentRunId: runId, createdAt: Date.now(),
        });
      });
      return { narration_id: assetId, asset_id: assetId, run_id: runId, status: "generated", media_url: saved.mediaUrl };
    },

    async render(runId, body) {
      const run = await getRun(runId);
      if (run.status !== "generating_audio") {
        throw httpError(409, `Run cannot render from ${run.status}`, "INVALID_RUN_TRANSITION");
      }
      const state = await store.read();
      const requestedIds = Array.isArray(body.asset_ids) && body.asset_ids.length ? body.asset_ids : run.evidenceAssetIds;
      if (!requestedIds.length) throw httpError(400, "asset_ids is required", "REQUIRED_FIELD");
      const assets = requestedIds.slice(0, 3).map((assetId) => {
        const asset = state.assets.find((item) => item._id === assetId && item.contentRunId === runId);
        if (!asset?.localPath || !existsSync(asset.localPath)) throw httpError(404, `Asset not found: ${assetId}`, "ASSET_NOT_FOUND");
        return asset.localPath;
      });
      const narrationId = body.narration_id ?? run.narrationAssetId;
      const narration = state.assets.find((item) => item._id === narrationId && item.contentRunId === runId);
      const renderWorkDir = path.join(config.workDir, safeName(runId));
      await mkdir(renderWorkDir, { recursive: true });
      const result = await renderer({
        run,
        assets,
        audioPath: narration?.localPath ?? null,
        captions: body.captions !== false,
        notes: body.render_notes,
        workDir: renderWorkDir,
      });
      const video = await readFile(result.outputPath);
      const assetId = id("asset");
      const saved = await saveMedia(video, { id: assetId, extension: ".mp4" });
      await store.update((next) => {
        const current = requireRun(next, runId);
        current.status = "awaiting_approval";
        current.stateVersion += 2;
        current.artifactVersion += 1;
        current.currentArtifactAssetId = assetId;
        current.updatedAt = Date.now();
        next.assets.push({
          _id: assetId, workspaceId: config.workspaceId, source: "renderer",
          sourceAssetId: assetId, kind: "rendered_video", purpose: "render",
          contentType: "video/mp4", fileName: saved.fileName, sizeBytes: video.byteLength,
          externalUrl: saved.mediaUrl, localPath: saved.localPath, contentRunId: runId,
          artifactVersion: current.artifactVersion, createdAt: Date.now(),
        });
      });
      return { render_id: assetId, asset_id: assetId, run_id: runId, status: "awaiting_approval", degraded: Boolean(result.degraded), media_url: saved.mediaUrl };
    },

    async approve(runId, body) {
      const receipt = randomUUID() + randomUUID().replaceAll("-", "");
      const approval = await store.update((state) => {
        const run = requireRun(state, runId);
        if (run.status !== "awaiting_approval" || !run.currentArtifactAssetId || !run.artifactVersion) {
          throw httpError(409, "Run has no current render awaiting approval", "RUN_NOT_AWAITING_APPROVAL");
        }
        requireApprovalArtifactVersion(body, run.artifactVersion);
        const existing = state.approvals.find((item) => item.contentRunId === runId && item.artifactVersion === run.artifactVersion);
        if (existing) return existing;
        const item = {
          _id: id("approval"), workspaceId: config.workspaceId, contentRunId: runId,
          artifactVersion: run.artifactVersion, artifactAssetId: run.currentArtifactAssetId,
          approvedBy: "telegram-human", channel: "telegram", approvedAt: Date.now(),
        };
        state.approvals.push(item);
        return item;
      });
      receipts.set(receipt, { approvalId: approval._id, runId, inUse: false });
      return { approval_id: approval._id, approval_receipt: receipt, status: "approved" };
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
        const result = await store.update(async (state) => {
          const run = requireRun(state, runId);
          const approval = state.approvals.find((item) => item._id === capability.approvalId);
          if (!approval || approval.artifactVersion !== run.artifactVersion) {
            throw httpError(409, "Approval is stale for the current artifact", "STALE_APPROVAL");
          }

          let bluesky;
          if (publishToBluesky) {
            const artifact = state.assets.find((item) => item._id === approval.artifactAssetId);
            if (!artifact?.localPath || !String(artifact.contentType ?? "").startsWith("video/")) {
              throw httpError(409, "The approved Bluesky artifact must be a video", "BLUESKY_VIDEO_REQUIRED");
            }
            bluesky = await blueskyPublisher.publishVideo({
              text: body.caption ?? run.caption ?? run.storyTitle ?? "Constella build update",
              videoBytes: await readFile(artifact.localPath),
              contentType: artifact.contentType,
              alt: body.alt ?? run.storyTitle ?? "Constella build update",
            });
          }

          // The local public journal is created for every channel and remains the source of truth.
          const slug = `${safeName(run.storyTitle).toLowerCase().replaceAll("_", "-")}-${run.artifactVersion}-${randomUUID().slice(0, 6)}`;
          const publication = {
            _id: id("publication"), workspaceId: config.workspaceId, contentRunId: runId,
            approvalId: approval._id, artifactAssetId: run.currentArtifactAssetId,
            publicSlug: slug, channel: publishToBluesky ? "bluesky" : (body.channel ?? "build-in-public"),
            caption: body.caption ?? run.caption, status: "published", publishedAt: Date.now(),
            ...(bluesky ? { externalUri: bluesky.uri, externalUrl: bluesky.url } : {}),
          };
          state.publications.push(publication);
          run.status = "published";
          run.stateVersion += 1;
          run.updatedAt = Date.now();
          const publicUrl = `${config.localBaseUrl}/reels/${encodeURIComponent(slug)}`;
          return {
            run_id: runId,
            publication_id: publication._id,
            status: publication.status,
            public_url: publicUrl,
            url: bluesky?.url ?? publicUrl,
            ...(bluesky ? { channel: "bluesky", external_url: bluesky.url, bluesky } : {}),
          };
        });
        receipts.delete(receipt);
        return result;
      } catch (error) {
        capability.inUse = false;
        throw error;
      }
    },

    async getPublication(slug) {
      const state = await store.read();
      const publication = state.publications.find((item) => item.publicSlug === slug);
      if (!publication) throw httpError(404, "Publication not found", "NOT_FOUND");
      const run = requireRun(state, publication.contentRunId);
      const asset = state.assets.find((item) => item._id === publication.artifactAssetId);
      return { publication, run, asset };
    },
  };
}

function createJsonStore(filePath) {
  let loaded = false;
  let state;
  let queue = Promise.resolve();
  async function ensureLoaded() {
    if (loaded) return;
    try { state = normalizeState(JSON.parse(await readFile(filePath, "utf8"))); }
    catch (error) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
      state = normalizeState({});
    }
    loaded = true;
  }
  return {
    async read() { await queue; await ensureLoaded(); return structuredClone(state); },
    async update(operation) {
      let result;
      const task = queue.catch(() => undefined).then(async () => {
        await ensureLoaded();
        const next = structuredClone(state);
        result = await operation(next);
        await mkdir(path.dirname(filePath), { recursive: true });
        const temporary = `${filePath}.${process.pid}.tmp`;
        await writeFile(temporary, JSON.stringify(next, null, 2));
        await rename(temporary, filePath);
        state = next;
      });
      queue = task.catch(() => undefined);
      await task;
      return result;
    },
  };
}

function normalizeState(value) {
  return {
    journalEvents: Array.isArray(value.journalEvents) ? value.journalEvents : [],
    assets: Array.isArray(value.assets) ? value.assets : [],
    contentRuns: Array.isArray(value.contentRuns) ? value.contentRuns : [],
    approvals: Array.isArray(value.approvals) ? value.approvals : [],
    publications: Array.isArray(value.publications) ? value.publications : [],
  };
}

async function readAssetBytes(body, config) {
  let bytes;
  if (body.data_base64) {
    bytes = Buffer.from(body.data_base64, "base64");
  } else if (body.file_path) {
    const candidate = path.resolve(body.file_path);
    const allowedRoot = `${path.resolve(config.assetRoot)}${path.sep}`.toLowerCase();
    if (!`${candidate}${path.sep}`.toLowerCase().startsWith(allowedRoot)) {
      throw httpError(403, "file_path must be inside the Constella workspace", "ASSET_PATH_REJECTED");
    }
    bytes = await readFile(candidate);
  } else if (body.url) {
    const url = new URL(body.url);
    if (!['http:', 'https:'].includes(url.protocol)) throw httpError(400, "url must be HTTP(S)", "INVALID_ASSET_URL");
    const response = await fetch(url);
    if (!response.ok) throw httpError(400, `Asset download failed (${response.status})`, "ASSET_DOWNLOAD_FAILED");
    bytes = Buffer.from(await response.arrayBuffer());
  } else {
    throw httpError(400, "One of data_base64, file_path, or url is required", "REQUIRED_FIELD");
  }
  if (!bytes.length || bytes.byteLength > 30 * 1024 * 1024) throw httpError(413, "Asset must be 1 byte to 30 MB", "ASSET_SIZE_REJECTED");
  return bytes;
}

function safeExtension(fileName, contentType, kind) {
  const fromName = path.extname(String(fileName ?? "")).toLowerCase();
  if (/^\.(png|jpe?g|webp|gif|svg|mp4|mov|webm|mp3|wav|m4a)$/.test(fromName)) return fromName;
  if (contentType === "image/png") return ".png";
  if (contentType === "image/svg+xml") return ".svg";
  if (contentType?.startsWith("image/")) return ".jpg";
  if (contentType?.startsWith("video/") || kind === "video") return ".mp4";
  if (contentType?.startsWith("audio/") || kind === "audio") return ".mp3";
  return ".bin";
}

function normalizeAssetKind(kind, contentType) {
  if (["image", "video", "audio"].includes(kind)) return kind;
  if (contentType?.startsWith("video/")) return "video";
  if (contentType?.startsWith("audio/")) return "audio";
  return "image";
}
function contentTypeFor(extension) {
  return extension === ".mp4" ? "video/mp4" : extension === ".mp3" ? "audio/mpeg" : extension === ".svg" ? "image/svg+xml" : extension === ".png" ? "image/png" : "image/jpeg";
}
function requireRun(state, runId) {
  const run = state.contentRuns.find((item) => item._id === runId);
  if (!run) throw httpError(404, "Run not found", "RUN_NOT_FOUND");
  return run;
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
function id(prefix) { return `${prefix}_${randomUUID()}`; }
function safeName(value) { return String(value).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100); }
function compactJson(value) { const filtered = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)); return Object.keys(filtered).length ? JSON.stringify(filtered) : undefined; }
function parseDetails(value) { try { return JSON.parse(value ?? "{}"); } catch { return {}; } }
function clampInteger(value, fallback, min, max) { const number = Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback; return Math.min(Math.max(number, min), max); }
