import { ConvexError, v } from "convex/values";

import { internalMutation, query } from "./_generated/server";
import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "./constants";
import { handoffPolicies, routeAgentTask } from "./lib/agency";
import {
  assertRunTransition,
  nextStateVersion,
  selectWaitingRun,
} from "./lib/workflow";
import {
  assetKindValidator,
  assetPurposeValidator,
  assetSourceValidator,
} from "./validators";

/** Local/API bridge uses this to put Telegram media and rendered MP4s in Convex storage. */
export const generateUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => await ctx.storage.generateUploadUrl(),
});

export const ingest = internalMutation({
  args: {
    source: assetSourceValidator,
    sourceAssetId: v.string(),
    kind: assetKindValidator,
    purpose: assetPurposeValidator,
    storageId: v.optional(v.id("_storage")),
    externalUrl: v.optional(v.string()),
    contentType: v.optional(v.string()),
    fileName: v.optional(v.string()),
    sizeBytes: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    journalEventId: v.optional(v.id("journalEvents")),
    correlationToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const sourceAssetId = args.sourceAssetId.trim();
    if (!sourceAssetId) {
      throw new ConvexError({ code: "REQUIRED_FIELD", field: "sourceAssetId" });
    }
    if (!args.storageId && !args.externalUrl) {
      throw new ConvexError({ code: "ASSET_LOCATION_REQUIRED" });
    }
    if (args.journalEventId) {
      const event = await ctx.db.get(args.journalEventId);
      if (!event || event.workspaceId !== DEMO_WORKSPACE_ID) {
        throw new ConvexError({ code: "JOURNAL_EVENT_NOT_FOUND" });
      }
    }

    const sourceKey = `${args.source}:${sourceAssetId}`;
    const existing = await ctx.db
      .query("assets")
      .withIndex("by_workspace_source_key", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("sourceKey", sourceKey),
      )
      .unique();
    if (existing) {
      if (existing.kind !== args.kind || existing.purpose !== args.purpose) {
        throw new ConvexError({ code: "ASSET_IDEMPOTENCY_CONFLICT", sourceKey });
      }
      return { assetId: existing._id, contentRunId: existing.contentRunId ?? null };
    }

    const waiting = await ctx.db
      .query("contentRuns")
      .withIndex("by_workspace_chat_status", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("chatIdentity", DEMO_CHAT_IDENTITY)
          .eq("status", "waiting_for_asset"),
      )
      .collect();
    const selected = selectWaitingRun(
      waiting.map((run) => ({ ...run, id: String(run._id) })),
      args.kind,
      args.correlationToken,
    );
    const now = Date.now();
    const assetId = await ctx.db.insert("assets", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      source: args.source,
      sourceAssetId,
      sourceKey,
      kind: args.kind,
      purpose: args.purpose,
      storageId: args.storageId,
      externalUrl: args.externalUrl?.trim() || undefined,
      contentType: args.contentType,
      fileName: args.fileName,
      sizeBytes: args.sizeBytes,
      durationMs: args.durationMs,
      width: args.width,
      height: args.height,
      journalEventId: args.journalEventId,
      contentRunId: selected?._id,
      correlationToken: args.correlationToken,
      createdAt: now,
    });

    if (selected) {
      assertRunTransition(selected.status, "scripting");
      const evidenceAssetIds = selected.evidenceAssetIds.includes(assetId)
        ? selected.evidenceAssetIds
        : [...selected.evidenceAssetIds, assetId];
      await ctx.db.patch(selected._id, {
        status: "scripting",
        stateVersion: nextStateVersion(selected.stateVersion),
        evidenceAssetIds,
        pendingAssetRequest: null,
        updatedAt: now,
      });
      await ctx.db.insert("agentHandoffs", {
        workspaceId: DEMO_WORKSPACE_ID,
        chatIdentity: DEMO_CHAT_IDENTITY,
        contentRunId: selected._id,
        managerRole: "supervisor",
        fromRole: "supervisor",
        toRole: routeAgentTask("content.asset_resume"),
        taskCategory: "content.asset_resume",
        currentTask:
          selected.pendingAssetRequest?.prompt ??
          "Resume the waiting story with the matched evidence asset.",
        recentJournalEventIds: selected.journalEventIds,
        policyRefs: [...handoffPolicies("content.asset_resume")],
        status: "accepted",
        createdAt: now,
      });
    }

    return { assetId, contentRunId: selected?._id ?? null };
  },
});

export const forRun = query({
  args: { contentRunId: v.id("contentRuns") },
  handler: async (ctx, args) =>
    await ctx.db
      .query("assets")
      .withIndex("by_workspace_content_run", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("contentRunId", args.contentRunId),
      )
      .collect(),
});
