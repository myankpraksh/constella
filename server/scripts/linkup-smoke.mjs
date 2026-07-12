import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLinkupSearcher } from "../linkup.mjs";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = path.resolve(serverDir, "..");
const source = await readFile(path.join(rootDir, ".env.local"), "utf8");
const apiKey = envValue(source, "LINKUP_API_KEY");
if (!apiKey) throw new Error("LINKUP_API_KEY is missing from .env.local");

const result = await createLinkupSearcher({ apiKey }).search({
  query: "What is Hermes Agent by Nous Research? Find current official or primary sources.",
  depth: "standard",
  max_results: 3,
  include_domains: ["nousresearch.com", "github.com"],
});
if (!result.answer || result.source_count < 1) throw new Error("Linkup returned no sourced result");
console.log(`LINKUP_LIVE_OK provider=${result.provider} sources=${result.source_count} answer_chars=${result.answer.length}`);

function envValue(sourceText, name) {
  const prefix = `${name}=`;
  const line = sourceText.split(/\r?\n/).find((value) => value.trim().startsWith(prefix));
  if (!line) return "";
  let value = line.trim().slice(prefix.length).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return value;
}
