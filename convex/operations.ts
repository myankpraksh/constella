import { ConvexError, v } from "convex/values";

import { internalMutation, internalQuery } from "./_generated/server";
import { DEMO_WORKSPACE_ID } from "./constants";
import { nextStateVersion } from "./lib/workflow";

const TERMINAL = new Set(["published", "failed", "cancelled"]);
const AGENT_IDS = ["hermes", "logbook", "correspondent", "approval"] as const;
const DEFAULT_BRIEFS: Record<(typeof AGENT_IDS)[number], string> = {
  hermes: "Coordinate specialist agents, preserve factual state, and stop at human-governed boundaries.",
  logbook: "Record concise factual milestones, decisions, blockers, lessons, and their supporting evidence.",
  correspondent: "Turn verified journal evidence into a clear build-in-public story; never invent missing proof.",
  approval: "Require a human decision on the exact artifact version before any external publication.",
};

/**
 * A deliberately read-only, sanitized projection for the authenticated operator UI.
 * The browser never receives Telegram identities, bridge capabilities, provider keys,
 * raw approval keys, or unpublished scripts.
 */
export const snapshot = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [runs, journal, assets, approvals, publications, agentControls] = await Promise.all([
      ctx.db
        .query("contentRuns")
        .withIndex("by_workspace_updated_at", (q) => q.eq("workspaceId", DEMO_WORKSPACE_ID))
        .order("desc")
        .take(30),
      ctx.db
        .query("journalEvents")
        .withIndex("by_workspace_occurred_at", (q) => q.eq("workspaceId", DEMO_WORKSPACE_ID))
        .order("desc")
        .take(60),
      ctx.db
        .query("assets")
        .withIndex("by_workspace_created_at", (q) => q.eq("workspaceId", DEMO_WORKSPACE_ID))
        .order("desc")
        .take(120),
      ctx.db
        .query("approvals")
        .filter((q) => q.eq(q.field("workspaceId"), DEMO_WORKSPACE_ID))
        .order("desc")
        .take(30),
      ctx.db
        .query("publications")
        .filter((q) => q.eq(q.field("workspaceId"), DEMO_WORKSPACE_ID))
        .order("desc")
        .take(30),
      ctx.db
        .query("operatorAgents")
        .filter((q) => q.eq(q.field("workspaceId"), DEMO_WORKSPACE_ID))
        .collect(),
    ]);

    const now = Date.now();
    const published = publications.filter((item) => item.status === "published");
    const pendingApprovals = runs.filter((run) => run.status === "awaiting_approval");
    const activeRuns = runs.filter((run) => !TERMINAL.has(run.status));
    const publicationByRun = new Map(
      publications.map((item) => [String(item.contentRunId), item]),
    );
    const approvalByRun = new Map(
      approvals.map((item) => [String(item.contentRunId), item]),
    );
    const currentAssetIds = new Set(
      runs.flatMap((run) => run.currentArtifactAssetId ? [String(run.currentArtifactAssetId)] : []),
    );
    const visibleAssets = assets
      .filter((asset) => currentAssetIds.has(String(asset._id)) || asset.purpose === "render")
      .slice(0, 20);

    const completedCycleTimes = published.flatMap((publication) => {
      const run = runs.find((candidate) => candidate._id === publication.contentRunId);
      return run && publication.publishedAt
        ? [Math.max(0, publication.publishedAt - run.createdAt)]
        : [];
    });
    const averageCycleMs = completedCycleTimes.length
      ? Math.round(completedCycleTimes.reduce((sum, value) => sum + value, 0) / completedCycleTimes.length)
      : null;
    const latestActivityAt = Math.max(
      0,
      ...runs.map((run) => run.updatedAt),
      ...journal.map((event) => event.occurredAt),
      ...publications.map((item) => item.updatedAt),
    );
    const narrationCharacters = runs.reduce((sum, run) => sum + (run.script?.length ?? 0), 0);
    const narrationDurationMs = assets
      .filter((asset) => asset.kind === "audio")
      .reduce((sum, asset) => sum + (asset.durationMs ?? 0), 0);
    const renderedDurationMs = assets
      .filter((asset) => asset.kind === "rendered_video")
      .reduce((sum, asset) => sum + (asset.durationMs ?? 0), 0);
    const storedBytes = assets.reduce((sum, asset) => sum + (asset.sizeBytes ?? 0), 0);
    const fresh = latestActivityAt > 0 && now - latestActivityAt < 15 * 60 * 1000;
    const latestRun = runs[0] ?? null;
    const controls = new Map(agentControls.map((control) => [control.agentId, control]));
    const agent = (
      id: (typeof AGENT_IDS)[number],
      runtimeStatus: string,
      name: string,
      role: string,
      detail: string,
      lastActivityAt: number | null,
    ) => {
      const control = controls.get(id);
      return {
        id,
        name,
        role,
        status: control?.status ?? "running",
        runtimeStatus,
        operatingBrief: control?.operatingBrief ?? DEFAULT_BRIEFS[id],
        configVersion: control?.version ?? 0,
        updatedBy: control?.updatedBy ?? null,
        updatedAt: control?.updatedAt ?? null,
        detail,
        lastActivityAt,
      };
    };

    return {
      generatedAt: now,
      workspace: {
        id: "constella-demo",
        name: "Constella Build Lab",
        runtime: "Hermes on OCI Ampere",
        persistence: "Convex cloud",
        channel: "Telegram",
      },
      summary: {
        runs: runs.length,
        activeRuns: activeRuns.length,
        journalEvents: journal.length,
        pendingApprovals: pendingApprovals.length,
        approvedArtifacts: approvals.length,
        publications: published.length,
      },
      telemetry: {
        averagePublishedCycleMs: averageCycleMs,
        latestRunElapsedMs: latestRun ? Math.max(0, latestRun.updatedAt - latestRun.createdAt) : null,
        approvalRate: visibleAssets.length ? Math.min(1, approvals.length / visibleAssets.length) : null,
        narrationCharacters,
        narrationDurationMs,
        renderedDurationMs,
        storedBytes,
        costBasis: "Provider-native usage units; no invented dollar estimate",
      },
      agents: [
        agent("hermes", fresh ? "active" : "standby", "Hermes coordinator", "Routes goals and tools", latestActivityAt ? `Last durable activity ${latestActivityAt}` : "Awaiting first event", latestActivityAt || null),
        agent("logbook", "ready", "Logbook", "Durable journal memory", `${journal.length} recent factual events indexed`, journal[0]?.occurredAt ?? null),
        agent("correspondent", activeRuns.length ? "working" : "ready", "Correspondent", "Evidence-to-story pipeline", latestRun ? `Latest run: ${latestRun.status.replaceAll("_", " ")}` : "No run yet", latestRun?.updatedAt ?? null),
        agent("approval", pendingApprovals.length ? "attention" : "clear", "Human approval gate", "Exact artifact governance", pendingApprovals.length ? `${pendingApprovals.length} artifact${pendingApprovals.length === 1 ? "" : "s"} awaiting decision` : "No approvals waiting", approvals[0]?.approvedAt ?? null),
      ],
      runs: runs.map((run) => {
        const publication = publicationByRun.get(String(run._id));
        const approval = approvalByRun.get(String(run._id));
        return {
          id: String(run._id),
          runKey: run.runKey,
          title: run.storyTitle ?? "Story discovery",
          angle: run.storyAngle ?? null,
          status: run.status,
          stateVersion: run.stateVersion,
          artifactVersion: run.artifactVersion,
          evidenceCount: run.evidenceAssetIds.length,
          journalCount: run.journalEventIds.length,
          pendingRequest: run.pendingAssetRequest
            ? {
                kind: run.pendingAssetRequest.kind,
                prompt: run.pendingAssetRequest.prompt,
                requestedAt: run.pendingAssetRequest.requestedAt,
              }
            : null,
          approvedAt: approval?.approvedAt ?? null,
          publicationSlug: publication?.publicSlug ?? null,
          failureReason: run.failureReason ?? null,
          createdAt: run.createdAt,
          updatedAt: run.updatedAt,
        };
      }),
      journal: journal.map((event) => ({
        id: String(event._id),
        kind: event.kind,
        source: event.source,
        summary: event.summary,
        details: event.details ?? null,
        occurredAt: event.occurredAt,
      })),
      artifacts: visibleAssets.map((asset) => ({
        id: String(asset._id),
        runId: asset.contentRunId ? String(asset.contentRunId) : null,
        kind: asset.kind,
        purpose: asset.purpose,
        artifactVersion: asset.artifactVersion ?? null,
        externalUrl: asset.externalUrl ?? null,
        storageId: asset.storageId ?? null,
        contentType: asset.contentType ?? null,
        sizeBytes: asset.sizeBytes ?? null,
        durationMs: asset.durationMs ?? null,
        width: asset.width ?? null,
        height: asset.height ?? null,
        createdAt: asset.createdAt,
      })),
      approvals: approvals.map((approval) => ({
        id: String(approval._id),
        runId: String(approval.contentRunId),
        artifactVersion: approval.artifactVersion,
        channel: approval.channel,
        approvedBy: approval.approvedBy,
        approvedAt: approval.approvedAt,
      })),
      publications: published.map((publication) => ({
        id: String(publication._id),
        runId: String(publication.contentRunId),
        slug: publication.publicSlug,
        title: publication.title,
        destination: publication.destination,
        artifactVersion: publication.artifactVersion,
        publishedAt: publication.publishedAt ?? publication.updatedAt,
      })),
    };
  },
});

