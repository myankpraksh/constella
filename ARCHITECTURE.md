# Constella Architecture Plan

Status: proposed architecture  
Product name: **Constella**  
Tagline: **Your AI crew, reachable from Telegram.**

> Name note: Constella is the product name for this build; trademark and domain clearance remain future launch work. The first two employees are **Logbook** (journal) and **Correspondent** (build-in-public social editor).

## 1. Product definition

Constella is a multi-tenant product in which a person or team creates a workspace, connects Telegram and external services, and hires persistent Hermes-powered agents. A main assistant supervises the workspace; specialist agents use approved skills, integrations, and deterministic workflows to perform narrow jobs.

The first complete use case is:

1. The user records progress through Telegram text, voice notes, photos, videos, links, or commits.
2. Logbook structures and remembers those events.
3. Correspondent selects a publishable story, detects missing evidence, and requests a specific asset.
4. After the user responds, it writes a script, generates ElevenLabs narration, renders a HyperFrames video, and requests approval.
5. Once approved, it publishes to the user's build journal and optionally a connected social account.
6. It later records performance metrics and uses them as context for the next editorial decision.

## 2. Product and tenant model

The **workspace** is the tenant and security boundary, not an individual Telegram chat.

- A user may belong to multiple workspaces.
- A workspace may have multiple human members.
- Agents, journal entries, assets, integrations, schedules, publications, and usage records belong to exactly one workspace.
- Every server-side query and mutation derives or validates `workspaceId`; clients cannot select an arbitrary tenant ID and receive data.
- Suggested roles are `owner`, `admin`, `editor`, and `viewer`.
- External publishing and credential management require `owner` or `admin`; draft approval requires `editor` or higher.

Telegram identities are linked to product users through a short-lived, single-use binding code. Receiving a message from a chat does not by itself grant access to a workspace.

## 3. Core boundaries

The system has five conceptual layers and three deployment planes.

### Conceptual layers

1. **Channels** — Telegram today; web, Discord, Slack, and WhatsApp later.
2. **Hermes supervisor and persistent agents** — decide what should happen and why.
3. **Skills and mini-agents** — narrow procedures and temporary reasoning workers.
4. **Tools and workflows** — deterministic, versioned actions with typed inputs and outputs.
5. **Adapters** — provider-specific authentication and API translation.

### Deployment planes

```mermaid
flowchart TB
    subgraph CP["Control plane"]
        WEB["Constella web app"]
        AUTH["Authentication and memberships"]
        REG["Agent, skill and integration registry"]
        BILL["Plans, quotas and usage"]
    end

    subgraph DP["Execution plane"]
        ING["BYO channel ingress — launch only"]
        HR["Hermes gateway and runtime pool"]
        MW["Media worker: HyperFrames and FFmpeg"]
        PUB["Publisher and metrics workers"]
    end

    subgraph SP["State plane"]
        CX["Convex: metadata, state and schedules"]
        R2["Cloudflare R2: media objects"]
        SEC["Encrypted tenant credentials"]
    end

    TG["Telegram"] --> HR
    ING --> HR
    WEB --> AUTH
    WEB --> REG
    AUTH --> CX
    REG --> CX
    HR --> MW
    HR --> PUB
    HR --> CX
    CX --> MW
    CX --> PUB
    MW --> R2
    PUB --> R2
    PUB --> SOCIAL["Bluesky and later social adapters"]
    SEC --> HR
    SEC --> PUB
```

### Non-negotiable responsibility split

Hermes and agents decide:

- which event is meaningful;
- whether evidence is missing;
- what question to ask;
- the story angle and tone;
- whether research is needed;
- when an approved policy permits an action.

Deterministic tools and workflows execute:

- validating and storing an event;
- uploading and transforming files;
- calling ElevenLabs;
- rendering HyperFrames;
- publishing an approved artifact;
- retrieving metrics;
- retrying, deduplicating, and auditing side effects.

An LLM must never directly assemble provider credentials, improvise API requests for frequent operations, or silently publish around the approval policy.

