import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateTelemetry,
  measureStep,
  requireCost,
} from "../lib/telemetry";

test("telemetry produces auditable latency and cost totals", () => {
  assert.equal(measureStep(1_000, 2_250), 1_250);
  assert.equal(requireCost(0.1000004), 0.1);
  assert.deepEqual(
    aggregateTelemetry([
      { latencyMs: 1_250, costUsd: 0.04, status: "ok" },
      { latencyMs: 2_750, costUsd: 0.06, status: "ok" },
    ]),
    { stepCount: 2, latencyMs: 4_000, costUsd: 0.1, errorCount: 0 },
  );
});

test("telemetry rejects impossible timestamps and costs", () => {
  assert.throws(() => measureStep(2_000, 1_000), /INVALID_TELEMETRY_TIMESTAMPS/);
  assert.throws(() => requireCost(-0.01), /INVALID_TELEMETRY_COST/);
});

