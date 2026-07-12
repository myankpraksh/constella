import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBridgeServer, createElevenLabsTts, createRelayCrewService } from "../bridge.mjs";

test("Convex service fails closed without a server-held bridge capability", () => {
  assert.throws(
    () => createRelayCrewService({
      convex: {}, api: {}, config: {}, tts: async () => Buffer.alloc(0), renderer: async () => ({}),
    }),
    /capability is not configured/,
  );
});

test("provider telemetry records Linkup cost and measured latency against the run", async () => {
  const recordTelemetry = Symbol("recordTelemetry");
  const receipts = [];
  const service = createRelayCrewService({
    convex: {
      action: async (ref, args) => {
        assert.equal(ref, recordTelemetry);
        receipts.push(args);
      },
    },
    api: { bridge: { recordTelemetry } },
    config: { convexBridgeSecret: "s".repeat(32) },
    tts: async () => Buffer.alloc(0),
    renderer: async () => ({}),
    linkupSearcher: {
      configured: true,
      search: async () => ({
        provider: "linkup",
        answer: "Grounded",
        sources: [],
        usage: { cost_usd: 0.006, cost_source: "linkup-public-rate-card" },
      }),
    },
  });
  const result = await service.researchWeb({ query: "current context", run_id: "run-1" });
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].contentRunId, "run-1");
  assert.equal(receipts[0].provider, "linkup");
  assert.equal(receipts[0].costUsd, 0.006);
  assert.ok(receipts[0].completedAt >= receipts[0].startedAt);
  assert.equal(result.telemetry.cost_usd, 0.006);
});

test("ElevenLabs adapter converts provider character-cost into a dollar receipt", async () => {
  const priorFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(Buffer.from("audio"), {
      status: 200,
      headers: { "character-cost": "125" },
    });
  try {
    const tts = createElevenLabsTts({
      elevenLabsApiKey: "test-key",
      elevenLabsVoiceId: "voice-1",
    });
    const result = await tts({ script: "hello", pace: "natural" });
    assert.deepEqual(result.audio, Buffer.from("audio"));
    assert.equal(result.usage.characterCost, 125);
    assert.equal(result.usage.costUsd, 0.0125);
    assert.match(result.usage.costSource, /character-cost-header/);
  } finally {
    globalThis.fetch = priorFetch;
  }
});

async function fixture(overrides = {}) {
  const service = {
    journalEvent: async (body) => ({ event_id: body.event_type }),
    journalQuery: async () => ({ events: [] }),
    researchWeb: async (body) => ({ provider: "linkup", answer: body.query, sources: [] }),
    createRun: async () => ({ _id: "run-1" }),
    getRun: async (id) => ({ _id: id }),
    requestAsset: async () => ({}), narrate: async () => ({}), render: async () => ({}),
    approve: async () => ({ status: "approved", approval_receipt: "opaque" }),
    publish: async () => ({ status: "published" }),
    ...overrides,
  };
  const config = { localBaseUrl: "http://127.0.0.1", mediaDir: ".", workspaceId: "demo", apiToken: undefined };
  const server = createBridgeServer({ service, config });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test("health and Hermes route payloads", async (t) => {
  const { server, base } = await fixture();
  t.after(() => server.close());
  assert.equal((await requestJson(`${base}/health`)).body.ok, true);
  const response = await requestJson(`${base}/api/hermes/journal/events`, {
    method: "POST", headers: { "content-type": "application/json", "x-relaycrew-workspace": "demo" },
    body: { event_type: "decision", summary: "ship" },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.event_id, "decision");

  const research = await requestJson(`${base}/api/hermes/research/search`, {
    method: "POST", headers: { "content-type": "application/json", "x-relaycrew-workspace": "demo" },
    body: { query: "current agent publishing context", depth: "standard" },
  });
  assert.equal(research.status, 200);
  assert.equal(research.body.provider, "linkup");
  assert.equal(research.body.answer, "current agent publishing context");
});

test("workspace mismatch fails closed", async (t) => {
  const { server, base } = await fixture();
  t.after(() => server.close());
  const response = await requestJson(`${base}/api/hermes/runs/run-1`);
  assert.equal(response.status, 403);
  assert.equal(response.body.code, "WORKSPACE_REJECTED");
});

test("publish errors are returned without leaking internals", async (t) => {
  const { server, base } = await fixture({ publish: async () => { const error = new Error("missing receipt"); error.statusCode = 403; error.code = "APPROVAL_REQUIRED"; throw error; } });
  t.after(() => server.close());
  const response = await requestJson(`${base}/api/hermes/runs/run-1/publish`, {
    method: "POST", headers: { "content-type": "application/json", "x-relaycrew-workspace": "demo" }, body: {},
  });
  assert.equal(response.status, 403);
  assert.equal(response.body.code, "APPROVAL_REQUIRED");
});

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const body = options.body === undefined ? null : JSON.stringify(options.body);
    const request = httpRequest(url, {
      method: options.method ?? "GET",
      headers: { ...(options.headers ?? {}), ...(body ? { "content-length": Buffer.byteLength(body) } : {}) },
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode, body: raw ? JSON.parse(raw) : {} });
      });
    });
    request.on("error", reject);
    if (body) request.end(body); else request.end();
  });
}

