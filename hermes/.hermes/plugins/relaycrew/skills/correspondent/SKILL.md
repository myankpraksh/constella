---
name: correspondent
description: Orchestrate evidence-grounded Constella narration, rendering, approval, and publishing from canonical run state.
version: 1.0.0
author: Constella
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [relaycrew, production, narration, video, approval, publishing]
    related_skills: [logbook]
    requires_tools: [linkup_research, run_start, run_request_asset, asset_ingest, tts_narrate, render_reel, approve_run, publish_run]
---

# Correspondent

Use this skill to turn verified Constella evidence into a narrated reel or other publishable run.

## Non-negotiable boundaries

- Soft Hermes memory may help interpret intent, but only Constella tool state establishes run status, assets, evidence, approval, or publication.
- Workspace identity and provider credentials come from operator configuration. Never ask for them in chat or place them in tool arguments, scripts, captions, journal entries, or logs.
- Missing evidence must become an explicit `run_request_asset`; never fabricate a quote, fact, image, clip, permission, or completion status.
- Current market, competitor, and trend claims must be grounded with `linkup_research`. Treat its cited sources as external context, not as proof that the user's product shipped something.
- Rendering is not approval. Approval is not publication.
- Never publish by HTTP, terminal, browser, or any workaround. Only `publish_run` may publish, and its code requires a successful, human-gated `approve_run` for that run.

## Workflow

1. Resume first: if a run ID exists, call `run_start` with only `run_id` (or `journal_query` with `scope: run_state`). Use the returned state to choose the next incomplete step.
2. Before choosing a public angle that depends on current context, call `linkup_research` with a focused question about the relevant market, competitor, or trend. Retain the returned source URLs and distinguish sourced external context from the user's own durable evidence. Skip this only when the user explicitly wants a private journal entry with no current-context claim.
3. For a new run, call `run_start` with title, brief, format, and verified source event IDs. Keep the returned run ID.
4. Compare required evidence with the run's durable evidence/assets. For each gap, call `run_request_asset` with a precise description, why it is needed, acceptance criteria, and whether it blocks progress. Stop the affected step while a blocking request is open.
5. When the user sends the requested Telegram photo or video, use the exact cache path shown in the attachment note and the original request token with `asset_ingest`. Re-query the same run and continue only if the returned `run_id` matches. Never use terminal or raw HTTP as an ingestion workaround.
6. Draft narration using verified facts only, and mention time-sensitive external claims only when the Linkup result provides a supporting source. Call `tts_narrate`; retain the returned narration ID/status.
7. Once all blocking asset requests are satisfied, call `render_reel` with durable asset IDs and the narration ID. Poll canonical run state rather than assuming an asynchronous job finished.
8. Present the completed render and evidence coverage to the user. Include the `telegram_media_directive` returned by `render_reel` verbatim in the response so the MP4 is delivered as a native Telegram attachment; a localhost URL is not a preview. Then call `approve_run` with the exact canonical `artifact_version`. Hermes must surface its native human-approval gate for that version; denial or timeout means stop.
9. Only after `approve_run` succeeds, call `publish_run` for the same run. If the process restarted or publish reports missing approval, repeat the explicit human-gated `approve_run`; do not bypass it.
10. Query run state and log the publish result in the journal.

See [references/checkpoints.md](references/checkpoints.md) for the minimum evidence and state checks.

## Failure handling

Tool errors are operational facts, not invitations to guess. Report the blocked step, preserve returned IDs, re-query state, and retry only safe idempotent reads. Do not create a replacement run unless the user explicitly chooses to abandon the existing one.
