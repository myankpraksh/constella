# Constella rubric evidence — selected levels

This document maps only the three agency parameters that require operational
proof beyond the public reel. It deliberately claims L3/L4, not a higher tier.

Selected sequence: **L3, L3, L1, L1, L4, L4, L4**. Base score:
`40 + 10 + 0 + 0 + 6 + 3 + 3 = 62`. Four verified partner power-ups
(ElevenLabs, Convex, Cloudflare, Linkup) add `4 × 25 = 100`, for **162 total**.

## Agent org structure — L3

**Rubric bar:** clear roles (manager plus specialists) with static routing.

- `supervisor` is the Hermes manager. It classifies the request, dispatches one
  specialist, reviews the result, and enforces the exact-version approval gate.
- `logbook` owns durable milestones, decisions, blockers, lessons, and evidence.
- `correspondent` owns current-context research, evidence gaps, narration,
  rendering, approval, and publication.
- `convex/lib/agency.ts` is the authoritative static category-to-role table.
- Every real dispatch writes an `agentHandoffs` receipt. `journal.record`,
  `runs.create`, and deterministic evidence resumption create these receipts in
  the same transaction as the state change.

Mentor proof:

```powershell
npx convex run agency:recentHandoffs '{"limit":10}'
```

Live proof run `jd79gg53hyx2skxc087h22rrsd8acmpc` contains two receipts
sharing journal event `jh73vpxswfznwge30w0rchcvd58adh7c`: Supervisor →
Logbook and Supervisor → Correspondent. This is inspectable in the canonical
Convex deployment.

The trace shows `managerRole=supervisor`, the named receiving specialist,
category, task, carried journal IDs, policy references, and status. Constella
does not claim L4 dynamic planning or revision review.

## Agent handoffs and memory — L4

**Rubric bar:** context survives the task and one or two handoffs; recent user
history informs follow-up and relevant context passes forward.

The canonical flow supplies three explicit context fields at every dispatch:

- `currentTask`: what is happening now;
- `recentJournalEventIds`: the builder's relevant durable history;
- `policyRefs`: the rules the specialist must preserve.

The supervisor gives Correspondent the journal events selected for the story.
When Correspondent requests missing proof, Convex stores the request token and
run state. The later Telegram asset is matched by deterministic code and creates
a second `content.asset_resume` handoff containing the same run and journal
history. The user does not have to repeat the story, request, or evidence.

Mentor proof:

```powershell
npx convex run agency:forRun '{"contentRunId":"<live-run-id>"}'
npx convex run runs:get '{"contentRunId":"<live-run-id>"}'
```

Use the live Telegram flow: create a run, let Hermes request one image, send the
image later, and show that the same run resumes with the earlier journal IDs.
Constella does not claim L5 full user lifetime and business-policy memory.

## Cost and latency per task — L4

**Rubric bar:** a representative task completes in 1–5 minutes or costs
$0.10–$0.50, with the worse measure governing, verified by a live timer and
per-step trace.

`runTelemetry` stores immutable per-step receipts. The server records:

- Linkup elapsed time and its published Search `sourcedAnswer` price: $0.006 for
  fast/standard, $0.055 for deep;
- ElevenLabs elapsed time and the response `character-cost` converted using the
  Multilingual v2 public rate of $0.10 per 1,000 characters;
- HyperFrames native render elapsed time and zero incremental provider API cost
  on the already-running OCI Ampere demo worker;
- total journal-to-approved-publication wall-clock time at publication.

Mentor proof:

```powershell
npx convex run telemetry:summary '{"contentRunId":"<live-run-id>"}'
```

Also open the LiteLLM dashboard for the model portion of the same live run.
Claim L4 only when the fresh representative flow completes in the 1–5 minute
band and its complete provider spend remains at or below $0.50. The trace never
invents a dollar price when a provider does not expose one.

Live receipt on proof run `jd79gg53hyx2skxc087h22rrsd8acmpc`: a real Linkup
standard sourced-answer search returned three sources in **2,779 ms** and
persisted its published **$0.006** per-call cost with `errorCount=0`.
