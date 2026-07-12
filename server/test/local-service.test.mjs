import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalRelayCrewService } from "../local-service.mjs";

test("local POC executes evidence -> narration -> render -> approval -> publish", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "relaycrew-local-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = {
    workspaceId: "demo",
    localBaseUrl: "http://127.0.0.1:8787",
    mediaDir: path.join(root, "media"),
    workDir: path.join(root, "work"),
    localStatePath: path.join(root, "state.json"),
    assetRoot: root,
  };
  const service = createLocalRelayCrewService({
    config,
    tts: async () => Buffer.from("real-tts-adapter-boundary"),
    renderer: async ({ workDir }) => {
      const outputPath = path.join(workDir, "result.mp4");
      await writeFile(outputPath, Buffer.from("real-renderer-adapter-boundary"));
      return { outputPath, degraded: false };
    },
  });

  const run = await service.createRun({ title: "One hour ship", brief: "We built the agent", format: "reel" });
  const request = await service.requestAsset(run.run_id, { asset_kind: "image", description: "Send a screenshot" });
  const ingested = await service.ingestAsset({
    data_base64: Buffer.from("image-bytes").toString("base64"),
    file_name: "proof.png",
    content_type: "image/png",
    correlation_token: request.request_token,
  });
  assert.equal(ingested.run_id, run.run_id);

  const narration = await service.narrate(run.run_id, { script: "We turned a build log into a finished reel." });
  const rendered = await service.render(run.run_id, { asset_ids: [ingested.asset_id], narration_id: narration.asset_id });
  assert.equal(rendered.status, "awaiting_approval");
  const current = await service.getRun(run.run_id);
  await assert.rejects(
    () => service.approve(run.run_id, { artifact_version: current.artifactVersion + 1 }),
    (error) => error.code === "APPROVAL_ARTIFACT_MISMATCH",
  );
  const approval = await service.approve(run.run_id, { artifact_version: current.artifactVersion });
  assert.ok(approval.approval_receipt);
  const publication = await service.publish(run.run_id, { approval_receipt: approval.approval_receipt });
  assert.match(publication.public_url, /\/reels\//);
  await assert.rejects(
    () => service.publish(run.run_id, { approval_receipt: approval.approval_receipt }),
    (error) => error.code === "APPROVAL_REQUIRED",
  );
  assert.equal((await service.getRun(run.run_id)).status, "published");
});
