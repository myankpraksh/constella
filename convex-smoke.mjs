import { ConvexHttpClient } from "convex/browser";
import { readFile } from "node:fs/promises";

import { api } from "./convex/_generated/api.js";

const client = new ConvexHttpClient(
  process.env.CONVEX_URL ?? "http://127.0.0.1:3210",
);
const envFile = await readFile(new URL("./.env.local", import.meta.url), "utf8").catch(() => "");
const bridgeSecret =
  process.env.CONSTELLA_BRIDGE_SECRET ??
  envFile.match(/^CONSTELLA_BRIDGE_SECRET=(.+)$/m)?.[1].trim();
if (!bridgeSecret || bridgeSecret.length < 32) {
  throw new Error("CONSTELLA_BRIDGE_SECRET is required for the trusted Convex smoke test");
}
const authenticated = (input = {}) => ({ bridgeSecret, ...input });
const timestamp = Date.now();

const eventId = await client.action(api.bridge.recordJournal, authenticated({
  source: "system",
  sourceEventId: `smoke-event-${timestamp}`,
  kind: "milestone",
  summary: "Convex vertical smoke test",
  occurredAt: timestamp,
}));
const runId = await client.action(api.bridge.createRun, authenticated({
  runKey: `smoke-run-${timestamp}`,
  requestSequence: 1,
  journalEventIds: [eventId],
}));
await client.action(api.bridge.saveStory, authenticated({
  contentRunId: runId,
  expectedStateVersion: 0,
  title: "Constella smoke reel",
  angle: "Deterministic autonomy with explicit approval",
}));
const correlationToken = `asset-${timestamp}`;
await client.action(api.bridge.requestAsset, authenticated({
  contentRunId: runId,
  expectedStateVersion: 1,
  token: correlationToken,
  kind: "image_or_video",
  prompt: "Send one build image or video",
}));
const evidence = await client.action(api.bridge.ingestAsset, authenticated({
  source: "manual",
  sourceAssetId: `evidence-${timestamp}`,
  kind: "image",
  purpose: "evidence",
  externalUrl: "https://example.invalid/evidence.jpg",
  correlationToken,
}));
await client.action(api.bridge.saveScript, authenticated({
  contentRunId: runId,
  expectedStateVersion: 3,
  script: "We turned a Telegram journal into an approved reel.",
  caption: "Constella builds in public with Hermes.",
}));
const narration = await client.action(api.bridge.ingestAsset, authenticated({
  source: "elevenlabs",
  sourceAssetId: `narration-${timestamp}`,
  kind: "audio",
  purpose: "narration",
  externalUrl: "https://example.invalid/narration.mp3",
}));
await client.action(api.bridge.attachNarration, authenticated({
  contentRunId: runId,
  expectedStateVersion: 4,
  assetId: narration.assetId,
}));
const render = await client.action(api.bridge.ingestAsset, authenticated({
  source: "renderer",
  sourceAssetId: `render-${timestamp}`,
  kind: "rendered_video",
  purpose: "render",
  externalUrl: "https://example.invalid/reel.mp4",
}));
await client.action(api.bridge.attachRender, authenticated({
  contentRunId: runId,
  expectedStateVersion: 5,
  assetId: render.assetId,
}));
const awaiting = await client.query(api.runs.get, { contentRunId: runId });
if (
  !awaiting ||
  awaiting.status !== "awaiting_approval" ||
  !awaiting.currentArtifactAssetId
) {
  throw new Error("Run did not reach awaiting_approval");
}
const approvalId = await client.action(api.bridge.approveArtifact, authenticated({
  contentRunId: runId,
  artifactVersion: awaiting.artifactVersion,
  artifactAssetId: awaiting.currentArtifactAssetId,
  approvalKey: `approval-${timestamp}`,
  approvedBy: "convex-smoke",
  channel: "system_test",
}));
const publication = await client.action(api.bridge.publishApproved, authenticated({
  approvalId,
  idempotencyKey: `publish-${timestamp}`,
}));
const published = await client.query(api.runs.get, { contentRunId: runId });

console.log(
  JSON.stringify(
    {
      eventId,
      runId,
      evidenceAttachedTo: evidence.contentRunId,
      awaitingStatus: awaiting.status,
      awaitingStateVersion: awaiting.stateVersion,
      artifactVersion: awaiting.artifactVersion,
      approvalId,
      publicationId: publication._id,
      publicationSlug: publication.publicSlug,
      publishedStatus: published?.status,
      publishedStateVersion: published?.stateVersion,
    },
    null,
    2,
  ),
);
