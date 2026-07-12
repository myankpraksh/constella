import assert from "node:assert/strict";
import test from "node:test";

import { requireBridgeSecret } from "../lib/bridgeAuth";

test("bridge capability fails closed for absent and wrong secrets without leaking values", () => {
  const previous = process.env.CONSTELLA_BRIDGE_SECRET;
  const expected = "expected-bridge-capability-value-123456789";
  const presented = "wrong-bridge-capability-value-9876543210";
  try {
    delete process.env.CONSTELLA_BRIDGE_SECRET;
    assert.throws(() => requireBridgeSecret(presented), forbiddenWithoutLeak);

    process.env.CONSTELLA_BRIDGE_SECRET = expected;
    assert.throws(() => requireBridgeSecret(presented), forbiddenWithoutLeak);
    assert.doesNotThrow(() => requireBridgeSecret(expected));
  } finally {
    if (previous === undefined) delete process.env.CONSTELLA_BRIDGE_SECRET;
    else process.env.CONSTELLA_BRIDGE_SECRET = previous;
  }

  function forbiddenWithoutLeak(error: unknown): boolean {
    const serialized = JSON.stringify(error);
    assert.doesNotMatch(serialized, /expected-bridge|wrong-bridge/);
    assert.match(serialized, /BRIDGE_FORBIDDEN/);
    return true;
  }
});

test("weak configured capabilities are rejected", () => {
  const previous = process.env.CONSTELLA_BRIDGE_SECRET;
  try {
    process.env.CONSTELLA_BRIDGE_SECRET = "short";
    assert.throws(() => requireBridgeSecret("short"), /BRIDGE_FORBIDDEN/);
  } finally {
    if (previous === undefined) delete process.env.CONSTELLA_BRIDGE_SECRET;
    else process.env.CONSTELLA_BRIDGE_SECRET = previous;
  }
});