test("service rejects absent receipts and consumes valid receipts once", async () => {
  const refs = {
    runs: { get: Symbol("get") },
    bridge: { approveArtifact: Symbol("approve"), publishApproved: Symbol("publish") },
  };
  const convex = {
    query: async () => ({ _id: "run-1", status: "awaiting_approval", stateVersion: 4, artifactVersion: 1, currentArtifactAssetId: "asset-1" }),
    action: async (ref, args) => {
      assert.equal(args.bridgeSecret, "s".repeat(32));
      if (ref === refs.bridge.approveArtifact) return "approval-1";
      assert.equal(ref, refs.bridge.publishApproved);
      return { _id: "publication-1", publicSlug: "demo-v1", status: "published" };
    },
  };
  const service = createRelayCrewService({
    convex, api: refs,
    config: { convexSiteUrl: "https://demo.convex.site", convexBridgeSecret: "s".repeat(32) },
    tts: async () => Buffer.alloc(0), renderer: async () => ({}),
  });
  await assert.rejects(() => service.publish("run-1", { approval_receipt: "absent" }), (error) => error.code === "APPROVAL_REQUIRED");
  await assert.rejects(
    () => service.approve("run-1", { artifact_version: 2 }),
    (error) => error.code === "APPROVAL_ARTIFACT_MISMATCH",
  );
  const approved = await service.approve("run-1", { artifact_version: 1, approval_notes: "reviewed", evidence_ids: ["asset-1"] });
  const published = await service.publish("run-1", { approval_receipt: approved.approval_receipt });
  assert.equal(published.public_url, "https://demo.convex.site/reels/demo-v1");
  await assert.rejects(() => service.publish("run-1", { approval_receipt: approved.approval_receipt }), (error) => error.code === "APPROVAL_REQUIRED");
});

test("channel=bluesky remains approval-gated and publishes the approved video through the adapter", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "constella-bluesky-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const mediaDir = path.join(root, "media");
  await mkdir(mediaDir, { recursive: true });
  await writeFile(path.join(mediaDir, "approved.mp4"), Buffer.from("approved-video"));
  const refs = {
    runs: { get: Symbol("get") },
    assets: { forRun: Symbol("assets") },
    bridge: { approveArtifact: Symbol("approve"), publishApproved: Symbol("publish") },
  };
  const run = {
    _id: "run-1", status: "awaiting_approval", stateVersion: 4, artifactVersion: 1,
    currentArtifactAssetId: "asset-1", caption: "Human-approved caption", storyTitle: "Constella ship",
  };
  const artifact = {
    _id: "asset-1", contentType: "video/mp4", fileName: "approved.mp4",
    externalUrl: "http://127.0.0.1/media/approved.mp4",
  };
  const convex = {
    query: async (ref) => ref === refs.runs.get ? run : [artifact],
    action: async (ref, args) => {
      assert.equal(args.bridgeSecret, "s".repeat(32));
      if (ref === refs.bridge.approveArtifact) return "approval-1";
      assert.equal(ref, refs.bridge.publishApproved);
      return { _id: "publication-1", publicSlug: "constella-v1", status: "published" };
    },
  };
  const calls = [];
  const blueskyPublisher = {
    configured: true,
    publishVideo: async (input) => {
      calls.push(input);
      return { channel: "bluesky", status: "published", uri: "at://approved", cid: "cid", url: "https://bsky.app/profile/did/post/rkey" };
    },
  };
  const service = createRelayCrewService({
    convex, api: refs, blueskyPublisher,
    config: {
      convexSiteUrl: "https://demo.convex.site", localBaseUrl: "http://127.0.0.1",
      mediaDir, workDir: path.join(root, "work"), convexBridgeSecret: "s".repeat(32),
    },
    tts: async () => Buffer.alloc(0), renderer: async () => ({}),
  });

  await assert.rejects(
    () => service.publish("run-1", { channel: "bluesky", approval_receipt: "not-approved" }),
    (error) => error.code === "APPROVAL_REQUIRED",
  );
  assert.equal(calls.length, 0);
  const approval = await service.approve("run-1", { artifact_version: 1 });
  const publication = await service.publish("run-1", { channel: "bluesky", approval_receipt: approval.approval_receipt });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].videoBytes, Buffer.from("approved-video"));
  assert.equal(calls[0].text, "Human-approved caption");
  assert.equal(publication.public_url, "https://demo.convex.site/reels/constella-v1");
  assert.equal(publication.external_url, "https://bsky.app/profile/did/post/rkey");
});
