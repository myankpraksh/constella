import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createBlueskyPublisher } from "../bluesky.mjs";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = path.resolve(serverDir, "..");
await loadEnv(path.join(rootDir, ".env.local"));

const metadataUrl = process.argv[2];
if (!metadataUrl || !/^https:\/\/[^/]+\.convex\.site\/api\/reels\//.test(metadataUrl)) {
  throw new Error("Pass an approved Constella Convex /api/reels/ URL");
}

const metadataResponse = await fetch(metadataUrl, { headers: { accept: "application/json" } });
if (!metadataResponse.ok) throw new Error(`Approved artifact metadata returned HTTP ${metadataResponse.status}`);
const artifact = await metadataResponse.json();
if (!artifact?.slug || !artifact?.mediaUrl || artifact.artifactVersion < 1 || !artifact.publishedAt) {
  throw new Error("The URL is not an approved, published Constella artifact");
}

const videoResponse = await fetch(artifact.mediaUrl);
if (!videoResponse.ok) throw new Error(`Approved video returned HTTP ${videoResponse.status}`);
const contentType = videoResponse.headers.get("content-type") || "video/mp4";
const videoBytes = Buffer.from(await videoResponse.arrayBuffer());

const result = await createBlueskyPublisher().publishVideo({
  text: artifact.caption || artifact.title,
  videoBytes,
  contentType,
  alt: artifact.title || "Constella approved build update",
});

console.log(`BLUESKY_PUBLISHED ${result.url}`);

async function loadEnv(file) {
  const source = await readFile(file, "utf8");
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
