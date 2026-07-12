"""RelayCrew Hermes plugin registration."""

from pathlib import Path

from . import schemas, tools


def _approval_gate(tool_name, args, **kwargs):
    """Require an actual Hermes operator approval before backend approval."""
    if tool_name == "approve_run":
        run_id = str((args or {}).get("run_id", "unknown"))
        artifact_version = str((args or {}).get("artifact_version", "unknown"))
        return {
            "action": "approve",
            "message": (
                f"Approve Constella run {run_id}, artifact v{artifact_version}, for publishing. This records a "
                "durable operational approval and enables one publish attempt."
            ),
            "rule_key": f"relaycrew:approve_run:{run_id}:v{artifact_version}",
        }
    return None


def register(ctx):
    for name, schema, handler in (
        ("journal_log_event", schemas.JOURNAL_LOG_EVENT, tools.journal_log_event),
        ("journal_query", schemas.JOURNAL_QUERY, tools.journal_query),
        ("linkup_research", schemas.LINKUP_RESEARCH, tools.linkup_research),
        ("run_start", schemas.RUN_START, tools.run_start),
        ("run_request_asset", schemas.RUN_REQUEST_ASSET, tools.run_request_asset),
        ("asset_ingest", schemas.ASSET_INGEST, tools.asset_ingest),
        ("tts_narrate", schemas.TTS_NARRATE, tools.tts_narrate),
        ("render_reel", schemas.RENDER_REEL, tools.render_reel),
        ("approve_run", schemas.APPROVE_RUN, tools.approve_run),
        ("publish_run", schemas.PUBLISH_RUN, tools.publish_run),
    ):
        ctx.register_tool(
            name=name,
            toolset="relaycrew",
            schema=schema,
            handler=handler,
            requires_env=["RELAYCREW_API_BASE_URL", "RELAYCREW_WORKSPACE_ID"],
            description=schema["description"],
            emoji="📡",
        )

    ctx.register_hook("pre_tool_call", _approval_gate)

    skills_dir = Path(__file__).parent / "skills"
    for child in sorted(skills_dir.iterdir()):
        skill_md = child / "SKILL.md"
        if child.is_dir() and skill_md.is_file():
            ctx.register_skill(child.name, skill_md)
