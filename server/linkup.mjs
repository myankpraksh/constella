const DEFAULT_ENDPOINT = "https://api.linkup.so/v1/search";
const DEPTHS = new Set(["fast", "standard", "deep"]);

/**
 * Typed Linkup boundary used by Hermes through the loopback Constella bridge.
 * The provider key stays server-side; model-visible inputs are deliberately
 * limited to a query, search depth, result cap, and optional domain filters.
 */
export function createLinkupSearcher({
  apiKey = process.env.LINKUP_API_KEY,
  fetchImpl = globalThis.fetch,
  endpoint = DEFAULT_ENDPOINT,
} = {}) {
  const key = String(apiKey ?? "").trim();

  return {
    configured: Boolean(key),

    async search(input = {}) {
      if (!key) throw providerError(503, "Linkup is not configured", "LINKUP_NOT_CONFIGURED");
      const query = requiredText(input.query, "query", 600);
      const depth = DEPTHS.has(input.depth) ? input.depth : "standard";
      const maxResults = clampInteger(input.maxResults ?? input.max_results, 5, 1, 10);
      const includeDomains = cleanDomains(input.includeDomains ?? input.include_domains);
      const excludeDomains = cleanDomains(input.excludeDomains ?? input.exclude_domains);
      const body = {
        q: query,
        depth,
        outputType: "sourcedAnswer",
        maxResults,
        ...(includeDomains.length ? { includeDomains } : {}),
        ...(excludeDomains.length ? { excludeDomains } : {}),
      };

      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            authorization: `Bearer ${key}`,
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(45_000),
        });
      } catch {
        throw providerError(502, "Linkup search could not be reached", "LINKUP_UNAVAILABLE");
      }
      if (!response.ok) {
        throw providerError(502, `Linkup search failed (${response.status})`, "LINKUP_UPSTREAM_ERROR");
      }

      let payload;
      try { payload = await response.json(); }
      catch { throw providerError(502, "Linkup returned an invalid response", "LINKUP_INVALID_RESPONSE"); }

      const sources = normalizeSources(payload.sources ?? payload.results, maxResults);
      return {
        provider: "linkup",
        query,
        depth,
        answer: cleanText(payload.answer, 8_000),
        sources,
        source_count: sources.length,
        usage: {
          cost_usd: depth === "deep" ? 0.055 : 0.006,
          cost_source: "linkup-search-sourcedAnswer-public-rate-card-2026-07",
        },
      };
    },
  };
}

function normalizeSources(value, limit) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const url = safeHttpUrl(item.url);
    if (!url) return [];
    return [{
      name: cleanText(item.name ?? item.title, 300) || new URL(url).hostname,
      url,
      snippet: cleanText(item.snippet ?? item.content, 2_000),
    }];
  });
}

function cleanDomains(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item ?? "").trim().toLowerCase())
    .filter((item) => /^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(item)))]
    .slice(0, 10);
}

function requiredText(value, name, maxLength) {
  const text = String(value ?? "").trim();
  if (!text) throw providerError(400, `${name} is required`, "REQUIRED_FIELD");
  if (text.length > maxLength) throw providerError(400, `${name} is too long`, "INVALID_FIELD");
  return text;
}
function cleanText(value, maxLength) { return typeof value === "string" ? value.trim().slice(0, maxLength) : ""; }
function safeHttpUrl(value) {
  try { const url = new URL(String(value)); return ["http:", "https:"].includes(url.protocol) ? url.href : null; }
  catch { return null; }
}
function clampInteger(value, fallback, min, max) {
  const number = Number.isFinite(Number(value)) ? Math.floor(Number(value)) : fallback;
  return Math.min(Math.max(number, min), max);
}
function providerError(statusCode, message, code) { return Object.assign(new Error(message), { statusCode, code }); }
