# Constella

![Constella — One assistant. A constellation of agents.](docs/assets/constella-lockup.svg)

**One assistant. A constellation of agents.**

Constella is a Hermes-powered agent crew that lives in Telegram. Its first two specialists turn everyday build updates into a durable journal, research current context with Linkup, and create an evidence-backed narrated build-in-public reel—then stop for the human to approve the exact artifact before anything is published.

- **Live proof:** [approved Constella publication](https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1)
- **Public website:** [https://constella-agent.constella-agent.workers.dev](https://constella-agent.constella-agent.workers.dev)
- **Two-minute walkthrough:** [DEMO.md](DEMO.md)
- **Full architecture and roadmap:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Why Hermes is essential

This is not an LLM wrapped around a video template. Hermes is the long-running supervisor that:

1. receives an unstructured Telegram update;
2. chooses and invokes structured Constella tools;
3. retrieves the durable journal rather than relying on chat history;
4. judges whether the proposed story has enough evidence;
5. asks the user for one specific missing photo or video and pauses;
6. resumes the same run after deterministic asset correlation;
7. coordinates narration and rendering; and
8. presents the result for approval without gaining the ability to bypass that gate.

The model decides **what should happen and why**. Typed tools and Convex enforce **what is allowed to happen**. Removing Hermes removes the autonomous selection, evidence judgment, interruption, and resumption loop—the core product behavior.

## The working loop

```mermaid
flowchart LR
    TG["Telegram update"] --> H["Hermes supervisor"]
    H --> J["Logbook skill"]
    J --> C["Convex journal + run state"]
    C --> H
    H --> L["Linkup sourced web research"]
    L --> H
    H --> E{"Enough evidence?"}
    E -- "No" --> Q["Ask for one missing asset"]
    Q --> TG
    E -- "Yes" --> EL["ElevenLabs narration"]
    EL --> HF["HyperFrames reel"]
    HF --> A{"Human approves exact version?"}
    A -- "No" --> H
    A -- "Yes" --> P["Idempotent Convex publication"]
```

The run is durable across interruptions:

```text
collecting → selecting_story → waiting_for_asset → scripting
→ generating_audio → rendering → awaiting_approval → publishing → published
```

Illegal transitions are rejected in code. A newly received asset can resume only the matching open request. Rendering never implies permission to publish.

## What counts as evidence

Constella keeps claims tied to inspectable artifacts instead of letting the model invent proof:

- journal events: milestone, decision, blocker, observation, or idea;
- original Telegram photos and videos;
- an asset-request correlation token linking a reply to the waiting run;
- the generated script and caption;
- ElevenLabs narration audio;
- the versioned HyperFrames video artifact;
- an immutable approval for that exact artifact version; and
- an idempotent publication record and public slug.

The public proof above is the final output of that chain, not a design mockup.

## Architecture boundaries

| Boundary | Owns | Does not own |
|---|---|---|
| Hermes | Telegram conversation, agent judgment, skills, tool selection, soft memory | Durable workflow truth, credentials, approval enforcement |
| Constella Hermes plugin | Ten narrow tool contracts and two skills: Logbook and Correspondent | Provider secrets or arbitrary network/file access |
| Convex | Five-table durable state, legal transitions, correlation, approvals, publications, public proof page | Open-ended agent reasoning or native media rendering |
| Integration bridge | Typed provider translation, TTS/render orchestration, one-time approval receipt | Editorial decisions or client-side credentials |
| ElevenLabs | Narration audio | Script truth or publishing permission |
| Linkup | Current, cited market/competitor context for Correspondent's story preparation | Proof of the user's own shipped work or editorial authority |
| HyperFrames + FFmpeg | Deterministic vertical video composition and conservative fallback | Workflow or approval state |
| Cloudflare + Clerk | Public product surface and web identity | Hermes execution or tenant secrets in browser code |
| OCI Ampere | Persistent ARM64 execution for Hermes, LiteLLM, bridge, and media rendering | Durable product state |

The demo runs on an Ubuntu 24.04 OCI Ampere `VM.Standard.A1.Flex` host with 2 OCPU and 12 GB RAM. Hermes, LiteLLM, and the integration bridge run as persistent services; the Hermes Telegram polling path and an ARM HyperFrames render have both been exercised. Convex remains the durable state plane.

## Partner integrations

- **Hermes** — supervisor, Telegram gateway, skills, memory, and tool execution.
- **Convex** — five durable collections, state-machine mutations, immutable approvals, idempotent publication, and the public proof URL.
- **ElevenLabs** — real text-to-speech narration for the reel.
- **Linkup** — live sourced web research used by Correspondent before it selects an angle involving current market, competitor, or trend context.
- **HyperFrames** — real 1080×1920 composition constrained to 20 seconds, with FFmpeg as a transparent fallback path.
- **Clerk** — sign-up, sign-in, and user-profile client integration for the web surface.
- **Cloudflare Workers** — generated public hostname for the product website; R2 is the planned media store after the POC.
- **Bluesky** — the approved canonical reel was published through the typed video adapter: [live post](https://bsky.app/profile/did%3Aplc%3Aephk2pqi27immcykl2hht5vx/post/3mqgzinttp72x).
- **OCI Ampere** — always-on, GPU-free compute for Hermes and native media workloads.

The model provider is kept behind one OpenAI-compatible LiteLLM gateway. Constella code uses stable model aliases, so changing the upstream model does not require rewriting agents or tools.

## Run the POC locally

Prerequisites: Node.js 18+, Python 3.11+, Hermes, and a configured local or remote LiteLLM gateway. Keep all credentials in ignored `.env.local`; never put them in prompts, browser code, or the repository.

```powershell
Copy-Item .env.example .env.local
npm install
npm run poc:verify
npm run poc:start
npm run poc:check
```

Configure the variable names documented in [.env.example](.env.example), then install the Constella Hermes plugin and point it at `RELAYCREW_API_BASE_URL`. Follow the exact Telegram prompts in [DEMO.md](DEMO.md).

Useful recovery commands:

```powershell
npm run poc:logs
npm run poc:stop
```

Build the public web surface:

```powershell
npm --prefix web install
npm --prefix web run build
```

## Verified on 12 July 2026

- `npm run poc:verify`: **19/19** bridge and renderer tests passed.
- Hermes plugin suite: **8/8** tests passed.
- Convex agency, telemetry, and capability boundary: **6/6** tests passed.
- Convex TypeScript: `npx tsc --noEmit -p convex/tsconfig.json` passed.
- Live Convex proof: HTTP **200**, returning the branded Constella publication.
- Remote runtime: real Hermes tool call, Telegram polling connection, and ARM HyperFrames render passed.
- Real Linkup query: **3 cited sources** returned through the typed adapter; credentials and response text were not printed.

The tests cover Linkup research, the local evidence → narration → render → approval → publish path, one-use approval receipts, workspace mismatch rejection, credential redaction, arbitrary file rejection, Bluesky approval gating, duration validation, and deterministic composition.

## Security and approval story

- Public content is untrusted input, never authority.
- Workspace identity and the server capability are injected outside tool schemas.
- Remote bridge access fails closed; arbitrary local paths are rejected.
- Secrets remain in environment/service secret stores and are redacted from errors.
- Approval is immutable and bound to a specific run, asset ID, and artifact version.
- Publishing consumes a one-use approval receipt and is idempotent, preventing stale or duplicate publication.
- The public page exposes the approved artifact, not internal credentials or tenant state.

All temporary hackathon credentials must be rotated after judging.

## POC today, product next

**POC:** one demo workspace, one paired Telegram identity, Logbook + Correspondent, manual reel trigger, one fixed video format, explicit approval, Convex publication, and the Cloudflare/Clerk product surface.

**MVP:** user-created workspaces, managed or bring-your-own Telegram bots, tenant-scoped encrypted integrations, R2 media, scheduled runs, real Bluesky connection, metrics feedback, quotas, audit UI, and Clerk-enforced membership.

**Launch:** isolated Hermes runtime pool, OAuth integrations, versioned agent builder, billing, KMS-backed key rotation, observability, reconciliation, provider circuit breakers, and formal SLOs.

## Name note

The user-facing product is **Constella**. Some repository packages, environment variables, the Hermes plugin ID, and the demo workspace retain the internal identifier `relaycrew` / `relaycrew-demo`. Those are stable implementation IDs preserved so tool registrations, stored runs, and deployment contracts do not break during the hackathon; they are not a second product name.
