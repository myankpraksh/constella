"""Structured tool schemas visible to Hermes models."""


def _object(properties, required):
    return {
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": False,
    }


JOURNAL_LOG_EVENT = {
    "name": "journal_log_event",
    "description": "Append a factual event to the durable Constella journal. Operational IDs and status belong here, not in soft Hermes memory.",
    "parameters": _object({
        "event_type": {"type": "string", "description": "Stable event category, such as decision, observation, evidence_received, or blocker."},
        "summary": {"type": "string", "description": "Concise factual summary; do not include credentials."},
        "run_id": {"type": "string", "description": "Related Constella run ID, if any."},
        "evidence_ids": {"type": "array", "items": {"type": "string"}, "description": "IDs of evidence that support this event."},
        "metadata": {"type": "object", "description": "Non-secret structured context."},
    }, ["event_type", "summary"]),
}

JOURNAL_QUERY = {
    "name": "journal_query",
    "description": "Read durable Constella journal facts or canonical operational run state. Use run_state to resume work; do not infer status from conversation memory.",
    "parameters": _object({
        "scope": {"type": "string", "enum": ["journal", "run_state"], "description": "Query journal entries or the canonical state of one run."},
        "query": {"type": "string", "description": "Journal search text. Ignored for run_state."},
        "run_id": {"type": "string", "description": "Run filter; required when scope is run_state."},
        "event_types": {"type": "array", "items": {"type": "string"}},
        "limit": {"type": "integer", "minimum": 1, "maximum": 100, "default": 20},
    }, ["scope"]),
}

LINKUP_RESEARCH = {
    "name": "linkup_research",
    "description": "Research current web context with Linkup before choosing a build-in-public angle or making a time-sensitive claim. Returns a sourced answer; provider credentials remain server-side.",
    "parameters": _object({
        "query": {"type": "string", "minLength": 3, "maxLength": 600, "description": "Focused research question grounded in the user's product or journal facts."},
        "run_id": {"type": "string", "description": "Optional active run ID so Linkup latency and cost join the same trace."},
        "depth": {"type": "string", "enum": ["fast", "standard", "deep"], "default": "standard"},
        "max_results": {"type": "integer", "minimum": 1, "maximum": 10, "default": 5},
        "include_domains": {"type": "array", "items": {"type": "string"}, "maxItems": 10, "description": "Optional domains to require, without protocols or paths."},
        "exclude_domains": {"type": "array", "items": {"type": "string"}, "maxItems": 10, "description": "Optional domains to omit, without protocols or paths."},
    }, ["query"]),
}

RUN_START = {
    "name": "run_start",
    "description": "Create a Constella production run, or resume an existing run from canonical tool state by supplying run_id. Never recreate a run merely because chat context was lost.",
    "parameters": _object({
        "run_id": {"type": "string", "description": "Existing run ID to resume. When present, no new run is created."},
        "title": {"type": "string", "description": "Title for a new run."},
        "brief": {"type": "string", "description": "Production brief for a new run."},
        "format": {"type": "string", "enum": ["reel", "short", "story", "audio"]},
        "source_event_ids": {"type": "array", "items": {"type": "string"}},
    }, []),
}

RUN_REQUEST_ASSET = {
    "name": "run_request_asset",
    "description": "Record an explicit, blocking or non-blocking request for missing production evidence or an asset. Use this instead of inventing absent facts or media.",
    "parameters": _object({
        "run_id": {"type": "string"},
        "asset_kind": {"type": "string", "enum": ["image", "video", "audio", "document", "quote", "fact", "permission", "other"]},
        "description": {"type": "string", "description": "Exactly what is missing."},
        "why_needed": {"type": "string", "description": "How the missing evidence affects the run."},
        "acceptance_criteria": {"type": "array", "items": {"type": "string"}},
        "blocking": {"type": "boolean", "default": True},
    }, ["run_id", "asset_kind", "description", "why_needed", "acceptance_criteria"]),
}

ASSET_INGEST = {
    "name": "asset_ingest",
    "description": "Attach an inbound Telegram photo or video to the exact waiting Constella run. Use only the local cache path Hermes supplied with the user's attachment and the request_token returned by run_request_asset.",
    "parameters": _object({
        "run_id": {"type": "string", "description": "The existing waiting run; never create a replacement run."},
        "request_token": {"type": "string", "description": "Opaque correlation token returned by run_request_asset."},
        "file_path": {"type": "string", "description": "Absolute Hermes cache path shown with the inbound Telegram attachment."},
    }, ["run_id", "request_token", "file_path"]),
}

TTS_NARRATE = {
    "name": "tts_narrate",
    "description": "Request narration through Constella's server-selected TTS provider. Provider credentials and workspace identity are never model inputs.",
    "parameters": _object({
        "run_id": {"type": "string"},
        "script": {"type": "string"},
        "voice": {"type": "string", "description": "Non-secret configured voice alias."},
        "language": {"type": "string", "default": "en"},
        "pace": {"type": "string", "enum": ["slow", "natural", "fast"], "default": "natural"},
    }, ["run_id", "script"]),
}

RENDER_REEL = {
    "name": "render_reel",
    "description": "Queue a Constella reel render from durable asset and narration IDs. Rendering does not imply approval or publication.",
    "parameters": _object({
        "run_id": {"type": "string"},
        "asset_ids": {"type": "array", "items": {"type": "string"}, "minItems": 1},
        "narration_id": {"type": "string"},
        "aspect_ratio": {"type": "string", "enum": ["9:16", "1:1", "16:9"], "default": "9:16"},
        "captions": {"type": "boolean", "default": True},
        "render_notes": {"type": "string"},
    }, ["run_id", "asset_ids"]),
}

APPROVE_RUN = {
    "name": "approve_run",
    "description": "Ask the human operator to approve a completed Constella run. Hermes enforces a human approval prompt before this tool executes; success creates an internal publish capability.",
    "parameters": _object({
        "run_id": {"type": "string"},
        "artifact_version": {"type": "integer", "minimum": 1, "description": "Exact rendered artifact version currently awaiting approval."},
        "approval_notes": {"type": "string", "description": "What was reviewed and any constraints."},
        "evidence_ids": {"type": "array", "items": {"type": "string"}, "minItems": 1},
    }, ["run_id", "artifact_version", "approval_notes", "evidence_ids"]),
}

PUBLISH_RUN = {
    "name": "publish_run",
    "description": "Publish an approved Constella run. Code blocks this unless approve_run succeeded for the same run in this plugin process; approval credentials are not accepted from the model.",
    "parameters": _object({
        "run_id": {"type": "string"},
        "channel": {"type": "string", "description": "Configured Constella publishing channel alias."},
        "caption": {"type": "string"},
        "scheduled_for": {"type": "string", "description": "Optional ISO-8601 schedule time."},
    }, ["run_id", "channel"]),
}