export const updateAgent = internalMutation({
  args: {
    agentId: v.union(
      v.literal("hermes"),
      v.literal("logbook"),
      v.literal("correspondent"),
      v.literal("approval"),
    ),
    status: v.union(v.literal("running"), v.literal("paused")),
    operatingBrief: v.string(),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const brief = args.operatingBrief.trim();
    const actor = args.actor.trim();
    if (brief.length < 20 || brief.length > 800) {
      throw new ConvexError({ code: "OPERATING_BRIEF_LENGTH", min: 20, max: 800 });
    }
    if (!actor || actor.length > 160) throw new ConvexError({ code: "INVALID_OPERATOR" });
    const existing = await ctx.db
      .query("operatorAgents")
      .withIndex("by_workspace_agent", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("agentId", args.agentId),
      )
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        status: args.status,
        operatingBrief: brief,
        version: existing.version + 1,
        updatedBy: actor,
        updatedAt: now,
      });
      return { id: String(existing._id), version: existing.version + 1, updatedAt: now };
    }
    const id = await ctx.db.insert("operatorAgents", {
      workspaceId: DEMO_WORKSPACE_ID,
      agentId: args.agentId,
      status: args.status,
      operatingBrief: brief,
      version: 1,
      updatedBy: actor,
      updatedAt: now,
    });
    return { id: String(id), version: 1, updatedAt: now };
  },
});

