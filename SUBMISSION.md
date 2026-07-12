# Constella — hackathon submission

> **One assistant. A constellation of agents.**

Constella is a Hermes-powered Telegram crew that remembers what a builder shipped, uses Linkup to research current context, autonomously finds the strongest build-in-public story, asks for missing evidence, creates a narrated reel, and waits for approval of the exact artifact before publishing.

## Try the proof

- **Canonical demo artifact:** [https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1)
- **Constella website:** [https://constella-agent.constella-agent.workers.dev](https://constella-agent.constella-agent.workers.dev)
- **Telegram demo:** use the paired Constella bot and the prompts in [DEMO.md](DEMO.md).

The canonical artifact is live and was verified to return HTTP 200 on 12 July 2026.

## The problem

Builders accumulate raw progress in chats, screenshots, commits, voice notes, and memory. Posting consistently is a second job, while generic “write me a post” tools tend to produce unsupported claims and still require the human to reconstruct the story.

Constella turns the work itself into a factual journal and delegates the editorial loop to a persistent agent. It can stop, ask for proof, and resume later—without treating chat history as a database or silently publishing a model guess.

## Why this could not be an LLM wrapper

Hermes performs four essential agent behaviors:

1. **Autonomous judgment:** it queries the journal, selects the story angle, and decides whether evidence is sufficient.
2. **Tool use:** it invokes ten typed tools across live sourced research, durable state, asset intake, narration, rendering, approval, and publication.
3. **Interruption and resumption:** it creates a specific pending asset request, waits for the user, and resumes the same run when deterministic code correlates the response.
4. **Governed action:** it can propose and assemble a public artifact, but cannot bypass the immutable approval enforced below the model layer.

An LLM-only wrapper can draft text. It cannot reliably own this long-running, evidence-gated, stateful workflow.

## 90-second judging path

1. Send Hermes a real milestone through Telegram and ask Logbook to record it.
2. Ask Correspondent for a 15-second build-in-public reel using verified facts only.
3. Watch Hermes call Linkup for current sourced context, inspect durable journal state, and request exactly one missing visual.
4. Send the requested photo or video; Hermes resumes the existing run rather than starting over.
5. ElevenLabs creates narration and HyperFrames renders the vertical reel.
6. Inspect the preview. Approve that exact artifact version.
7. Open the resulting Convex publication URL and point out the durable evidence and approval trail.

If a live provider is slow during judging, the repository includes deterministic test fixtures and an explicitly labelled FFmpeg fallback. It never writes a fake MP4 at the intended output path.

## What the system records as evidence

| Evidence | Why it matters |
|---|---|
| Structured journal event | Establishes the factual milestone, decision, blocker, or observation |
| Original photo/video | Supports the visual claim rather than asking the model to invent one |
| Correlation token | Proves which waiting run the user’s reply resumes |
| Versioned script and narration | Makes the generated claim and voice artifact inspectable |
| Versioned render | Defines the exact public candidate the user saw |
| Immutable approval | Binds human consent to the exact asset and version |
| Idempotent publication | Gives one durable outcome and prevents duplicate side effects |

## Architecture

```mermaid
flowchart TB
    U["Builder in Telegram"] --> H["Hermes supervisor on OCI Ampere"]
    H --> S1["Logbook skill"]
    H --> S2["Correspondent skill"]
    S1 --> T["Ten typed Constella tools"]
    S2 --> T
    T --> B["Loopback integration bridge"]
    B --> C["Convex durable state"]
    B --> E["ElevenLabs TTS"]
    B --> L["Linkup sourced search"]
    B --> R["HyperFrames + FFmpeg"]
    B --> BS["Approval-gated Bluesky adapter"]
    C --> P["Public proof publication"]
    W["Clerk-enabled website on Cloudflare Workers"] --> P
```

Responsibility is intentionally split:

- **Hermes decides:** which event matters, which evidence is missing, what to ask, and how to tell the story.
- **Convex enforces:** canonical state, legal transitions, exact pending request, immutable approval, idempotent publication.
- **Adapters execute:** provider calls using server-held credentials and typed inputs.
- **The human authorizes:** the exact rendered version before any public side effect.

There is no duplicate workflow coordinator. Convex is the durable workflow engine; Hermes is the reasoning and conversation plane.

## Partner usage

| Partner | Concrete use in Constella |
|---|---|
| Hermes | Persistent Telegram supervisor, real tool invocation, two skills, autonomous evidence request and workflow resumption |
| Convex | Five-table state plane, guarded transitions, approvals, publications, and the live public artifact |
| ElevenLabs | Narration audio for the generated reel |
| Linkup | Live sourced search used by Correspondent to ground current market, competitor, and trend context before story selection |
| HyperFrames | 1080×1920, ≤20-second reel composition; exercised on Windows and OCI ARM64 |
| Clerk | Sign-up/sign-in/user-profile integration in the product website |
| Cloudflare | Workers-hosted public web surface on a generated hostname; R2 is reserved for the MVP media plane |
| Bluesky | Typed video adapter plus a real publication of the human-approved canonical artifact: [live post](https://bsky.app/profile/did%3Aplc%3Aephk2pqi27immcykl2hht5vx/post/3mqgzinttp72x) |
| OCI | Ubuntu 24.04 Ampere A1 host, 2 OCPU/12 GB, running persistent LiteLLM, bridge, and Hermes gateway services |

The central LiteLLM gateway gives every agent and worker one OpenAI-compatible model boundary. Provider-specific credentials and model IDs remain outside Constella application code.

## Verified evidence

The following checks passed on 12 July 2026:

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

Coverage includes:

- the full local evidence → narration → render → approval → publish loop;
- ten Hermes tools and both skills registering correctly;
- typed Linkup search forwarding, citation normalization, and provider-secret redaction;
- publish blocked until approval and receipt consumed only once;
- workspace mismatch and missing capability rejection;
- no credential/upstream-body leakage in failures;
- arbitrary local-file rejection;
- Bluesky publication staying approval-gated;
- deterministic caption timing and the 20-second duration ceiling.

## Human approval and security

Constella treats Telegram content, retrieved pages, and journal text as untrusted. Model output cannot change a run directly or invent authority.

- Workspace identity and the server-only bridge capability are injected outside model-facing schemas.
- The Hermes bridge accepts loopback traffic by default and fails closed for unsafe remote configuration.
- Provider credentials stay in environment/service secret stores, never Convex client queries, prompts, or browser bundles.
- An approval is immutable and tied to `runId + artifactAssetId + artifactVersion`.
- Publish requires the matching one-use approval receipt and an allowed state transition.
- Idempotency keys prevent retries from creating duplicate posts.
- Errors redact credentials and provider response bodies.

Temporary hackathon credentials are intentionally excluded from this repository and must be rotated after the event.

## Scope honesty

### Working POC

- one test workspace and paired Telegram identity;
- Hermes Logbook and Correspondent skills;
- durable journal and reel state;
- deterministic missing-evidence request and resumption;
- live Linkup research for current story context;
- ElevenLabs narration and HyperFrames rendering;
- Telegram preview and explicit approval;
- public Convex journal artifact;
- Clerk-enabled website prepared for Cloudflare Workers;
- tested, approval-gated Bluesky adapter.

### MVP next

- self-serve Clerk workspaces and role enforcement;
- managed or bring-your-own Telegram bot onboarding;
- per-tenant encrypted integration credentials;
- R2 source and finished media;
- production Bluesky connection and publication metrics;
- schedules, quotas, audit UI, and retry/reconciliation jobs.

### Launch later

- isolated, autoscaled Hermes runtime pool;
- OAuth social connections and additional channels;
- declarative agent builder with versioned skills/tool allowlists;
- billing, KMS-backed key rotation, observability, SLOs, and disaster recovery.

## Repository guide

| Path | Purpose |
|---|---|
| `hermes/` | Constella plugin, ten tools, Logbook and Correspondent skills, safety tests |
| `convex/` | Five-table schema, state machine, bridge actions, approvals, publications, public HTTP surface |
| `server/` | Local/Convex bridge, Linkup, ElevenLabs and Bluesky adapters, renderer orchestration |
| `render/` | HyperFrames composition, validation, tests, and transparent fallback artifacts |
| `web/` | Branded Clerk-enabled website deployed through Cloudflare |
| `DEMO.md` | Exact local and Telegram judging script |
| `ARCHITECTURE.md` | Multi-tenant MVP and launch design |

Some internal files and environment contracts retain `relaycrew` and the demo workspace ID `relaycrew-demo`. These are stable implementation identifiers kept to avoid breaking registered Hermes tools and existing durable runs. **Constella** is the sole user-facing product name.
