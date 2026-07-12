import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { internalMutation, query, type MutationCtx } from "./_generated/server";
import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "./constants";
import { handoffPolicies, routeAgentTask } from "./lib/agency";
import { assertExpectedVersion, requireNonBlank } from "./lib/guards";
import { assertAgentRunning } from "./lib/operator";
import { assertRunTransition, nextStateVersion } from "./lib/workflow";
import { requestedAssetKindValidator } from "./validators";

async function requireRun(ctx: MutationCtx, id: Id<"contentRuns">) {
  const run = await ctx.db.get(id);
  if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) {
    throw new ConvexError({ code: "CONTENT_RUN_NOT_FOUND" });
  }
  return run;
}

export const create = internalMutation({
  args: {
    runKey: v.string(),
    requestSequence: v.number(),
    journalEventIds: v.array(v.id("journalEvents")),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const runKey = requireNonBlank(args.runKey, "runKey");
    const existing = await ctx.db
      .query("contentRuns")
      .withIndex("by_workspace_run_key", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("runKey", runKey),
      )
      .unique();
    if (existing) {
      const sameEvents =
        existing.journalEventIds.length === args.journalEventIds.length &&
        existing.journalEventIds.every((id, index) => id === args.journalEventIds[index]);
      if (existing.requestSequence !== args.requestSequence || !sameEvents) {
        throw new ConvexError({ code: "RUN_IDEMPOTENCY_CONFLICT", runKey });
      }
      return existing._id;
    }

    for (const id of args.journalEventIds) {
      const event = await ctx.db.get(id);
      if (!event || event.workspaceId !== DEMO_WORKSPACE_ID) {
        throw new ConvexError({ code: "JOURNAL_EVENT_NOT_FOUND", id });
      }
    }
    const now = Date.now();
    const contentRunId = await ctx.db.insert("contentRuns", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      runKey,
      status: "collecting",
      stateVersion: 0,
      requestSequence: args.requestSequence,
      artifactVersion: 0,
      journalEventIds: args.journalEventIds,
      evidenceAssetIds: [],
      pendingAssetRequest: null,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("agentHandoffs", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      contentRunId,
      managerRole: "supervisor",
      fromRole: "supervisor",
      toRole: routeAgentTask("content.make_post"),
      taskCategory: "content.make_post",
      currentTask: `Create an evidence-backed build story for ${runKey}`,
      recentJournalEventIds: args.journalEventIds,
      policyRefs: [...handoffPolicies("content.make_post")],
      status: "accepted",
      createdAt: now,
    });
    return contentRunId;
  },
});

export const saveStory = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    title: v.string(),
    angle: v.string(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    if (run.status === "collecting") {
      assertRunTransition(run.status, "selecting_story");
    } else if (run.status !== "selecting_story") {
      throw new ConvexError({ code: "RUN_NOT_EDITABLE", status: run.status });
    }
    await ctx.db.patch(run._id, {
      status: "selecting_story",
      stateVersion: nextStateVersion(run.stateVersion),
      storyTitle: requireNonBlank(args.title, "title"),
      storyAngle: requireNonBlank(args.angle, "angle"),
      updatedAt: Date.now(),
    });
  },
});

export const requestAsset = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    token: v.string(),
    kind: requestedAssetKindValidator,
    prompt: v.string(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    assertRunTransition(run.status, "waiting_for_asset");
    const duplicate = await ctx.db
      .query("contentRuns")
      .withIndex("by_workspace_chat_status", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("chatIdentity", DEMO_CHAT_IDENTITY)
          .eq("status", "waiting_for_asset"),
      )
      .collect();
    if (duplicate.some((candidate) => candidate._id !== run._id)) {
      throw new ConvexError({ code: "WAITING_RUN_ALREADY_OPEN" });
    }
    const now = Date.now();
    await ctx.db.patch(run._id, {
      status: "waiting_for_asset",
      stateVersion: nextStateVersion(run.stateVersion),
      pendingAssetRequest: {
        token: requireNonBlank(args.token, "token"),
        kind: args.kind,
        prompt: requireNonBlank(args.prompt, "prompt"),
        requestedAt: now,
      },
      updatedAt: now,
    });
  },
});

