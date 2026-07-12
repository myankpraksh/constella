import assert from "node:assert/strict";
import test from "node:test";
import { createLinkupSearcher } from "../linkup.mjs";

test("Linkup adapter keeps credentials server-side and returns normalized citations", async () => {
  const calls = [];
  const searcher = createLinkupSearcher({
    apiKey: "server-only-key",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({
        answer: "Teams are adopting approval-gated agent workflows.",
        sources: [
          { name: "Primary source", url: "https://example.com/report", snippet: "A current source." },
          { name: "Unsafe", url: "javascript:alert(1)", snippet: "discard me" },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const result = await searcher.search({
    query: "What changed in agentic social publishing?",
    depth: "standard",
    max_results: 4,
    include_domains: ["example.com", "EXAMPLE.COM", "https://invalid.example/path"],
  });

  assert.equal(searcher.configured, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.linkup.so/v1/search");
  assert.equal(calls[0].options.headers.authorization, "Bearer server-only-key");
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    q: "What changed in agentic social publishing?",
    depth: "standard",
    outputType: "sourcedAnswer",
    maxResults: 4,
    includeDomains: ["example.com"],
  });
  assert.equal(result.provider, "linkup");
  assert.equal(result.usage.cost_usd, 0.006);
  assert.match(result.usage.cost_source, /public-rate-card/);
  assert.equal(result.source_count, 1);
  assert.equal(result.sources[0].url, "https://example.com/report");
  assert.doesNotMatch(JSON.stringify(result), /server-only-key/);
});

test("Linkup adapter fails closed without configuration and redacts upstream bodies", async () => {
  const missing = createLinkupSearcher({ apiKey: "" });
  await assert.rejects(() => missing.search({ query: "current context" }), (error) => error.code === "LINKUP_NOT_CONFIGURED");

  const failing = createLinkupSearcher({
    apiKey: "secret",
    fetchImpl: async () => new Response("provider-internal-secret", { status: 401 }),
  });
  await assert.rejects(
    () => failing.search({ query: "current context" }),
    (error) => error.code === "LINKUP_UPSTREAM_ERROR" && !error.message.includes("provider-internal-secret"),
  );
});
