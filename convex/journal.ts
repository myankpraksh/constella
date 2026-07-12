import { ConvexError, v } from "convex/values";

import { internalMutation, query } from "./_generated/server";
import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "./constants";
import { handoffPolicies, routeAgentTask } from "./lib/agency";
import { requireNonBlank } from "./lib/guards";
import { assertAgentRunning } from "./lib/operator";
import { journalKindValidator, journalSourceValidator } from "./validators";

export const record = internalMutation({
  args: {
    source: journalSourceValidator,
    sourceEventId: v.string(),
    kind: journalKindValidator,
    summary: v.string(),
    details: v.optional(v.string()),
    occurredAt: v.number(),
  },
  handler: async (ctx, args) => {
    await assertAgentRunning(ctx, "logbook");
    const sourceEventId = requireNonBlank(args.sourceEventId, "sourceEventId");
    const sourceKey = `${args.source}:${sourceEventId}`;
    const existing = await ctx.db
      .query("journalEvents")
      .withIndex("by_workspace_source_key", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("sourceKey", sourceKey),
      )
      .unique();

    if (existing) {
      if (
        existing.kind !== args.kind ||
        existing.summary !== args.summary.trim() ||
        existing.occurredAt !== args.occurredAt
      ) {
        throw new ConvexError({ code: "JOURNAL_IDEMPOTENCY_CONFLICT", sourceKey });
      }
      return existing._id;
    }

    const eventId = await ctx.db.insert("journalEvents", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      source: args.source,
      sourceEventId,
      sourceKey,
      kind: args.kind,
      summary: requireNonBlank(args.summary, "summary"),
      details: args.details?.trim() || undefined,
      occurredAt: args.occurredAt,
      createdAt: Date.now(),
    });
    await ctx.db.insert("agentHandoffs", {
      workspaceId: DEMO_WORKSPACE_ID,
      chatIdentity: DEMO_CHAT_IDENTITY,
      managerRole: "supervisor",
      fromRole: "supervisor",
      toRole: routeAgentTask("journal.update"),
      taskCategory: "journal.update",
      currentTask: args.summary.trim(),
      recentJournalEventIds: [eventId],
      policyRefs: [...handoffPolicies("journal.update")],
      status: "completed",
      createdAt: Date.now(),
    });
    return eventId;
  },
});

export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 50), 1), 200);
    return await ctx.db
      .query("journalEvents")
      .withIndex("by_workspace_occurred_at", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID),
      )
      .order("desc")
      .take(limit);
  },
});

export const byIds = query({
  args: { ids: v.array(v.id("journalEvents")) },
  handler: async (ctx, args) => {
    const events = await Promise.all(args.ids.map((id) => ctx.db.get(id)));
    return events.filter(
      (event) => event !== null && event.workspaceId === DEMO_WORKSPACE_ID,
    );
  },
});
