export const AGENT_ROLES = {
  supervisor: {
    role: "supervisor",
    job: "Classify the request, dispatch a specialist, review the result, and enforce approval policy.",
  },
  logbook: {
    role: "logbook",
    job: "Capture and retrieve durable builder milestones, decisions, blockers, lessons, and evidence.",
  },
  correspondent: {
    role: "correspondent",
    job: "Research, select an evidence-backed story, request missing proof, and produce an approval-gated reel.",
  },
} as const;

export type AgentRole = keyof typeof AGENT_ROLES;
export type SpecialistRole = Exclude<AgentRole, "supervisor">;
export type TaskCategory =
  | "journal.update"
  | "journal.query"
  | "content.make_post"
  | "content.asset_resume"
  | "content.approve_publish";

/**
 * L3 organization is intentionally static: Hermes is the manager and this
 * table is the authoritative category-to-specialist dispatch contract.
 */
export const STATIC_AGENT_ROUTES = {
  "journal.update": "logbook",
  "journal.query": "logbook",
  "content.make_post": "correspondent",
  "content.asset_resume": "correspondent",
  "content.approve_publish": "correspondent",
} as const satisfies Record<TaskCategory, SpecialistRole>;

export function routeAgentTask(category: TaskCategory): SpecialistRole {
  return STATIC_AGENT_ROUTES[category];
}

export function handoffPolicies(category: TaskCategory): readonly string[] {
  if (category.startsWith("journal.")) {
    return ["journal/idempotent-ingest", "tenant/workspace-boundary"];
  }
  return [
    "story/evidence-before-generation",
    "publication/exact-artifact-approval",
    "publication/idempotent-side-effects",
  ];
}

