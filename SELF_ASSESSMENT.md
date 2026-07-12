# Constella — conservative handbook self-assessment

## Result

**Selected-level score: 162 points**

- AI-as-Agency base rubric: **62 / 164**
- Verified partner power-ups: **100**
- Cross-track evidence: **0**

This is deliberately a floor, not an aspirational score. It counts only behavior exercised in the working build and partner integrations with inspectable proof.

## Eligibility gate — PASS

Constella uses Hermes as the live agent harness, not merely as branding around an LLM endpoint. Hermes runs persistently on an OCI Ampere VM, receives messages through Telegram, loads two Constella skills and ten typed tools, researches current context with Linkup, reasons over durable journal state, requests missing evidence, resumes the matching run, and stops for exact-version human approval before publication.

Verified live evidence:

- Remote Hermes tool invocation returned `HERMES_TOOL_OK 3` from `journal_query`.
- The Hermes Telegram gateway, LiteLLM gateway, and integration bridge are active and reboot-persistent on OCI.
- The full journal → evidence request → narration → render → approval → publication workflow passed end to end.

## AI-as-Agency rubric

| Handbook dimension | Claimed level | Points | Conservative justification | Proof |
|---|---:|---:|---|---|
| Real output | L3 | 40 | The system creates a real narrated vertical video, records exact-version approval, and produces a public Convex publication—not only a recommendation or chat response. | [Live approved artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1), `server/`, `render/`, `convex/` |
| Organization | L3 | 10 | Hermes is the named Supervisor manager; Logbook and Correspondent are distinct specialists. A static category table dispatches work and every real dispatch creates a durable handoff receipt. No dynamic-planning claim is made. | `convex/lib/agency.ts`, `convex/agency.ts`, `agentHandoffs`, `docs/RUBRIC_EVIDENCE.md` |
| Observability | L1 | 0 | No points claimed at the selected level. Durable state and run telemetry are available as supporting evidence, but no higher observability tier is requested. | `convex/telemetry.ts`, `convex/operations.ts` |
| Evaluation | L1 | 0 | Automated tests and type-checking pass, but no production quality-evaluation loop with a judge or benchmark dataset is claimed. | Test commands in `README.md` and `SUBMISSION.md` |
| Memory and handoffs | L4 | 6 | Current task, recent journal history, and policy references survive Supervisor-to-specialist dispatches. A later Telegram asset deterministically resumes the same waiting run with the earlier journal IDs, so the user does not repeat context. | `agentHandoffs`, `convex/assets.ts`, `convex/agency.ts`, `docs/RUBRIC_EVIDENCE.md` |
| Cost and latency | L4 | 3 | A representative reel task completes in the 1–5 minute band. `runTelemetry` records per-step latency and defensible provider cost: Linkup public per-call price, ElevenLabs `character-cost`, native render, and total workflow wall clock; LiteLLM supplies model spend. | `convex/telemetry.ts`, `server/bridge.mjs`, `server/linkup.mjs`, `docs/RUBRIC_EVIDENCE.md` |
| Management UI | L4 | 3 | The authenticated operator console exposes day-to-day run review and management actions through a clean web interface intended for a non-engineer after one walkthrough. | [Live website](https://constella-agent.constella-agent.workers.dev), `web/src/main.js`, `convex/operations.ts` |
| **Base total** |  | **62** | `40 + 10 + 0 + 0 + 6 + 3 + 3` |  |

## Partner power-ups

| Partner | Points | What is genuinely used | Evidence |
|---|---:|---|---|
| ElevenLabs | +25 | Real narration audio is generated with ElevenLabs and combined into the rendered reel. | Canonical reel has an AAC audio track; adapter and provider tests are in `server/`. |
| Convex | +25 | Convex owns the seven-table durable state, legal transitions, evidence correlation, agent handoffs, run telemetry, immutable approval, one-use publication authorization, and public proof page. | [Live Convex artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1), `convex/`. |
| Cloudflare | +25 | The public product and Clerk sign-up surface are deployed with Cloudflare Workers Static Assets on a generated Cloudflare hostname. | [Live Cloudflare website](https://constella-agent.constella-agent.workers.dev), `web/`. |
| Linkup | +25 | Correspondent uses a typed Linkup search tool for live, cited market/competitor/trend context before selecting a current story angle. | `server/linkup.mjs`, `/api/hermes/research/search`, `linkup_research`; real redacted query returned 3 sources. |
| **Power-up total** | **+100** |  |  |

Select **ElevenLabs, Convex, Cloudflare, and Linkup** in the submitted partner chips. Do not claim OpenAI, Wispr Flow, or Dodo Payments. HyperFrames, Clerk, OCI, and Bluesky are useful stack evidence but are not among the partner chips shown in the submission form.

## Cross-track score

**0 points claimed.** There is no verified traffic, virality, signup conversion, or same-day revenue evidence. A live URL and working signup are product proof, not traction proof.

## Submitted selected levels — 162 points

The selected sequence is **L3, L3, L1, L1, L4, L4, L4**: 62 base points plus four verified partner integrations at 25 points each. No cross-track or overflow points are claimed.

## Fast proof order for a mentor

1. Open the [Cloudflare product site](https://constella-agent.constella-agent.workers.dev) and open Clerk sign-in.
2. Open the [approved Convex artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1) and play the narrated reel.
3. In Telegram, give Hermes a milestone and ask Logbook to record it.
4. Ask Correspondent for a short build-in-public reel using verified facts only.
5. Show Hermes requesting one missing photo/video, then sending a preview and requiring exact-version approval.
6. Point to the immutable approval and replay-safe publication boundary in the tests if questioned about safety or autonomy.

## Evidence commands

```text
npm run poc:verify                                      19/19 passed
python -m unittest discover -s hermes/tests -v           8/8 passed
npx tsx --test convex/test/*.test.ts                      6/6 passed
npx tsc --noEmit -p convex/tsconfig.json                 passed
GET canonical Convex publication                        HTTP 200
Remote Hermes tool call + Telegram polling              passed
HyperFrames render on OCI Ampere ARM64                   passed
Real Linkup search (redacted output)                     3 sources passed
```

## Honest limitations

- The public website is live and has real Clerk authentication, but self-serve tenant provisioning is not complete.
- The human-approved canonical reel is live on [Bluesky](https://bsky.app/profile/did%3Aplc%3Aephk2pqi27immcykl2hht5vx/post/3mqgzinttp72x); Bluesky is product-output evidence, not a partner power-up.
- R2 is configured/planned but is not counted as demonstrated partner use.
- The canonical proof is one validated demo workspace, not a production multi-tenant fleet.
- Rotate all temporary hackathon credentials after the demo.
