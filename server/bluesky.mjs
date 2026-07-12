const BLUESKY_SERVICE = "https://bsky.social";
const MAX_POST_GRAPHEMES = 300;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/**
 * Minimal AT Protocol publisher. Credentials are intentionally read only from
 * the supplied environment (process.env in production) and are never returned
 * or included in errors.
 */
export function createBlueskyPublisher({
  fetchImpl = globalThis.fetch,
  env = process.env,
  now = () => new Date(),
} = {}) {
  const handle = env.BLUESKY_HANDLE?.trim();
  const appPassword = env.BLUESKY_APP_PASSWORD?.trim();

  return Object.freeze({
    configured: Boolean(handle && appPassword),

    async publishVideo({ text, videoBytes, contentType = "video/mp4", alt = "" }) {
      if (!handle || !appPassword) {
        throw adapterError("BLUESKY_NOT_CONFIGURED", "Bluesky publishing is not configured");
      }
      if (typeof fetchImpl !== "function") {
        throw adapterError("BLUESKY_FETCH_UNAVAILABLE", "Bluesky publishing transport is unavailable");
      }

      const video = toBytes(videoBytes);
      if (!video.byteLength || video.byteLength > MAX_VIDEO_BYTES) {
        throw adapterError("BLUESKY_VIDEO_SIZE_REJECTED", "Bluesky video must be between 1 byte and 50 MB");
      }
      if (!String(contentType).toLowerCase().startsWith("video/")) {
        throw adapterError("BLUESKY_VIDEO_TYPE_REJECTED", "Bluesky media must use a video content type");
      }

      const session = await requestJson(fetchImpl, "/xrpc/com.atproto.server.createSession", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: handle, password: appPassword }),
      }, "BLUESKY_SESSION_FAILED");
      if (!session.accessJwt || !session.did) {
        throw adapterError("BLUESKY_SESSION_INVALID", "Bluesky returned an invalid session");
      }

      const uploaded = await requestJson(fetchImpl, "/xrpc/com.atproto.repo.uploadBlob", {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.accessJwt}`,
          "content-type": contentType,
        },
        body: video,
      }, "BLUESKY_UPLOAD_FAILED");
      if (!uploaded.blob) {
        throw adapterError("BLUESKY_UPLOAD_INVALID", "Bluesky returned an invalid video upload");
      }

      const record = {
        $type: "app.bsky.feed.post",
        text: truncateGraphemes(String(text ?? "").trim(), MAX_POST_GRAPHEMES),
        createdAt: now().toISOString(),
        embed: {
          $type: "app.bsky.embed.video",
          video: uploaded.blob,
          ...(String(alt).trim() ? { alt: truncateGraphemes(String(alt).trim(), 1000) } : {}),
        },
      };
      const created = await requestJson(fetchImpl, "/xrpc/com.atproto.repo.createRecord", {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.accessJwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          repo: session.did,
          collection: "app.bsky.feed.post",
          record,
        }),
      }, "BLUESKY_POST_FAILED");
      if (!created.uri || !created.cid) {
        throw adapterError("BLUESKY_POST_INVALID", "Bluesky returned an invalid post response");
      }

      return Object.freeze({
        channel: "bluesky",
        status: "published",
        uri: created.uri,
        cid: created.cid,
        url: publicPostUrl(session.did, created.uri),
      });
    },
  });
}

async function requestJson(fetchImpl, pathname, options, code) {
  let response;
  try {
    response = await fetchImpl(`${BLUESKY_SERVICE}${pathname}`, options);
  } catch {
    throw adapterError(code, "Bluesky request failed");
  }
  if (!response?.ok) {
    const status = Number.isInteger(response?.status) ? response.status : 502;
    throw adapterError(code, `Bluesky request failed (${status})`);
  }
  try {
    return await response.json();
  } catch {
    throw adapterError(code, "Bluesky returned an invalid response");
  }
}

function toBytes(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  throw adapterError("BLUESKY_VIDEO_REQUIRED", "Bluesky video bytes are required");
}

function truncateGraphemes(value, limit) {
  if (!value) return "";
  if (typeof Intl.Segmenter !== "function") {
    const points = Array.from(value);
    return points.length <= limit ? value : `${points.slice(0, limit - 1).join("")}…`;
  }
  const segments = Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value), (item) => item.segment);
  return segments.length <= limit ? value : `${segments.slice(0, limit - 1).join("")}…`;
}

function publicPostUrl(did, uri) {
  const rkey = String(uri).split("/").at(-1);
  return `https://bsky.app/profile/${encodeURIComponent(did)}/post/${encodeURIComponent(rkey)}`;
}

function adapterError(code, message) {
  return Object.assign(new Error(message), { code, statusCode: code === "BLUESKY_NOT_CONFIGURED" ? 503 : 502 });
}
