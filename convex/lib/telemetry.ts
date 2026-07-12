import { ConvexError } from "convex/values";

export type TelemetryStep = {
  latencyMs: number;
  costUsd: number;
  status: "ok" | "error";
};

export function measureStep(startedAt: number, completedAt: number): number {
  if (
    !Number.isSafeInteger(startedAt) ||
    !Number.isSafeInteger(completedAt) ||
    startedAt < 0 ||
    completedAt < startedAt
  ) {
    throw new ConvexError({ code: "INVALID_TELEMETRY_TIMESTAMPS" });
  }
  return completedAt - startedAt;
}

export function requireCost(costUsd: number): number {
  if (!Number.isFinite(costUsd) || costUsd < 0 || costUsd > 100) {
    throw new ConvexError({ code: "INVALID_TELEMETRY_COST" });
  }
  return Math.round(costUsd * 1_000_000) / 1_000_000;
}

export function aggregateTelemetry(steps: readonly TelemetryStep[]) {
  return {
    stepCount: steps.length,
    latencyMs: steps.reduce((total, step) => total + step.latencyMs, 0),
    costUsd:
      Math.round(
        steps.reduce((total, step) => total + step.costUsd, 0) * 1_000_000,
      ) / 1_000_000,
    errorCount: steps.filter((step) => step.status === "error").length,
  };
}

