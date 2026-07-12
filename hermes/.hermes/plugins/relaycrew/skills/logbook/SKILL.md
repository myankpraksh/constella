---
name: logbook
description: Maintain factual Constella history while separating soft Hermes memory from canonical operational state.
version: 1.0.0
author: Constella
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [relaycrew, journal, memory, evidence, operations]
    related_skills: [correspondent]
    requires_tools: [journal_log_event, journal_query]
---

# Logbook

Use this skill whenever the user asks what happened, records a decision, supplies evidence, or resumes Constella work.

## Memory boundary

- Hermes memory is soft context: preferences, conversational shorthand, and helpful recollections. It may be stale or incomplete.
- Constella journal and run records are operational Convex state: IDs, status, evidence, approvals, artifacts, jobs, and publish outcomes. They are canonical.
- Never copy a soft-memory claim into operational state as fact without user evidence or a durable tool result.
- Never treat conversation continuity as proof that an operational step completed.

## Procedure

1. Before resuming, call `journal_query` with `scope: run_state` and the known run ID. If the ID is unknown, query the journal using the user's concrete terms.
2. Base the next action only on returned tool state. Mention discrepancies with soft memory plainly.
3. Record material decisions, blockers, evidence received, and completed milestones with `journal_log_event`.
4. Attach `evidence_ids` whenever a factual statement depends on evidence. If evidence is absent, label the entry as an observation or blocker, never verified fact.
5. Return the durable event/run IDs so later sessions can resume deterministically.

For event categories and examples, read [references/events.md](references/events.md).

## Missing evidence

State exactly what is missing, why it matters, and what would satisfy it. For production assets, switch to Correspondent and call `run_request_asset`; do not improvise media, quotes, permissions, or facts.

## Verification

Re-query the journal or run state after a material write. A conversational acknowledgement is not verification.
