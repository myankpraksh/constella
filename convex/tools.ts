import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

/** Internal-only publication primitive. Public callers must use the authenticated bridge. */
export const publishApproved = internalAction({
  args: {
    approvalId: v.id("approvals"),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args): Promise<unknown> => {
    return await ctx.runMutation(internal.publications.publishApprovedCore, args);
  },
});
