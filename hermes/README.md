# Constella Hermes integration

This directory contains a Hermes 0.18.2 plugin at `.hermes/plugins/relaycrew`. It uses only Python's standard library.

## Configure and enable

For a local development checkout, set environment variables in the operator environment (not in chat):

```powershell
$env:RELAYCREW_API_BASE_URL = "http://127.0.0.1:8787"
$env:RELAYCREW_WORKSPACE_ID = "<server-issued-workspace-id>"
$env:RELAYCREW_API_TOKEN = "<optional-transport-token>"
$env:HERMES_ENABLE_PROJECT_PLUGINS = "1"
```

Optional settings are `RELAYCREW_API_PREFIX` (default `/api/hermes`), `RELAYCREW_HTTP_TIMEOUT_SECONDS` (default `30`), and `RELAYCREW_ALLOW_REMOTE=1` to deliberately permit a non-loopback origin.

For the live POC, copy the plugin directory to Hermes' user plugin directory and enable it once. This makes it available to the background gateway regardless of working directory:

```powershell
$source = Resolve-Path "hermes/.hermes/plugins/relaycrew"
$target = Join-Path $env:LOCALAPPDATA "hermes/plugins/relaycrew"
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item -Path (Join-Path $source "*") -Destination $target -Recurse -Force
hermes plugins enable relaycrew --no-allow-tool-override
```

Persist the required non-secret values in Hermes' `.env`, then restart the gateway:

```powershell
python -c "from hermes_cli.config import save_env_value; save_env_value('RELAYCREW_API_BASE_URL', 'http://127.0.0.1:8787'); save_env_value('RELAYCREW_WORKSPACE_ID', 'relaycrew-demo')"
hermes gateway restart
```

The bundled skills are explicitly loadable as `relaycrew:logbook` and `relaycrew:correspondent` (for example with `skill_view`). They remain read-only and namespaced under the plugin.

## Constella HTTP contract

All routes are below `${RELAYCREW_API_BASE_URL}${RELAYCREW_API_PREFIX}`. Every request receives `X-RelayCrew-Workspace` from operator configuration and, when configured, `Authorization: Bearer ...`. Model arguments never set either header.

| Method | Route | Tool |
|---|---|---|
| POST | `/journal/events` | `journal_log_event` |
| POST | `/journal/query` | `journal_query` |
| POST | `/runs` | new `run_start` |
| GET | `/runs/{run_id}` | resume `run_start` / run-state `journal_query` |
| POST | `/runs/{run_id}/asset-requests` | `run_request_asset` |
| POST | `/assets` | `asset_ingest` |
| POST | `/runs/{run_id}/narrations` | `tts_narrate` |
| POST | `/runs/{run_id}/renders` | `render_reel` |
| POST | `/runs/{run_id}/approvals` | `approve_run` |
| POST | `/runs/{run_id}/publish` | `publish_run` |

Approval responses must include an approved status (`approved`, `ok`, or `success`) and `approval_receipt` (or `receipt`). The plugin keeps that receipt out of model output and uses it for one run's publish calls. The backend must also validate the receipt and bind it to the workspace, run, reviewed render, and expiry.

## Smoke tests

No packages are needed:

```powershell
python -m unittest discover -s tests -v
```
