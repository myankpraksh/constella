import { ConvexError, v } from "convex/values";

import { internalMutation, internalQuery, query } from "./_generated/server";
import { DEMO_WORKSPACE_ID, PUBLIC_JOURNAL_DESTINATION } from "./constants";
import { assertRunTransition, nextStateVersion } from "./lib/workflow";

function publicSlug(runKey: string, artifactVersion: number): string {
  const safe = runKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "reel";
  return `${safe}-v${artifactVersion}`;
}

export const publishApprovedCore = internalMutation({
  args: {
    approvalId: v.id("approvals"),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const idempotencyKey = args.idempotencyKey.trim();
    if (!idempotencyKey) {
      throw new ConvexError({ code: "REQUIRED_FIELD", field: "idempotencyKey" });
    }
    const existing = await ctx.db
      .query("publications")
      .withIndex("by_workspace_idempotency_key", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("idempotencyKey", idempotencyKey),
      )
      .unique();
    if (existing) {
      if (existing.approvalId !== args.approvalId) {
        throw new ConvexError({ code: "PUBLICATION_IDEMPOTENCY_CONFLICT" });
      }
      return existing;
    }

    const approval = await ctx.db.get(args.approvalId);
    if (!approval || approval.workspaceId !== DEMO_WORKSPACE_ID) {
      throw new ConvexError({ code: "APPROVAL_NOT_FOUND" });
    }
    const run = await ctx.db.get(approval.contentRunId);
    if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) {
      throw new ConvexError({ code: "CONTENT_RUN_NOT_FOUND" });
    }
    if (run.publicationId) {
      const prior = await ctx.db.get(run.publicationId);
      if (prior?.approvalId === approval._id && prior.status === "published") {
        return prior;
      }
      throw new ConvexError({ code: "RUN_ALREADY_HAS_PUBLICATION" });
    }
    const asset = await ctx.db.get(approval.artifactAssetId);
    if (!asset || asset.workspaceId !== DEMO_WORKSPACE_ID) {
      throw new ConvexError({ code: "ARTIFACT_NOT_FOUND" });
    }
    if (
      run.status !== "awaiting_approval" ||
      run.artifactVersion !== approval.artifactVersion ||
      run.currentArtifactAssetId !== approval.artifactAssetId ||
      asset.contentRunId !== run._id ||
      asset.artifactVersion !== approval.artifactVersion
    ) {
      throw new ConvexError({ code: "STALE_OR_INVALID_APPROVAL" });
    }
    if (!run.storyTitle || !run.caption) {
      throw new ConvexError({ code: "PUBLICATION_METADATA_REQUIRED" });
    }

    assertRunTransition(run.status, "publishing");
    assertRunTransition("publishing", "published");
    const now = Date.now();
    const publicationId = await ctx.db.insert("publications", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: run.chatIdentity,
      contentRunId: run._id,
      approvalId: approval._id,
      artifactVersion: approval.artifactVersion,
      artifactAssetId: approval.artifactAssetId,
      destination: PUBLIC_JOURNAL_DESTINATION,
      idempotencyKey,
      status: "published",
      publicSlug: publicSlug(run.runKey, approval.artifactVersion),
      title: run.storyTitle,
      caption: run.caption,
      createdAt: now,
      updatedAt: now,
      publishedAt: now,
    });
    await ctx.db.patch(run._id, {
      status: "published",
      stateVersion: nextStateVersion(nextStateVersion(run.stateVersion)),
      publicationId,
      updatedAt: now,
    });
    await ctx.db.insert("runTelemetry", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: run.chatIdentity,
      contentRunId: run._id,
      stepKey: "workflow.total",
      actorRole: "supervisor",
      operation: "journal-to-approved-publication",
      provider: "constella",
      startedAt: run.createdAt,
      completedAt: now,
      latencyMs: now - run.createdAt,
      costUsd: 0,
      costSource: "orchestration/no-direct-provider-charge",
      status: "ok",
      createdAt: now,
    });
    return (await ctx.db.get(publicationId))!;
  },
});

export const getPublicBySlug = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const publication = await ctx.db
      .query("publications")
      .withIndex("by_workspace_public_slug", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("publicSlug", args.slug),
      )
      .unique();
    if (!publication || publication.status !== "published") return null;
    const asset = await ctx.db.get(publication.artifactAssetId);
    if (!asset || asset.workspaceId !== DEMO_WORKSPACE_ID) return null;
    return { publication, asset };
  },
});

export const recentPublic = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    await ctx.db
      .query("publications")
      .withIndex("by_workspace_destination_published_at", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("destination", PUBLIC_JOURNAL_DESTINATION),
      )
      .order("desc")
      .filter((q) => q.eq(q.field("status"), "published"))
      .take(Math.min(Math.max(Math.floor(args.limit ?? 20), 1), 100)),
});