Convex mutations and scheduled functions are the workflow engine; Constella does not add a separate workflow-coordinator service. State transitions are validated by tools/mutations, never trusted from model output. Telegram messages, captions, links, commit messages, and retrieved web content are untrusted agent input. Public publishing remains safe because the publish tool verifies a durable approval record in the same transaction that records an idempotent publication.

## 4. Extension contracts

All extensions should implement stable product-owned contracts. Provider SDK types must not leak into agent prompts or the core domain.

### Event envelope

```ts
type EventEnvelope<T> = {
  eventId: string;
  workspaceId: string;
  actorId: string;
  type: string;
  occurredAt: number;
  correlationId: string;
  idempotencyKey: string;
  payload: T;
};
```

### Integration adapter

```ts
interface IntegrationAdapter {
  provider: string;
  validateCredential(input: unknown): Promise<ValidationResult>;
  capabilities(): Capability[];
  execute(action: string, input: unknown, context: TenantContext): Promise<ToolResult>;
  revoke?(connection: IntegrationConnection): Promise<void>;
}
```

### Agent manifest

```ts
type AgentManifest = {
  slug: string;
  version: string;
  role: string;
  persistent: boolean;
  skills: string[];
  toolAllowlist: string[];
  eventSubscriptions: string[];
  approvalPolicy: ApprovalPolicy;
  schedules: ScheduleDefinition[];
};
```

### Workflow contract

Every workflow is an explicit state machine. Steps receive a `workspaceId`, `runId`, and idempotency key; persist their result before scheduling the next step; and can be safely resumed.

The first workflow uses these states:

```text
collecting
  -> selecting_story
  -> waiting_for_asset
  -> scripting
  -> generating_audio
  -> rendering
  -> awaiting_approval
  -> publishing
  -> published
  -> measuring
```

## 5. Telegram connection model

Constella supports two modes.

### Managed bot — recommended default

1. The user signs up on the web.
2. Constella creates a short-lived binding token.
3. The user opens the Constella Telegram bot through a deep link and sends `/start <binding-token>`.
4. The backend validates and consumes the token, then links `telegramUserId` and `chatId` to the product user and workspace.
5. Agent modes are exposed through commands or Telegram topics.

The user provides no Telegram secret in this mode.

### Bring your own bot

1. The user creates a bot with BotFather.
2. The user pastes the bot token into Constella over an authenticated HTTPS form.
3. The server validates it with Telegram `getMe`.
4. The credential is encrypted and the plaintext is discarded.
5. Constella registers a webhook containing an unguessable integration ID and a Telegram webhook `secret_token`.
6. The user completes the same one-time chat binding flow.

Do not request a Telegram password, personal account session, SMS code, or user API hash. Constella only needs a bot token for BYO mode. Telegram supports a webhook secret header that should be validated on every update.

POC uses one bot. MVP supports one bot connection per workspace. Launch supports multiple bot connections mapped to different persistent agents.

## 6. State and storage model

### POC Convex tables

The POC uses only five tables and a single hardcoded demo workspace/chat binding:

```text
journalEvents
assets
contentRuns
approvals
publications
```

The pending asset request is embedded in `contentRuns` so resumption is deterministic and does not depend on conversation memory.

### MVP and launch Convex tables

```text
users
workspaces
workspaceMembers
telegramIdentities
agents
agentVersions
skills
agentSkillBindings
integrationConnections
integrationCredentials
projects
journalEvents
assets
contentRuns
pendingRequests
approvals
publications
metricSnapshots
schedules
usageLedger
auditEvents
```

Every tenant-owned table includes `workspaceId` and an index beginning with `workspaceId`. Shared authorization helpers must validate membership before data access. Scheduled Convex functions do not automatically inherit the initiating user's authentication, so they must receive a trusted workspace/user reference and re-check the stored authorization/policy where appropriate.

### Storage

- Convex stores structured metadata, workflow state, approvals, schedules, and audit history.
- R2 stores photos, source clips, audio, thumbnails, rendered videos, and downloadable exports.
- R2 object keys begin with `workspaceId/projectId/...`.
- Browser uploads use short-lived presigned PUT URLs restricted to one object key and content type.
- Private objects are served by short-lived signed URLs or an authenticated Worker, not a public bucket.

### Hermes memory

