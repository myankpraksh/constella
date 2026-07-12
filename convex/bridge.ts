import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { action } from "./_generated/server";
import { requireBridgeSecret } from "./lib/bridgeAuth";
import {
  approvalChannelValidator,
  assetKindValidator,
  assetPurposeValidator,
  assetSourceValidator,
  journalKindValidator,
  journalSourceValidator,
  requestedAssetKindValidator,
} from "./validators";

const authenticated = { bridgeSecret: v.string() };

/**
 * These are the only public write functions in the POC Convex API. Each is a
 * narrow server-to-server wrapper; the actual state-machine primitives remain
 * internal and cannot be invoked by an untrusted Convex client.
 */
export const recordJournal = action({
  args: {
    ...authenticated,
    source: journalSourceValidator,
    sourceEventId: v.string(),
    kind: journalKindValidator,
    summary: v.string(),
    details: v.optional(v.string()),
    occurredAt: v.number(),
  },
  handler: async (ctx, args): Promise<Id<"journalEvents">> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.journal.record, input);
  },
});

export const generateUploadUrl = action({
  args: authenticated,
  handler: async (ctx, args): Promise<string> => {
    requireBridgeSecret(args.bridgeSecret);
    return await ctx.runMutation(internal.assets.generateUploadUrl, {});
  },
});

export const ingestAsset = action({
  args: {
    ...authenticated,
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
  handler: async (
    ctx,
    args,
  ): Promise<{ assetId: Id<"assets">; contentRunId: Id<"contentRuns"> | null }> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.assets.ingest, input);
  },
});

export const createRun = action({
  args: {
    ...authenticated,
    runKey: v.string(),
    requestSequence: v.number(),
    journalEventIds: v.array(v.id("journalEvents")),
  },
  handler: async (ctx, args): Promise<Id<"contentRuns">> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.runs.create, input);
  },
});

export const saveStory = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    title: v.string(),
    angle: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.saveStory, input);
  },
});

export const requestAsset = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    token: v.string(),
    kind: requestedAssetKindValidator,
    prompt: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.requestAsset, input);
  },
});

export const saveScript = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    script: v.string(),
    caption: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.saveScript, input);
  },
});

export const attachNarration = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    assetId: v.id("assets"),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.attachNarration, input);
  },
});

export const attachRender = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    assetId: v.id("assets"),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.attachRender, input);
  },
});

export const requestRevision = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.requestRevision, input);
  },
});

export const terminateRun = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
    outcome: v.union(v.literal("failed"), v.literal("cancelled")),
    reason: v.string(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.terminate, input);
  },
});

export const startMeasuring = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    expectedStateVersion: v.number(),
  },
  handler: async (ctx, args): Promise<void> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    await ctx.runMutation(internal.runs.startMeasuring, input);
  },
});

/** Server-side providers report one immutable latency/cost receipt per step. */
export const recordTelemetry = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    stepKey: v.string(),
    actorRole: v.union(
      v.literal("supervisor"),
      v.literal("logbook"),
      v.literal("correspondent"),
    ),
    operation: v.string(),
    provider: v.string(),
    startedAt: v.number(),
    completedAt: v.number(),
    costUsd: v.number(),
    costSource: v.string(),
    status: v.union(v.literal("ok"), v.literal("error")),
  },
  handler: async (ctx, args): Promise<Id<"runTelemetry">> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.telemetry.record, input);
  },
});

export const approveArtifact = action({
  args: {
    ...authenticated,
    contentRunId: v.id("contentRuns"),
    artifactVersion: v.number(),
    artifactAssetId: v.id("assets"),
    approvalKey: v.string(),
    approvedBy: v.string(),
    channel: approvalChannelValidator,
    externalApprovalId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"approvals">> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.approvals.approve, input);
  },
});

export const publishApproved = action({
  args: {
    ...authenticated,
    approvalId: v.id("approvals"),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args): Promise<Doc<"publications">> => {
    requireBridgeSecret(args.bridgeSecret);
    const { bridgeSecret: _, ...input } = args;
    return await ctx.runMutation(internal.publications.publishApprovedCore, input);
  },
});
