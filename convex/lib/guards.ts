import { ConvexError } from "convex/values";

import { DEMO_CHAT_IDENTITY, DEMO_WORKSPACE_ID } from "../constants";

export function assertDemoTenant(record: {
  workspaceId: string;
  chatIdentity: string;
}): void {
  if (
    record.workspaceId !== DEMO_WORKSPACE_ID ||
    record.chatIdentity !== DEMO_CHAT_IDENTITY
  ) {
    throw new ConvexError({ code: "TENANT_MISMATCH" });
  }
}

export function assertExpectedVersion(
  actual: number,
  expected: number,
): void {
  if (actual !== expected) {
    throw new ConvexError({
      code: "STALE_CONTENT_RUN",
      expected,
      actual,
    });
  }
}

export function requireNonBlank(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new ConvexError({ code: "REQUIRED_FIELD", field });
  }
  return normalized;
}
