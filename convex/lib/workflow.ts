import { ConvexError, type Infer } from "convex/values";

import { runStatusValidator } from "../validators";

export type RunStatus = Infer<typeof runStatusValidator>;

/**
 * The model may choose a requested operation, but this map is the authority on
 * whether the operation is legal. Keep it deterministic and side-effect free.
 */
export const ALLOWED_RUN_TRANSITIONS = {
  collecting: ["selecting_story", "cancelled", "failed"],
  selecting_story: ["waiting_for_asset", "scripting", "cancelled", "failed"],
  waiting_for_asset: ["scripting", "cancelled", "failed"],
  scripting: ["waiting_for_asset", "generating_audio", "cancelled", "failed"],
  generating_audio: ["rendering", "cancelled", "failed"],
  rendering: ["awaiting_approval", "cancelled", "failed"],
  awaiting_approval: ["scripting", "publishing", "cancelled", "failed"],
  publishing: ["published", "failed"],
  published: ["measuring"],
  measuring: [],
  failed: [],
  cancelled: [],
} as const satisfies Record<RunStatus, readonly RunStatus[]>;

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return (ALLOWED_RUN_TRANSITIONS[from] as readonly RunStatus[]).includes(to);
}

export function assertRunTransition(from: RunStatus, to: RunStatus): void {
  if (!canTransitionRun(from, to)) {
    throw new ConvexError({
      code: "INVALID_CONTENT_RUN_TRANSITION",
      from,
      to,
      allowed: [...ALLOWED_RUN_TRANSITIONS[from]],
    });
  }
}

export function nextStateVersion(current: number): number {
  if (!Number.isSafeInteger(current) || current < 0) {
    throw new ConvexError({ code: "INVALID_STATE_VERSION", current });
  }
  return current + 1;
}

export type RequestedAssetKind = "image" | "video" | "image_or_video" | "any";
export type IncomingAssetKind =
  | "image"
  | "video"
  | "audio"
  | "file"
  | "rendered_video";

export function requestedKindAccepts(
  requested: RequestedAssetKind,
  incoming: IncomingAssetKind,
): boolean {
  if (requested === "any") return true;
  if (requested === "image_or_video") {
    return incoming === "image" || incoming === "video";
  }
  return requested === incoming;
}

export type WaitingRunCandidate = {
  id: string;
  requestSequence: number;
  createdAt: number;
  pendingAssetRequest: {
    token: string;
    kind: RequestedAssetKind;
    requestedAt: number;
  } | null;
};

/** Pure, stable selection used by asset ingestion and unit-testable without Convex. */
export function selectWaitingRun<T extends WaitingRunCandidate>(
  candidates: readonly T[],
  incomingKind: IncomingAssetKind,
  correlationToken?: string,
): T | undefined {
  return candidates
    .filter((candidate) => {
      const request = candidate.pendingAssetRequest;
      if (!request || !requestedKindAccepts(request.kind, incomingKind)) {
        return false;
      }
      return correlationToken === undefined || request.token === correlationToken;
    })
    .slice()
    .sort(
      (a, b) =>
        a.pendingAssetRequest!.requestedAt -
          b.pendingAssetRequest!.requestedAt ||
        a.requestSequence - b.requestSequence ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id),
    )[0];
}
