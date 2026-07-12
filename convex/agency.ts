import { v } from "convex/values";

import { query } from "./_generated/server";
import { DEMO_WORKSPACE_ID } from "./constants";

/** Judge-visible trace of the supervisor's static specialist dispatches. */
export const recentHandoffs = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    await ctx.db
      .query("agentHandoffs")
      .withIndex("by_workspace_created_at", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID),
      )
      .order("desc")
      .take(Math.min(Math.max(Math.floor(args.limit ?? 25), 1), 100)),
});

export const forRun = query({
  args: { contentRunId: v.id("contentRuns") },
  handler: async (ctx, args) =>
    await ctx.db
      .query("agentHandoffs")
      .withIndex("by_workspace_content_run", (q) =>
        q
          .eq("workspaceId", DEMO_WORKSPACE_ID)
          .eq("contentRunId", args.contentRunId),
      )
      .order("asc")
      .collect(),
});

