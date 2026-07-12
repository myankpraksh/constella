import assert from "node:assert/strict";
import test from "node:test";

import { createBlueskyPublisher } from "../bluesky.mjs";

test("publishes an approved video through createSession, uploadBlob, and createRecord", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("com.atproto.server.createSession")) {
      return jsonResponse({ accessJwt: "access-token", did: "did:plc:constella" });
    }
    if (url.endsWith("com.atproto.repo.uploadBlob")) {
      return jsonResponse({ blob: { $type: "blob", ref: { $link: "bafy-video" }, mimeType: "video/mp4", size: 5 } });
    }
    return jsonResponse({ uri: "at://did:plc:constella/app.bsky.feed.post/3ltest", cid: "bafy-post" });
  };
  const publisher = createBlueskyPublisher({
    fetchImpl,
    env: { BLUESKY_HANDLE: "constella.test", BLUESKY_APP_PASSWORD: "test-app-password" },
    now: () => new Date("2026-07-12T12:00:00.000Z"),
  });

  const result = await publisher.publishVideo({
    text: "Constella shipped a human-approved build update.",
    videoBytes: Buffer.from("video"),
    alt: "A short build-in-public demo",
  });

  assert.equal(publisher.configured, true);
  assert.equal(calls.length, 3);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    identifier: "constella.test",
    password: "test-app-password",
  });
  assert.equal(calls[1].options.headers.authorization, "Bearer access-token");
  assert.equal(calls[1].options.headers["content-type"], "video/mp4");
  assert.deepEqual(calls[1].options.body, Buffer.from("video"));
  const createRecord = JSON.parse(calls[2].options.body);
  assert.equal(createRecord.repo, "did:plc:constella");
  assert.equal(createRecord.collection, "app.bsky.feed.post");
  assert.equal(createRecord.record.$type, "app.bsky.feed.post");
  assert.equal(createRecord.record.embed.$type, "app.bsky.embed.video");
  assert.equal(createRecord.record.embed.video.ref.$link, "bafy-video");
  assert.equal(createRecord.record.createdAt, "2026-07-12T12:00:00.000Z");
  assert.equal(result.url, "https://bsky.app/profile/did%3Aplc%3Aconstella/post/3ltest");
  assert.equal(result.uri, "at://did:plc:constella/app.bsky.feed.post/3ltest");
});

test("fails closed when environment credentials are missing", async () => {
  let called = false;
  const publisher = createBlueskyPublisher({ fetchImpl: async () => { called = true; }, env: {} });
  assert.equal(publisher.configured, false);
  await assert.rejects(
    () => publisher.publishVideo({ text: "test", videoBytes: Buffer.from("video") }),
    (error) => error.code === "BLUESKY_NOT_CONFIGURED" && !error.message.includes("undefined"),
  );
  assert.equal(called, false);
});

test("does not include credential or upstream response bodies in failures", async () => {
  const secret = "must-not-leak";
  const publisher = createBlueskyPublisher({
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: secret }) }),
    env: { BLUESKY_HANDLE: "constella.test", BLUESKY_APP_PASSWORD: secret },
  });
  await assert.rejects(
    () => publisher.publishVideo({ text: "test", videoBytes: Buffer.from("video") }),
    (error) => error.code === "BLUESKY_SESSION_FAILED" && !error.message.includes(secret),
  );
});

function jsonResponse(value, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value };
}
