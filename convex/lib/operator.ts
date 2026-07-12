import { ConvexError } from "convex/values";

import type { MutationCtx } from "../_generated/server";
import { DEMO_WORKSPACE_ID } from "../constants";

/** Paused controls are enforced inside workflow mutations, not merely painted in UI. */
export async function assertAgentRunning(ctx: MutationCtx, agentId: string) {
  const [coordinator, specialist] = await Promise.all([
    ctx.db
      .query("operatorAgents")
      .withIndex("by_workspace_agent", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("agentId", "hermes"),
      )
      .unique(),
    agentId === "hermes"
      ? Promise.resolve(null)
      : ctx.db
          .query("operatorAgents")
          .withIndex("by_workspace_agent", (q) =>
            q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("agentId", agentId),
          )
          .unique(),
  ]);
  const paused = coordinator?.status === "paused"
    ? "hermes"
    : specialist?.status === "paused"
      ? agentId
      : null;
  if (paused) {
    throw new ConvexError({ code: "AGENT_PAUSED_BY_OPERATOR", agentId: paused });
  }
}
