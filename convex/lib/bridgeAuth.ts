import { ConvexError } from "convex/values";

const MIN_SECRET_LENGTH = 32;

// Convex injects `process.env` at runtime. Keep this local declaration so the
// function stays on the default Convex runtime without pulling Node typings in.
declare const process: { env: Record<string, string | undefined> };

/**
 * Authenticate the server-to-Convex capability without ever echoing it in an
 * error. This capability belongs only in the bridge process and Convex env;
 * browsers, Telegram payloads, and Hermes tool arguments must never receive it.
 */
export function requireBridgeSecret(presented: string): void {
  const expected = process.env.CONSTELLA_BRIDGE_SECRET;
  // Keep all failure modes externally indistinguishable; this also prevents a
  // deployment-configuration oracle.
  if (
    typeof expected !== "string" ||
    expected.length < MIN_SECRET_LENGTH ||
    !constantTimeEqual(presented, expected)
  ) {
    throw new ConvexError({ code: "BRIDGE_FORBIDDEN" });
  }
}

function constantTimeEqual(left: string, right: string): boolean {
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}