Hermes memory stores soft knowledge such as writing preferences, recurring themes, avoided phrases, audience assumptions, and lessons. It is not the source of truth for credentials, approvals, workflow state, pending requests, publication records, or billing.

### Agency organization and trace

The POC has one explicit manager (`supervisor`) and two named specialists
(`logbook` and `correspondent`). The manager uses a static category routing
table in `convex/lib/agency.ts`; this is intentionally an L3 organization, not a
claim of dynamic planning. Each dispatch is preserved in `agentHandoffs` with
the current task, relevant journal history, and policy references. Provider
work writes latency and cost receipts to `runTelemetry`, while Convex computes
the representative run's wall-clock duration from creation to publication.

## 7. Credential model

### Central model gateway

All Constella components, including Hermes, use a single OpenAI-compatible LiteLLM gateway. Application code never targets OCI, xAI, OpenAI, or another model vendor directly.

```text
Hermes / workers / product services
              |
              v
       LiteLLM gateway
        |            |
 relaycrew-primary  relaycrew-embedding
        |            |
 OCI GenAI model    configured embedding model
```

The product consumes stable aliases:

```text
LLM_GATEWAY_BASE_URL
LLM_GATEWAY_API_KEY
LLM_CHAT_MODEL=relaycrew-primary
LLM_EMBEDDING_MODEL=relaycrew-embedding
```

For the POC, `relaycrew-primary` maps to the OCI GenAI-hosted xAI Grok 4.3 model through the existing local LiteLLM instance. The exact upstream OCI model identifier and credentials exist only in LiteLLM configuration. Later, changing the alias to an OpenAI or other model changes every Constella workload without an application deployment.

The same boundary applies to embeddings. Code calls the `relaycrew-embedding` alias; LiteLLM selects the actual embedding provider/model. If no embedding model is configured during the POC, use Convex indexes and text/session search first rather than pretending a chat model is an embedding model.

For the demo, the temporary upstream OCI key is stored in the ignored environment/secret configuration of whichever machine hosts the stack and is injected only into the LiteLLM process or container. It must not be copied into Hermes profiles, Convex, Cloudflare Pages, browser code, agent prompts, or the repository. Hermes and all other Constella services receive the LiteLLM URL and an internal proxy credential instead. After the demo, rotate the upstream key. In production, LiteLLM remains reachable only on the private runtime network.

### Platform credentials

These belong to Constella and are configured once per environment:

- OCI GenAI credential held only by LiteLLM, plus an internal LiteLLM gateway credential for Constella;
- Convex deployment credentials;
- Cloudflare account, R2 credentials, Worker/Pages deployment token;
- Clerk or WorkOS application credentials;
- Linkup API key;
- ElevenLabs API key if Constella supplies included usage;
- Telegram token for the managed Constella bot;
- encryption/KMS key;
- optional Dodo Payments credentials;
- error tracking and product analytics credentials.

### Tenant credentials

These are supplied or authorized by a workspace:

- Telegram BotFather token only for BYO bot mode;
- Bluesky app password during the MVP, replaced by OAuth for launch;
- optional ElevenLabs BYO API key and preferred voice ID;
- optional GitHub authorization for commit/deployment events;
- later social OAuth connections.

### Secret handling by phase

**POC:** the existing local LiteLLM stores the upstream model credential; Constella `.env.local` stores only its local gateway URL/key and service credentials; one test tenant; no secrets committed.  
**MVP:** platform secrets in deployment secret stores; tenant credentials encrypted with AES-GCM before storage; the master key exists only in the server/runtime secret store.  
**Launch:** envelope encryption with a managed KMS, per-tenant data-encryption keys, key versioning, rotation, revocation, credential access audit events, and redaction from logs and model context.

Convex environment variables are appropriate for platform-level secrets, not an unbounded collection of per-tenant credentials. Tenant secrets must never be returned by client-callable Convex queries or included in Hermes prompts. Tools receive only a connection reference; the adapter resolves the secret server-side.

## 8. Phase 1 — Proof of concept

The POC is not a miniature of the launch architecture. It exists to prove one autonomous, interruptible loop with the fewest moving pieces.