export const reviewArtifact = internalMutation({
  args: {
    contentRunId: v.id("contentRuns"),
    decision: v.union(v.literal("approve"), v.literal("request_changes")),
    note: v.optional(v.string()),
    actor: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = args.actor.trim();
    if (!actor || actor.length > 160) throw new ConvexError({ code: "INVALID_OPERATOR" });
    const gate = await ctx.db
      .query("operatorAgents")
      .withIndex("by_workspace_agent", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("agentId", "approval"),
      )
      .unique();
    if (gate?.status === "paused") throw new ConvexError({ code: "APPROVAL_GATE_PAUSED" });
    const run = await ctx.db.get(args.contentRunId);
    if (!run || run.workspaceId !== DEMO_WORKSPACE_ID) throw new ConvexError({ code: "CONTENT_RUN_NOT_FOUND" });
    if (run.status !== "awaiting_approval" || !run.currentArtifactAssetId || run.artifactVersion < 1) {
      throw new ConvexError({ code: "RUN_NOT_AWAITING_APPROVAL", status: run.status });
    }
    const existing = await ctx.db
      .query("approvals")
      .withIndex("by_workspace_run_version", (q) =>
        q.eq("workspaceId", DEMO_WORKSPACE_ID).eq("contentRunId", run._id).eq("artifactVersion", run.artifactVersion),
      )
      .unique();
    if (args.decision === "approve") {
      if (existing) return { decision: "approve" as const, approvalId: String(existing._id), idempotent: true };
      const approvalId = await ctx.db.insert("approvals", {
        workspaceId: DEMO_WORKSPACE_ID,
        chatIdentity: run.chatIdentity,
        contentRunId: run._id,
        artifactVersion: run.artifactVersion,
        artifactAssetId: run.currentArtifactAssetId,
        approvalKey: `dashboard:${run._id}:v${run.artifactVersion}`,
        approvedBy: actor,
        channel: "dashboard",
        externalApprovalId: args.note?.trim().slice(0, 200) || undefined,
        approvedAt: Date.now(),
      });
      return { decision: "approve" as const, approvalId: String(approvalId), idempotent: false };
    }
    if (existing) throw new ConvexError({ code: "ARTIFACT_ALREADY_APPROVED" });
    await ctx.db.patch(run._id, {
      status: "scripting",
      stateVersion: nextStateVersion(run.stateVersion),
      updatedAt: Date.now(),
    });
    return { decision: "request_changes" as const, runId: String(run._id) };
  },
});
