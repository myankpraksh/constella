import { ConvexError, v } from "convex/values";

import { internalMutation, query } from "./_generated/server";
import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "./constants";
import {
  aggregateTelemetry,
  measureStep,
  requireCost,
} from "./lib/telemetry";

const actorRoleValidator = v.union(
  v.literal("supervisor"),
  v.literal("logbook"),
  v.literal("correspondent"),
);
const telemetryStatusValidator = v.union(v.literal("ok"), v.literal("error"));

export const record = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    stepKey: v.string(),
    actorRole: actorRoleValidator,
    operation: v.string(),
    provider: v.string(),
    startedAt: v.number(),
    completedAt: v.number(),
    costUsd: v.number(),
    costSource: v.string(),
    status: telemetryStatusValidator,
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.contentRunId);
    if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) {
      throw new ConvexError({ code: "CONTENT_RUN_NOT_FOUND" });
    }
    const stepKey = args.stepKey.trim();
    const operation = args.operation.trim();
    const provider = args.provider.trim();
    const costSource = args.costSource.trim();
    if (!stepKey || !operation || !provider || !costSource) {
      throw new ConvexError({ code: "REQUIRED_TELEMETRY_FIELD" });
    }
    const latencyMs = measureStep(args.startedAt, args.completedAt);
    const costUsd = requireCost(args.costUsd);
    const existing = await ctx.db
      .query("runTelemetry")
      .withIndex("by_workspace_run_step", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("contentRunId", args.contentRunId)
          .eq("stepKey", stepKey),
      )
      .unique();
    if (existing) {
      if (
        existing.operation !== operation ||
        existing.provider !== provider ||
        existing.startedAt !== args.startedAt ||
        existing.completedAt !== args.completedAt ||
        existing.costUsd !== costUsd ||
        existing.status !== args.status
      ) {
        throw new ConvexError({ code: "TELEMETRY_IDEMPOTENCY_CONFLICT" });
      }
      return existing._id;
    }
    return await ctx.db.insert("runTelemetry", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      contentRunId: args.contentRunId,
      stepKey,
      actorRole: args.actorRole,
      operation,
      provider,
      startedAt: args.startedAt,
      completedAt: args.completedAt,
      latencyMs,
      costUsd,
      costSource,
      status: args.status,
      createdAt: Date.now(),
    });
  },
});

/** Per-step judge trace plus deterministic totals for one representative run. */
export const summary = query({
  args: { contentRunId: v.id("contentRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.contentRunId);
    if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) return null;
    const steps = await ctx.db
      .query("runTelemetry")
      .withIndex("by_workspace_run_created_at", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("contentRunId", args.contentRunId),
      )
      .order("asc")
      .collect();
    const completedAt =
      run.status === "published" || run.status === "measuring"
        ? run.updatedAt
        : undefined;
    return {
      contentRunId: run._id,
      runKey: run.runKey,
      runStatus: run.status,
      wallClockLatencyMs: completedAt ? completedAt - run.createdAt : null,
      ...aggregateTelemetry(steps),
      steps,
    };
  },
});

