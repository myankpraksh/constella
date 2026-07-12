import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import {
  approvalChannelValidator,
  assetKindValidator,
  assetPurposeValidator,
  assetSourceValidator,
  journalKindValidator,
  journalSourceValidator,
  publicationDestinationValidator,
  publicationStatusValidator,
  requestedAssetKindValidator,
  runStatusValidator,
} from "./validators";

export default defineSchema({
  journalEvents: defineTable({
    workspaceId: v.string(),
    chatIdentity: v.string(),
    source: journalSourceValidator,
    sourceEventId: v.string(),
    sourceKey: v.string(),
    kind: journalKindValidator,
    summary: v.string(),
    details: v.optional(v.string()),
    occurredAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_workspace_source_key", ["workspaceId", "sourceKey"])
    .index("by_workspace_occurred_at", ["workspaceId", "occurredAt"])
    .index("by_workspace_chat_occurred_at", [
      "workspaceId",
      "chatIdentity",
      "occurredAt",
    ]),

  assets: defineTable({
    workspaceId: v.string(),
    chatIdentity: v.string(),
    source: assetSourceValidator,
    sourceAssetId: v.string(),
    sourceKey: v.string(),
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
    contentRunId: v.optional(v.id("contentRuns")),
    correlationToken: v.optional(v.string()),
    artifactVersion: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_workspace_source_key", ["workspaceId", "sourceKey"])
    .index("by_workspace_journal_event", ["workspaceId", "journalEventId"])
    .index("by_workspace_content_run", ["workspaceId", "contentRunId"])
    .index("by_workspace_created_at", ["workspaceId", "createdAt"]),

  contentRuns: defineTable({
    workspaceId: v.string(),
    chatIdentity: v.string(),
    runKey: v.string(),
    status: runStatusValidator,
    stateVersion: v.number(),
    requestSequence: v.number(),
    artifactVersion: v.number(),
    journalEventIds: v.array(v.id("journalEvents")),
    evidenceAssetIds: v.array(v.id("assets")),
    storyTitle: v.optional(v.string()),
    storyAngle: v.optional(v.string()),
    script: v.optional(v.string()),
    caption: v.optional(v.string()),
    narrationAssetId: v.optional(v.id("assets")),
    currentArtifactAssetId: v.optional(v.id("assets")),
    publicationId: v.optional(v.id("publications")),
    pendingAssetRequest: v.union(
      v.null(),
      v.object({
        token: v.string(),
        kind: requestedAssetKindValidator,
        prompt: v.string(),
        requestedAt: v.number(),
      }),
    ),
    failureReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workspace_run_key", ["workspaceId", "runKey"])
    .index("by_workspace_chat_status", [
      "workspaceId",
      "chatIdentity",
      "status",
    ])
    .index("by_workspace_updated_at", ["workspaceId", "updatedAt"]),

  approvals: defineTable({
    workspaceId: v.string(),
    chatIdentity: v.string(),
    contentRunId: v.id("contentRuns"),
    artifactVersion: v.number(),
    artifactAssetId: v.id("assets"),
    approvalKey: v.string(),
    approvedBy: v.string(),
    channel: approvalChannelValidator,
    externalApprovalId: v.optional(v.string()),
    approvedAt: v.number(),
  })
    .index("by_workspace_run_version", [
      "workspaceId",
      "contentRunId",
      "artifactVersion",
    ])
    .index("by_workspace_approval_key", ["workspaceId", "approvalKey"]),

  publications: defineTable({
    workspaceId: v.string(),
    chatIdentity: v.string(),
    contentRunId: v.id("contentRuns"),
    approvalId: v.id("approvals"),
    artifactVersion: v.number(),
    artifactAssetId: v.id("assets"),
    destination: publicationDestinationValidator,
    idempotencyKey: v.string(),
    status: publicationStatusValidator,
    publicSlug: v.string(),
    title: v.string(),
    caption: v.string(),
    externalPostId: v.optional(v.string()),
    externalUrl: v.optional(v.string()),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    publishedAt: v.optional(v.number()),
  })
    .index("by_workspace_idempotency_key", ["workspaceId", "idempotencyKey"])
    .index("by_workspace_public_slug", ["workspaceId", "publicSlug"])
    .index("by_workspace_destination_published_at", [
      "workspaceId",
      "destination",
      "publishedAt",
    ]),
});
