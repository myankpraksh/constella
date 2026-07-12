# Constella media builder

This directory contains a deterministic wrapper for a vertical Constella build reel. It converts structured JSON into a plain HTML HyperFrames composition fixed at 1080x1920, 30 fps, and 5-20 seconds. It pins `hyperframes` to exactly `0.7.54`; no network content, current time, randomness, secrets, or external APIs are used by the composition or wrapper.

The visible lockup, orbital geometry, tagline, and colors follow the source-of-truth board and code-native SVGs in [`docs/assets`](../docs/assets/README.md). Internal `relaycrew` composition and package identifiers are intentionally retained for compatibility.

The wrapper itself uses only Node.js built-ins. Consequently validation, dry-run, and tests still work when HyperFrames, Chromium, or FFmpeg are unavailable. Do not run `npm install` as part of this handoff; dependencies must already be provisioned by the host/runtime.

## Input

See [`examples/story.example.json`](examples/story.example.json) and [`input.schema.json`](input.schema.json). Asset and audio paths are resolved relative to the input JSON. The output path is also relative to the input JSON. Inputs contain:

- `story.title`, `story.hook`, short `story.narration`, and 1-12 captions;
- 1-3 image/video `assets` (a path string or `{ path, type, fit }`);
- optional `audioPath` for narration;
- an `.mp4` `outputPath`; and
- optional `durationSeconds`, constrained to 5-20 seconds.

Captions may be strings, which are assigned deterministic equal timings, or `{ "text", "start", "end" }` objects. The narration text is metadata for the supplied narration audio; the wrapper never calls a text-to-speech service.

## Exact commands

Run these from this `render` directory in PowerShell:

```powershell
node .\src\cli.js validate .\examples\story.example.json
node .\src\cli.js doctor --timeout 15000
node .\src\cli.js warmup --timeout 30000
node .\src\cli.js dry-run .\examples\story.example.json
node .\src\cli.js render .\examples\story.example.json --timeout 180000
node --test .\test\*.test.js
```

To require a real HyperFrames render rather than accepting a degraded fallback result:

```powershell
node .\src\cli.js render .\examples\story.example.json --timeout 180000 --strict
```

Every command writes exactly one JSON object to stdout. `validate` exits `2` for invalid/missing inputs. `doctor`/`warmup` exit `3` when the pinned renderer stack is not ready. `render --strict` exits nonzero if it has to degrade; without `--strict`, a fallback artifact is considered a handled operational result and the JSON still has `ok: false` and `degraded: true`.

## Renderer and fallback behavior

The wrapper only invokes the entry point declared by the local `node_modules/hyperframes` package and verifies that it reports version `0.7.54`. It launches that script directly with Node, including on Windows, avoiding both command-shell parsing and an implicit `npx` download/update. Update checks are disabled for spawned commands.

FFmpeg resolution is deterministic:

1. `FFMPEG_PATH`, when set;
2. the locally available `ffmpeg-static` module;
3. no encoder.

For example:

```powershell
$env:FFMPEG_PATH = 'C:\tools\ffmpeg\bin\ffmpeg.exe'
node .\src\cli.js doctor
```

`dry-run` always creates these reproducible artifacts under `.relaycrew-work/<content-hash>/`:

- `composition.html` — full local-media HyperFrames composition;
- `fallback.html` — safe no-media composition;
- `render-plan.json` — dimensions, duration, frame count, file checks, and paths.

If media or HyperFrames is unavailable, `render` preserves those artifacts and tries to create `fallback.mp4` with the resolved FFmpeg. That conservative video is a neutral safety canvas (and carries narration audio when available); the companion HTML contains the full branded fallback design. If FFmpeg is also unavailable, the result points to `fallback.html` and `render-plan.json` as the artifact-only fallback. It never writes a fake MP4 at the requested final output path.

## Assumptions

- Node.js 18+ runs this wrapper; HyperFrames 0.7.54 may impose a newer Node/Chromium requirement, which `warmup` exposes.
- Media files are local and browser-readable. SVG, PNG, JPEG, WebP, MP4, MOV, M4V, and WebM are inferred; other video formats should set `type` explicitly.
- The first real rendered frame can vary across browser/codec builds even though composition timing and layout are deterministic. Pinning HyperFrames and the rendering environment is required for byte-for-byte reproducibility.
- No dependency installation, browser download, telemetry, or network access is performed by this project.
