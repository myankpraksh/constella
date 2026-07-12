# Constella POC demo

This is the shortest reliable local demo path. It keeps the HTTP bridge in the background, writes its PID and logs under ignored `.relaycrew/`, and uses the local durable service when no Convex URL is configured.

## 1. Preflight

Keep credentials only in ignored `.env.local`. Before the demo, confirm these variable names are configured without printing their values:

- `RELAYCREW_API_BASE_URL=http://127.0.0.1:8787`
- `RELAYCREW_WORKSPACE_ID=relaycrew-demo`
- `CONSTELLA_BRIDGE_SECRET` (Convex mode only; the exact same value must be set in Convex env)
- `ELEVENLABS_API_KEY`
- `ELEVENLABS_VOICE_ID`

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

2. Start the autonomous production run:

   > Use Constella Correspondent to turn my latest journal milestone into a 15-second build-in-public reel. Use only verified facts. If visual evidence is missing, ask me for exactly one photo or video and wait for it. Do not publish anything yet.

3. When Hermes asks, attach one relevant photo or short video in the same Telegram chat. Then send:

   > Continue the same Constella run from durable state. Use my upload as the requested evidence, create the narration with ElevenLabs, render the vertical reel, and show me the preview and evidence coverage. Do not create a replacement run.

4. After seeing the preview, trigger the human gate:

   > Approve this exact rendered version and publish it to the Constella demo journal. Ask for my explicit approval before publishing.

Accept Hermes's approval prompt only after checking the preview. The final response should include the journal publication result or URL.

If chat context is interrupted, send:

> Resume the current Constella run from canonical tool state. Do not create a new run, and tell me the next incomplete step.

## 3. What to show judges

- Hermes records and later queries durable journal state; it is not merely drafting text.
- Hermes detects missing evidence, creates a blocking asset request, waits, and deterministically resumes the same run after the upload.
- ElevenLabs creates the narration and HyperFrames/FFmpeg creates the reel artifact.
- Rendering does not equal publishing: the immutable human approval gate is required before the idempotent publish step.

## Recovery

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 logs
powershell -NoProfile -ExecutionPolicy Bypass -File .\demo.ps1 stop
```

If port `8787` is already healthy, `start` exits successfully without starting a duplicate bridge. Rotate every demo credential afterward.
