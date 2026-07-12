# Constella local integration bridge

The bridge exposes the structured routes used by the Constella Hermes plugin (internally named `relaycrew`) on
loopback only. It uses Convex when `CONVEX_URL` (or `NEXT_PUBLIC_CONVEX_URL`) is
configured. Otherwise it starts in clearly labelled `local-poc` mode and keeps
the same five collections in `server/.data/state.json`.

The default address is `http://127.0.0.1:8787`; override only the port with
`RELAYCREW_BRIDGE_PORT`. Point Hermes at it with:

```text
RELAYCREW_API_BASE_URL=http://127.0.0.1:8787
RELAYCREW_WORKSPACE_ID=relaycrew-demo
CONSTELLA_BRIDGE_SECRET=<at-least-32-random-characters>
```

When Convex mode is enabled, set the exact same `CONSTELLA_BRIDGE_SECRET` in
the Convex deployment environment. It is a server-only capability: do not put
it in Hermes tool schemas, Telegram messages, browser code, or URLs. The
bridge refuses to start in Convex mode if this capability is absent or weak.

From the repository root (after making Node available on `PATH`):

```powershell
npm --prefix server test
npm --prefix server start
Invoke-RestMethod http://127.0.0.1:8787/health
```

The POC-only `POST /api/hermes/assets` endpoint accepts one of `data_base64`,
`file_path` (restricted to this workspace), or an HTTP(S) `url`. A request token
from `/runs/:id/asset-requests` deterministically resumes the waiting run.
