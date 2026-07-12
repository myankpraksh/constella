# Constella — conservative handbook self-assessment

## Result

**Conservative score: 126 points**

- AI-as-Agency base rubric: **51 / 164**
- Verified partner power-ups: **75**
- Cross-track evidence: **0**

This is deliberately a floor, not an aspirational score. It counts only behavior exercised in the working build and partner integrations with inspectable proof.

## Eligibility gate — PASS

Constella uses Hermes as the live agent harness, not merely as branding around an LLM endpoint. Hermes runs persistently on an OCI Ampere VM, receives messages through Telegram, loads two Constella skills and nine typed tools, reasons over durable journal state, requests missing evidence, resumes the matching run, and stops for exact-version human approval before publication.

Verified live evidence:

- Remote Hermes tool invocation returned `HERMES_TOOL_OK 3` from `journal_query`.
- The Hermes Telegram gateway, LiteLLM gateway, and integration bridge are active and reboot-persistent on OCI.
- The full journal → evidence request → narration → render → approval → publication workflow passed end to end.

## AI-as-Agency rubric

| Handbook dimension | Claimed level | Points | Conservative justification | Proof |
|---|---:|---:|---|---|
| Real output | L3 | 40 | The system creates a real narrated vertical video, records exact-version approval, and produces a public Convex publication—not only a recommendation or chat response. | [Live approved artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1), `server/`, `render/`, `convex/` |
| Organization | L1 | 0 | Two skills and clear component boundaries exist, but the POC does not claim the handbook's higher bar for a fully modeled agency organization. | `hermes/`, `ARCHITECTURE.md` |
| Observability | L2 | 7 | Durable run state, versioned assets, approval and publication records make the important workflow stages inspectable. There is no full production tracing dashboard. | `convex/schema.ts`, `convex/`, public artifact |
| Evaluation | L1 | 0 | There are 24 passing automated tests plus type-checking, but no production quality-evaluation loop with a judge or benchmark dataset is claimed. | Test commands in `README.md` and `SUBMISSION.md` |
| Memory and handoffs | L3 | 4 | Journal memory is durable; missing-evidence requests carry a correlation token; a later Telegram asset resumes only the matching waiting run. Hermes hands typed work to provider adapters and Convex. | `convex/`, `server/`, Hermes tests |
| Cost and latency | L1 | 0 | Live model latency and native ARM rendering were measured, but the POC does not provide a credible end-to-end cost model or optimization loop. | OCI audit notes in `SUBMISSION.md` |
| Management UI | L1 | 0 | The public Cloudflare site has real Clerk sign-in, but the operator/tenant management dashboard is MVP scope rather than something claimed as shipped. | [Live website](https://constella-agent.constella-agent.workers.dev), `web/` |
| **Base total** |  | **51** |  |  |

## Partner power-ups

| Partner | Points | What is genuinely used | Evidence |
|---|---:|---|---|
| ElevenLabs | +25 | Real narration audio is generated with ElevenLabs and combined into the rendered reel. | Canonical reel has an AAC audio track; adapter and provider tests are in `server/`. |
| Convex | +25 | Convex owns five-table durable state, legal transitions, evidence correlation, immutable approval, one-use publication authorization, and the public proof page. | [Live Convex artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1), `convex/`, 2/2 bridge authorization tests. |
| Cloudflare | +25 | The public product and Clerk sign-up surface are deployed with Cloudflare Workers Static Assets on a generated Cloudflare hostname. | [Live Cloudflare website](https://constella-agent.constella-agent.workers.dev), `web/`. |
| **Power-up total** | **+75** |  |  |

Do **not** claim OpenAI, Linkup, Wispr Flow, or Dodo Payments in the submitted partner chips. They are not part of the demonstrated product path. HyperFrames, Clerk, OCI, and Bluesky are useful stack evidence but are not among the partner chips shown in the submission form.

## Cross-track score

**0 points claimed.** There is no verified traffic, virality, signup conversion, or same-day revenue evidence. A live URL and working signup are product proof, not traction proof.

## Plausible upside — 132 points

Judges could reasonably add about six points if they award the next level for the automated test-driven evaluation evidence and treat the Telegram plus Clerk web surface as a thin management interface. We should present that evidence, but the self-assessment should remain **126** unless the form explicitly encourages best-case scoring.

## Fast proof order for a mentor

1. Open the [Cloudflare product site](https://constella-agent.constella-agent.workers.dev) and open Clerk sign-in.
2. Open the [approved Convex artifact](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1) and play the narrated reel.
3. In Telegram, give Hermes a milestone and ask Logbook to record it.
4. Ask Correspondent for a short build-in-public reel using verified facts only.
5. Show Hermes requesting one missing photo/video, then sending a preview and requiring exact-version approval.
6. Point to the immutable approval and replay-safe publication boundary in the tests if questioned about safety or autonomy.

## Evidence commands

```text
npm run poc:verify                                      15/15 passed
python -m unittest discover -s hermes/tests -v           7/7 passed
npx tsx --test convex/test/bridgeAuth.test.ts             2/2 passed
npx tsc --noEmit -p convex/tsconfig.json                 passed
GET canonical Convex publication                        HTTP 200
Remote Hermes tool call + Telegram polling              passed
HyperFrames render on OCI Ampere ARM64                   passed
```

## Honest limitations

- The public website is live and has real Clerk authentication, but self-serve tenant provisioning is not complete.
- Bluesky is implemented and approval-gated in tests; no live Bluesky post is claimed.
- R2 and Linkup are configured/planned but are not counted as demonstrated partner use.
- The canonical proof is one validated demo workspace, not a production multi-tenant fleet.
- Rotate all temporary hackathon credentials after the demo.
