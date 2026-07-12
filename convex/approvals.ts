import { ConvexError, v } from "convex/values";

import { internalMutation, internalQuery } from "./_generated/server";
import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "./constants";
import { requireNonBlank } from "./lib/guards";
import { approvalChannelValidator } from "./validators";

export const approve = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    artifactVersion: v.number(),
    artifactAssetId: v.id("assets"),
    approvalKey: v.string(),
    approvedBy: v.string(),
    channel: approvalChannelValidator,
    externalApprovalId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const approvalKey = requireNonBlank(args.approvalKey, "approvalKey");
    const byKey = await ctx.db
      .query("approvals")
      .withIndex("by_workspace_approval_key", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("approvalKey", approvalKey),
      )
      .unique();
    if (byKey) {
      if (
        byKey.contentRunId !== args.contentRunId ||
        byKey.artifactVersion !== args.artifactVersion ||
        byKey.artifactAssetId !== args.artifactAssetId
      ) {
        throw new ConvexError({ code: "APPROVAL_IDEMPOTENCY_CONFLICT" });
      }
      return byKey._id;
    }

    const run = await ctx.db.get(args.contentRunId);
    if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) {
      throw new ConvexError({ code: "CONTENT_RUN_NOT_FOUND" });
    }
    if (run.status !== "awaiting_approval") {
      throw new ConvexError({ code: "RUN_NOT_AWAITING_APPROVAL", status: run.status });
    }
    if (
      run.artifactVersion !== args.artifactVersion ||
      run.currentArtifactAssetId !== args.artifactAssetId
    ) {
      throw new ConvexError({
        code: "APPROVAL_ARTIFACT_MISMATCH",
        currentArtifactVersion: run.artifactVersion,
      });
    }
    const asset = await ctx.db.get(args.artifactAssetId);
    if (
      !asset ||
      asset.workspaceId !== DEMO_WORKSPACE_ID ||
      asset.contentRunId !== run._id ||
      asset.artifactVersion !== args.artifactVersion
    ) {
      throw new ConvexError({ code: "APPROVAL_ASSET_MISMATCH" });
    }

    const existingVersion = await ctx.db
      .query("approvals")
      .withIndex("by_workspace_run_version", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("contentRunId", run._id)
          .eq("artifactVersion", args.artifactVersion),
      )
      .unique();
    if (existingVersion) {
      if (existingVersion.artifactAssetId !== args.artifactAssetId) {
        throw new ConvexError({ code: "APPROVAL_VERSION_CONFLICT" });
      }
      return existingVersion._id;
    }

    // Approval rows are deliberately insert-only. No update/delete function exists.
    return await ctx.db.insert("approvals", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      contentRunId: run._id,
      artifactVersion: args.artifactVersion,
      artifactAssetId: args.artifactAssetId,
      approvalKey,
      approvedBy: requireNonBlank(args.approvedBy, "approvedBy"),
      channel: args.channel,
      externalApprovalId: args.externalApprovalId?.trim() || undefined,
      approvedAt: Date.now(),
    });
  },
});

export const forRun = internalQuery({
  args: { contentRunId: v.id("contentRuns") },
  handler: async (ctx, args) =>
    await ctx.db
      .query("approvals")
      .withIndex("by_workspace_run_version", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("contentRunId", args.contentRunId),
      )
      .collect(),
});