export const saveScript = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    script: v.string(),
    caption: v.string(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    if (run.status === "selecting_story") {
      assertRunTransition(run.status, "scripting");
    } else if (run.status !== "scripting") {
      throw new ConvexError({ code: "RUN_NOT_SCRIPTABLE", status: run.status });
    }
    await ctx.db.patch(run._id, {
      status: "scripting",
      stateVersion: nextStateVersion(run.stateVersion),
      script: requireNonBlank(args.script, "script"),
      caption: requireNonBlank(args.caption, "caption"),
      updatedAt: Date.now(),
    });
  },
});

export const attachNarration = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    assetId: v.id("assets"),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    assertRunTransition(run.status, "generating_audio");
    if (!run.script) throw new ConvexError({ code: "SCRIPT_REQUIRED" });
    const asset = await ctx.db.get(args.assetId);
    if (!asset || asset.workspaceId !== DEMO_WORKSPACE_ID || asset.kind !== "audio") {
      throw new ConvexError({ code: "VALID_NARRATION_ASSET_REQUIRED" });
    }
    if (asset.contentRunId && asset.contentRunId !== run._id) {
      throw new ConvexError({ code: "ASSET_ALREADY_ATTACHED" });
    }
    await ctx.db.patch(asset._id, { contentRunId: run._id, purpose: "narration" });
    await ctx.db.patch(run._id, {
      status: "generating_audio",
      stateVersion: nextStateVersion(run.stateVersion),
      narrationAssetId: asset._id,
      updatedAt: Date.now(),
    });
  },
});

export const attachRender = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    assetId: v.id("assets"),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    if (run.status === "generating_audio") {
      assertRunTransition(run.status, "rendering");
      assertRunTransition("rendering", "awaiting_approval");
    } else if (run.status !== "rendering") {
      throw new ConvexError({ code: "RUN_NOT_RENDERING", status: run.status });
    } else {
      assertRunTransition(run.status, "awaiting_approval");
    }
    const asset = await ctx.db.get(args.assetId);
    if (
      !asset ||
      asset.workspaceId !== DEMO_WORKSPACE_ID ||
      asset.kind !== "rendered_video"
    ) {
      throw new ConvexError({ code: "RENDERED_VIDEO_REQUIRED" });
    }
    if (asset.contentRunId && asset.contentRunId !== run._id) {
      throw new ConvexError({ code: "ASSET_ALREADY_ATTACHED" });
    }
    const artifactVersion = run.artifactVersion + 1;
    const nextVersion =
      run.status === "generating_audio"
        ? nextStateVersion(nextStateVersion(run.stateVersion))
        : nextStateVersion(run.stateVersion);
    await ctx.db.patch(asset._id, {
      contentRunId: run._id,
      purpose: "render",
      artifactVersion,
    });
    await ctx.db.patch(run._id, {
      status: "awaiting_approval",
      stateVersion: nextVersion,
      artifactVersion,
      currentArtifactAssetId: asset._id,
      updatedAt: Date.now(),
    });
  },
});

export const requestRevision = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    assertRunTransition(run.status, "scripting");
    await ctx.db.patch(run._id, {
      status: "scripting",
      stateVersion: nextStateVersion(run.stateVersion),
      updatedAt: Date.now(),
    });
  },
});

export const terminate = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    outcome: v.union(v.literal("failed"), v.literal("cancelled")),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    assertRunTransition(run.status, args.outcome);
    await ctx.db.patch(run._id, {
      status: args.outcome,
      stateVersion: nextStateVersion(run.stateVersion),
      pendingAssetRequest: null,
      failureReason: requireNonBlank(args.reason, "reason"),
      updatedAt: Date.now(),
    });
  },
});

export const startMeasuring = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "correspondent");
    const run = await requireRun(ctx, args.contentRunId);
    assertExpectedVersion(run.stateVersion, args.expectedStateVersion);
    assertRunTransition(run.status, "measuring");
    await ctx.db.patch(run._id, {
      status: "measuring",
      stateVersion: nextStateVersion(run.stateVersion),
      updatedAt: Date.now(),
    });
  },
});

export const get = query({
  args: { contentRunId: v.id("contentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.contentRunId);
    return run?.workspaceId === DEMO_WORKSPACE_ID ? run : null;
  },
});

export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    await ctx.db
      .query("contentRuns")
      .withIndex("by_workspace_updated_at", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID),
      )
      .order("desc")
      .take(Math.min(Math.max(Math.floor(args.limit ?? 25), 1), 100)),
});