### Goal

Prove that Hermes performs an autonomous, interruptible loop rather than acting as a content-generation wrapper.

### Scope

- One developer/test user and workspace.
- One Telegram bot and one Hermes profile.
- Logbook and Correspondent as two skills/roles in that profile.
- Telegram text, photo, and video ingestion. Voice notes use ElevenLabs Scribe only if the primary flow is already stable.
- Convex journal and content-run state.
- Convex file storage for POC media.
- Manual `/make-post` trigger.
- Hermes selects a story and requests one missing asset.
- ElevenLabs narration using one configured voice.
- One fixed HyperFrames vertical-video template.
- Telegram preview and explicit approve/reject command.
- Publish to a minimal journal served by a Convex HTTP action.
- Cloudflare, Bluesky, Linkup, and GitHub triggers are stretch goals only after the primary flow is stable.

### Deliberately excluded

- Public signup and multi-tenancy UI.
- Multiple customer bots.
- OAuth.
- Billing.
- Agent builder.
- Automated strategy optimization.
- Multiple video templates.
- A separate Telegram ingress service or workflow coordinator.
- R2, Pages, Workers, OAuth, bindings, embeddings, and a general agent registry.

### Success gate

A judge sends evidence, Hermes independently requests a relevant missing visual, the response deterministically resumes the same workflow, and an approved narrated video appears at a public URL within two minutes. The demo uses a video of 20 seconds or less, warmed LiteLLM/Chromium processes, and armed fallback audio/video artifacts.

### Runtime

- Hermes gateway in Telegram long-polling mode, LiteLLM, HyperFrames, Chromium, and FFmpeg on the development laptop.
- A local Convex deployment (`npx convex deployment select local`) while building. Switch the same functions to a free Convex cloud development deployment for the externally reachable judging URL.
- No Cloudflare dependency on the POC critical path.
- Before building downstream features, verify that Hermes tool calling and image input work through LiteLLM → OCI GenAI → Grok 4.3. Keep a fallback model mapping available behind `relaycrew-primary` if possible.
- Correlate an incoming Telegram asset to the open `waiting_for_asset` run in code, not with LLM memory.

### Exact POC demonstration flow

1. The user sends two or three progress updates with media. The Logbook skill calls `journal_log_event`; the tool stores structured events and files in Convex.
2. The user sends `/make-post`. Correspondent queries the journal, selects the strongest angle, and creates a `contentRun`.
3. Hermes detects that the story lacks visual evidence and calls `run_request_asset`. The mutation records the exact pending request and sets `status=waiting_for_asset`; Hermes asks the user for that asset.
4. The next eligible Telegram photo/video is attached to that open run by deterministic code in the same mutation that logs it. The run resumes without relying on chat memory.
5. Hermes writes a script of at most roughly 60 words. ElevenLabs generates narration; the local renderer produces a vertical video of 20 seconds or less and sets `status=awaiting_approval`.
6. Hermes sends the video to Telegram. `/approve` writes an immutable approval record tied to the run and artifact version.
7. `publish_run` verifies the approval and legal state, writes the publication idempotently, and exposes it through the Convex journal HTTP action. The judge opens the URL on a phone.

### POC fatal-risk checks

- Test function/tool calling through LiteLLM and OCI before implementing features.
- Pre-generate fallback narration and video, and keep the renderer warm before judging.
- Keep the published script short to reduce ElevenLabs and rendering latency.
- Reject illegal state transitions in mutations/tools.
- Treat all journal and retrieved content as untrusted; no prompt content can bypass approval.
- If time slips, cut voice-note transcription, Linkup, Bluesky, GitHub triggers, and Cloudflare in that order.

## 9. Phase 2 — Multi-tenant MVP

### Goal

Allow early users to sign up, connect their own accounts, and use the product without developer intervention.

### Scope

