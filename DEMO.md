# Constella POC demo

This is the shortest reliable local demo path. It keeps the HTTP bridge in the background, writes its PID and logs under ignored `.relaycrew/`, and uses the local durable service when no Convex URL is configured.

## 1. Preflight

Keep credentials only in ignored `.env.local`. Before the demo, confirm these variable names are configured without printing their values:

- `RELAYCREW_API_BASE_URL=http://127.0.0.1:8787`
- `RELAYCREW_WORKSPACE_ID=relaycrew-demo`
- `CONSTELLA_BRIDGE_SECRET` (Convex mode only; the exact same value must be set in Convex env)
- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_ID`
- `LINKUP_API_KEY`
- `BLUESKY_HANDLE`
- `BLUESKY_APP_PASSWORD`

The Constella Hermes plugin (internally named `relaycrew`) must be installed and the paired Telegram gateway must be running. The bridge itself loads `.env.local`; never paste a key into a Telegram prompt or a command line.

From the repository root in PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 verify
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 start
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 check
```

If `npm` is on `PATH`, the shorter equivalents are `npm run poc:verify`, `npm run poc:start`, and `npm run poc:check`.

## 2. Telegram happy path

Send these messages to the paired Hermes bot one at a time.

1. Journal a real build event:

   > Journal this build update: Today I connected Hermes to Telegram and shipped Constella's evidence-gated reel workflow. Record it as a build milestone and do not invent any evidence.

2. Start the autonomous production run and ground current context:

   > Use Constella Correspondent to turn my latest journal milestone into a 15-second build-in-public reel. Use Linkup for one current market claim and retain its source URLs. Use only verified facts. If visual evidence is missing, ask me for exactly one photo or video and wait for it. Do not publish anything yet.

3. When Hermes asks, attach one relevant photo or short video in the same Telegram chat. Then send:

   > Continue the same Constella run from durable state. Use my upload as the requested evidence, create the narration with ElevenLabs, render the vertical reel, and show me the preview and evidence coverage. Do not create a replacement run.

4. After seeing the preview, trigger the human gate and real social publication:

   > I want to publish this exact rendered version to Bluesky and record the result in the Constella journal. Ask for my explicit approval before publishing, then use the Bluesky channel only after I approve.

Accept Hermes's approval prompt only after checking the preview. The final response should include both the durable Constella publication and the Bluesky post URL.

If chat context is interrupted, send:

> Resume the current Constella run from canonical tool state. Do not create a new run, and tell me the next incomplete step.

## 3. What to show judges

- Hermes records and later queries durable journal state; it is not merely drafting text.
- Hermes detects missing evidence, creates a blocking asset request, waits, and deterministically resumes the same run after the upload.
- Linkup supplies cited, current context through a typed Hermes tool; it is not a disconnected search demo.
- ElevenLabs creates the narration and HyperFrames/FFmpeg creates the reel artifact.
- Rendering does not equal publishing: the immutable human approval gate is required before the idempotent publish step.
- The approved video lands on a real Bluesky surface while Convex preserves the run, handoffs, telemetry, approval, and public proof.

## 4. Two-minute stage setup

Before walking on stage, complete steps 1 and 2 and leave the fresh run in
`waiting_for_asset`. Keep these tabs open: the authenticated Cloudflare control
plane, the canonical Convex proof reel, and the existing live Bluesky proof.

On stage:

1. Show the waiting run and Supervisor → Correspondent handoff in the control plane.
2. Send the requested image in Telegram and say the continuation prompt from step 3.
3. While Hermes generates, point to the carried journal context and Linkup cost/latency receipt.
4. Play the returned ElevenLabs + HyperFrames preview, approve that exact version, and publish to Bluesky.
5. Open the returned Bluesky URL. If a provider is slow, use the already-live canonical proof and post, then show the tests and durable trace rather than waiting silently.

## Recovery

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 logs
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 stop
```

If port `8787` is already healthy, `start` exits successfully without starting a duplicate bridge. Rotate every demo credential afterward.
