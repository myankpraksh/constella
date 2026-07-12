import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConvexHttpClient } from "convex/browser";
import { createBridgeServer, createCliRenderer, createElevenLabsTts, createRelayCrewService } from "./bridge.mjs";
import { createBlueskyPublisher } from "./bluesky.mjs";
import { createLinkupSearcher } from "./linkup.mjs";
import { createLocalRelayCrewService } from "./local-service.mjs";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(serverDir, "..");
await loadEnv(path.join(rootDir, ".env.local"));

// RELAYCREW_API_BASE_URL is this bridge, never the Convex endpoint.
const convexUrl = firstEnv("CONVEX_URL", "NEXT_PUBLIC_CONVEX_URL");

const host = "127.0.0.1";
const port = numberEnv("RELAYCREW_BRIDGE_PORT", 8787);
const localBaseUrl = `http://${host}:${port}`;
const config = {
  workspaceId: process.env.RELAYCREW_WORKSPACE_ID?.trim(),
  apiToken: process.env.RELAYCREW_API_TOKEN?.trim(),
  convexBridgeSecret: process.env.CONSTELLA_BRIDGE_SECRET,
  convexSiteUrl: (process.env.CONVEX_SITE_URL || convexUrl?.replace(".cloud", ".site") || localBaseUrl).trim(),
  elevenLabsApiKey: process.env.ELEVENLABS_API_KEY?.trim(),
  elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID?.trim(),
  localBaseUrl,
  mediaDir: path.join(serverDir, "media"),
  workDir: path.join(serverDir, ".work"),
  renderCli: path.join(rootDir, "render", "src", "cli.js"),
  renderTimeoutMs: numberEnv("RELAYCREW_RENDER_TIMEOUT_MS", 180_000),
  localStatePath: path.join(serverDir, ".data", "state.json"),
  assetRoot: rootDir,
};
const tts = createElevenLabsTts(config);
const renderer = createCliRenderer(config);
const blueskyPublisher = createBlueskyPublisher();
const linkupSearcher = createLinkupSearcher({ apiKey: process.env.LINKUP_API_KEY });
let service;
if (convexUrl) {
  if (!config.convexBridgeSecret || config.convexBridgeSecret.length < 32) {
    throw new Error("Convex mode requires CONSTELLA_BRIDGE_SECRET (at least 32 characters) in both the bridge and Convex environments.");
  }
  let api;
  try {
    ({ api } = await import("../convex/_generated/api.js"));
  } catch (error) {
    try {
      await readFile(path.join(rootDir, "convex", "_generated", "api.js"), "utf8");
      ({ anyApi: api } = await import("convex/server"));
    } catch {
      throw new Error("Convex is configured but generated API is missing. Run Convex codegen first.", { cause: error });
    }
  }
  service = createRelayCrewService({ convex: new ConvexHttpClient(convexUrl), api, config, tts, renderer, blueskyPublisher, linkupSearcher });
} else {
  service = createLocalRelayCrewService({ config, tts, renderer, blueskyPublisher, linkupSearcher });
}
const server = createBridgeServer({ service, config });
server.listen(port, host, () => console.log(`[constella] listening on ${localBaseUrl}/api/hermes (${service.mode ?? "convex"})`));

async function loadEnv(file) {
  let source;
  try { source = await readFile(file, "utf8"); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}
function firstEnv(...names) { for (const name of names) if (process.env[name]?.trim()) return process.env[name].trim(); return undefined; }
function numberEnv(name, fallback) { const value = Number(process.env[name]); return Number.isFinite(value) && value > 0 ? value : fallback; }