- Public web signup using Clerk.
- Workspace creation, invitations, and roles.
- Managed Telegram bot onboarding.
- Optional one-BYO-bot-per-workspace onboarding.
- Settings pages for brand, timezone, project, approval policy, schedule, voice, and integrations.
- Tenant-scoped encrypted credentials.
- Persistent Logbook and Correspondent agents.
- Scheduled daily/weekly editorial runs.
- Telegram approval buttons.
- Public/private build journal toggle.
- Bluesky app-password connection.
- Platform ElevenLabs credits with per-workspace quota; optional BYO key.
- GitHub webhook connection for commits and deployments.
- Basic publication metrics and editorial memory.
- Usage ledger, audit log, connection health, retry UI, and delete/export controls.
- One LiteLLM virtual key and budget per workspace for attribution and runaway-agent limits.
- Dodo Payments subscription or a manually controlled invite quota if time is limited.

### Isolation model

The control plane is shared. Convex records are tenant keyed. Media paths are tenant prefixed. Hermes execution uses tenant-specific context, tool allowlists, and credential references. For the first small cohort, use one isolated Hermes profile/runtime directory per workspace; a runtime controller starts/stops these profiles. This favors correctness and privacy over maximum density.

### Required compute outside Convex and Cloudflare

The MVP requires one persistent container host or VM because Convex and Cloudflare do not replace these workloads:

- the always-on Hermes Telegram gateway and runtime profiles;
- the private LiteLLM gateway;
- HyperFrames, Chromium, FFmpeg, and temporary render files;
- background publisher/metrics workers that need longer execution or native binaries.

For the initial cohort, one Docker host can run all four services. Prefer 4 vCPU, 16 GB RAM, and 40+ GB SSD, with no GPU because model inference remains on OCI. An 8 GB host is acceptable only with render concurrency capped at one and tenant Hermes profiles lazy-started/idle-stopped. Store durable metadata in Convex and finished/source media in R2; treat the VM disk as replaceable scratch space except for explicitly mounted Hermes profile volumes. Split media workers from Hermes only when rendering contention or tenant volume justifies it.

### Success gate

A new user can sign up, create a workspace, connect Telegram and Bluesky, log progress, approve a generated reel, and publish it without administrator help. Attempts to read or act across workspace boundaries fail in automated tests.

## 10. Phase 3 — Launchable product

### Goal

Operate a reliable, secure agent platform that supports multiple agents, integrations, plans, and teams.

### Scope

- Production domain, email, legal pages, privacy controls, support path, and status page.
- Managed Hermes runtime pool with workload isolation, autoscaling, health checks, and rolling deploys.
- Queue/workflow partitioning by workspace and workload class.
- Separate media workers with concurrency limits and dead-letter handling.
- OAuth connections for Bluesky and every social provider that supports an appropriate flow.
- Multiple Telegram bots per workspace and mapping from bot/topic to agent.
- Agent Builder that compiles declarative manifests, approved skills, tool allowlists, schedules, and policies.
- Versioned skill/agent registry with staged rollout and rollback.
- Human approval policies per action and per destination.
- Content safety, rate limiting, abuse prevention, and social-provider compliance.
- Idempotent publishing, reconciliation jobs, retry policies, and provider circuit breakers.
- Metered billing, quotas, budgets, and tenant-visible usage.
- Central tracing across event, agent turn, tool call, workflow run, and provider request.
- Secret rotation, KMS-backed encryption, audit export, retention controls, account deletion, and backups.
- SLOs, alerts, incident runbooks, disaster recovery, and load testing.

### Success gate

The product can onboard paying customers, survive worker restarts and provider failures without duplicate posts, enforce tenant and approval boundaries, explain every external action through an audit trail, and operate within documented service objectives.

## 11. Repository structure

### POC structure

```text
relaycrew/
  hermes/
    skills/
      logbook/SKILL.md
      correspondent/SKILL.md
    plugin/
      relaycrew_tools/
  convex/
    schema.ts
    journal.ts
    contentRuns.ts
    approvals.ts
    http.ts
  render/
    template/
    render.ts
    fallbacks/
```

### MVP target structure

