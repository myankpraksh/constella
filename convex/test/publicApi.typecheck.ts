import type { FunctionArgs } from "convex/server";

import { api, internal } from "../_generated/api";

// Approval and publication primitives are not callable through Convex's public API.
// @ts-expect-error approve is deliberately internal-only
void api.approvals.approve;
// @ts-expect-error approval reads are deliberately internal-only
void api.approvals.forRun;
// @ts-expect-error the legacy publish action is deliberately internal-only
void api.tools.publishApproved;

void internal.approvals.approve;
void internal.publications.publishApprovedCore;
void internal.tools.publishApproved;

type ApproveArgs = FunctionArgs<typeof api.bridge.approveArtifact>;
type PublishArgs = FunctionArgs<typeof api.bridge.publishApproved>;
const approveRequiresCapability: ApproveArgs extends { bridgeSecret: string }
  ? true
  : false = true;
const publishRequiresCapability: PublishArgs extends { bridgeSecret: string }
  ? true
  : false = true;
void approveRequiresCapability;
void publishRequiresCapability;