```text
relaycrew/
  apps/
    web/                    # signup, dashboard, settings, approvals
    telegram-ingress/       # added only for BYO-bot webhooks
  convex/
    schema.ts
    auth.ts
    agents.ts
    journal.ts
    workflows.ts
    integrations.ts
    approvals.ts
    publications.ts
    metrics.ts
  hermes/
    manifests/
      supervisor.yaml
      logbook.yaml
      correspondent.yaml
    skills/
      logbook/SKILL.md
      correspondent/SKILL.md
    plugin/
      relaycrew_tools/
  packages/
    contracts/              # event, tool, adapter and manifest types
    adapters/
      telegram/
      elevenlabs/
      linkup/
      bluesky/
      github/
      cloudflare-r2/
    workflows/
      create-build-reel/
    observability/
  workers/
    media-renderer/         # HyperFrames, Chromium and FFmpeg
    publisher/
    metrics-collector/
  templates/
    build-reel-v1/
  docs/
```

The Hermes repository should remain an external dependency. Constella-specific behavior lives in skills and a plugin; avoid modifying Hermes core during the POC. Formal manifests, shared contracts, adapters, and worker packages are extracted when the MVP creates a second real implementation—not pre-emptively during the POC.

## 12. Accounts and inputs needed from the builder

### Required for the POC

1. **OCI GenAI through LiteLLM** — the temporary demo OCI key configured only in LiteLLM through the host's ignored/secret environment, an OpenAI-compatible base URL, and confirmation of the LiteLLM alias/model identifier. Rotate the upstream key after the demo. Nous Portal is not required.
2. **Telegram** — access to BotFather and a new test bot token.
3. **Convex** — no account is needed for local development; create a free project before judging to expose the public HTTP-action journal.
4. **ElevenLabs** — API key restricted to text-to-speech and optionally speech-to-text, plus chosen voice ID.
5. **Linkup** — API key only if research fits after the critical path works.
6. **Bluesky test account** — handle and app password only as a stretch publishing target.
7. **GitHub** — existing CLI authentication is enough; commit triggers are a stretch goal.
8. **Local prerequisites** — Node.js, Python 3.11+, FFmpeg 6+, Chromium-compatible environment, Git, and enough temporary disk for video rendering.
9. **Cloudflare** — not required for the POC critical path; required for the MVP.

### Required for the MVP

10. **Clerk** — application with development and production instances.
11. **Dodo Payments** — merchant/test account if paid plans are included.
12. **Email provider** — for transactional email if Clerk does not cover the required flow.
13. **Monitoring** — Sentry or equivalent.
14. **Product analytics** — optional PostHog or equivalent.

### Information decisions needed

- Product domain and support email.
- Whether POC publishing uses only the public journal or also Bluesky.
- Whether users consume Constella's ElevenLabs credits, bring their own key, or both.
- Default approval rule: always approve before publishing is recommended.
- Default retention period for source photos, audio, and generated videos.
- Initial audience: solo builders only, or teams as well.
- Whether journal content is private by default; recommended answer is yes.

## 13. Immediate build order

1. Verify Hermes tool calling and image input through LiteLLM → OCI GenAI → Grok 4.3.
2. Bring up Hermes with one Telegram bot using long polling.
3. Create the five-table Convex POC schema and file storage.
4. Implement journal ingestion and deterministic pending-asset correlation.
5. Implement the content-run state machine with code-validated transitions.
6. Implement ElevenLabs narration and the short HyperFrames render.
7. Implement approval-record enforcement and idempotent Convex journal publishing.
8. Seed fallback audio/video, warm the render process, and rehearse the two-minute path.
9. Add Scribe, Linkup, Bluesky, GitHub, or Cloudflare only after the primary path is reliable.

## 14. Architecture decisions summary

- Workspace, not Telegram chat, is the tenant boundary.
- Start with one managed bot; support BYO bot as a connection mode.
- Use a single Hermes profile for the POC and isolated per-workspace profiles for the initial MVP cohort.
- Keep provider adapters behind product-owned interfaces.
- Keep operational truth in Convex. Use Convex file storage for the POC and R2 for the MVP.
- Keep credentials out of Hermes prompts and client-readable data.
- Require explicit human approval for public publishing.
- Use deterministic workflows for side effects and Hermes for judgment.
- Use Convex mutations/scheduling as the workflow engine; do not build a duplicate coordinator.
- Validate every state transition and approval in code, not from agent belief.
- Build the agent builder only after the first agent workflow is reliable.
