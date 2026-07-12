"""RelayCrew structured tool handlers."""

import base64
import hashlib
import json
import mimetypes
from pathlib import Path
from threading import Lock
from urllib import request as urlrequest
from urllib.parse import quote, urlsplit

from .transport import RelayCrewTransport, RelayCrewTransportError, redact


_approval_capabilities = {}
_approval_lock = Lock()


def _result(call):
    try:
        return json.dumps({"ok": True, "data": redact(call())})
    except (RelayCrewTransportError, ValueError) as exc:
        return json.dumps({"ok": False, "error": str(exc)})
    except Exception:
        return json.dumps({"ok": False, "error": "Unexpected Constella plugin error"})


def _clean(args, *names):
    return {name: args[name] for name in names if name in args and args[name] is not None}


def _run_path(run_id, suffix=""):
    if not isinstance(run_id, str) or not run_id.strip():
        raise ValueError("run_id is required")
    return f"/runs/{quote(run_id.strip(), safe='')}{suffix}"


def journal_log_event(args, **kwargs):
    return _result(lambda: RelayCrewTransport().request(
        "POST", "/journal/events",
        _clean(args, "event_type", "summary", "run_id", "evidence_ids", "metadata"),
    ))


def journal_query(args, **kwargs):
    def call():
        transport = RelayCrewTransport()
        if args.get("scope") == "run_state":
            return transport.request("GET", _run_path(args.get("run_id")))
        if args.get("scope") != "journal":
            raise ValueError("scope must be journal or run_state")
        return transport.request("POST", "/journal/query", _clean(
            args, "query", "run_id", "event_types", "limit"
        ))
    return _result(call)


def linkup_research(args, **kwargs):
    return _result(lambda: RelayCrewTransport().request(
        "POST", "/research/search",
        _clean(args, "query", "run_id", "depth", "max_results", "include_domains", "exclude_domains"),
    ))


def run_start(args, **kwargs):
    def call():
        if args.get("run_id"):
            return RelayCrewTransport().request("GET", _run_path(args["run_id"]))
        if not args.get("title") or not args.get("brief") or not args.get("format"):
            raise ValueError("title, brief, and format are required for a new run")
        return RelayCrewTransport().request("POST", "/runs", _clean(
            args, "title", "brief", "format", "source_event_ids"
        ))
    return _result(call)


def run_request_asset(args, **kwargs):
    return _result(lambda: RelayCrewTransport().request(
        "POST", _run_path(args.get("run_id"), "/asset-requests"),
        _clean(args, "asset_kind", "description", "why_needed", "acceptance_criteria", "blocking"),
    ))


def _read_cached_attachment(raw_path):
    if not isinstance(raw_path, str) or not raw_path.strip():
        raise ValueError("file_path is required")
    candidate = Path(raw_path.strip()).expanduser().resolve(strict=True)
    if not candidate.is_file():
        raise ValueError("file_path must identify a cached attachment")

    # Telegram media is cached by Hermes under one of these active-profile
    # directories. Reject every other path so a model cannot turn this tool
    # into a general local-file reader.
    try:
        from hermes_constants import get_hermes_dir
        roots = [
            get_hermes_dir("cache/images", "image_cache").resolve(),
            get_hermes_dir("cache/videos", "video_cache").resolve(),
        ]
    except Exception:
        raise ValueError("Hermes media cache could not be resolved") from None
    if not any(candidate.is_relative_to(root) for root in roots):
        raise ValueError("file_path must be an inbound Hermes image or video cache file")

    size = candidate.stat().st_size
    if size <= 0 or size > 32 * 1024 * 1024:
        raise ValueError("attachment must be between 1 byte and 32 MiB")
    content_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
    if not (content_type.startswith("image/") or content_type.startswith("video/")):
        raise ValueError("only image or video evidence is accepted")
    data = candidate.read_bytes()
    return candidate, data, content_type


def asset_ingest(args, **kwargs):
    def call():
        run_id = args.get("run_id")
        if not isinstance(run_id, str) or not run_id.strip():
            raise ValueError("run_id is required")
        token = args.get("request_token")
        if not isinstance(token, str) or not token.strip():
            raise ValueError("request_token is required")
        path, data, content_type = _read_cached_attachment(args.get("file_path"))
        response = RelayCrewTransport().request("POST", "/assets", {
            "source": "telegram",
            "source_asset_id": f"telegram-{hashlib.sha256(data).hexdigest()[:24]}",
            "kind": "video" if content_type.startswith("video/") else "image",
            "purpose": "evidence",
            "file_name": path.name,
            "content_type": content_type,
            "correlation_token": token.strip(),
            "data_base64": base64.b64encode(data).decode("ascii"),
        })
        attached_run = response.get("run_id") or response.get("content_run_id")
        if str(attached_run or "") != run_id.strip():
            raise RelayCrewTransportError("Attachment did not match the requested Constella run")
        return response
    return _result(call)


def tts_narrate(args, **kwargs):
    return _result(lambda: RelayCrewTransport().request(
        "POST", _run_path(args.get("run_id"), "/narrations"),
        _clean(args, "script", "voice", "language", "pace"),
    ))


def _cache_video_preview(media_url, run_id):
    parsed = urlsplit(str(media_url or ""))
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("render preview must come from the configured loopback bridge")
    req = urlrequest.Request(media_url, headers={"Accept": "video/mp4"})
    with urlrequest.urlopen(req, timeout=30) as response:
        declared = response.headers.get("content-length")
        if declared and int(declared) > 50 * 1024 * 1024:
            raise ValueError("render preview exceeds 50 MiB")
        data = response.read(50 * 1024 * 1024 + 1)
    if not data or len(data) > 50 * 1024 * 1024:
        raise ValueError("render preview is empty or exceeds 50 MiB")
    from hermes_constants import get_hermes_dir
    cache_dir = get_hermes_dir("cache/videos", "video_cache").resolve()
    cache_dir.mkdir(parents=True, exist_ok=True)
    stable = hashlib.sha256(f"{run_id}:{media_url}".encode("utf-8")).hexdigest()[:16]
    preview_path = cache_dir / f"constella-preview-{stable}.mp4"
    preview_path.write_bytes(data)
    return str(preview_path)


def render_reel(args, **kwargs):
    def call():
        run_id = args.get("run_id")
        response = RelayCrewTransport().request(
            "POST", _run_path(run_id, "/renders"),
            _clean(args, "asset_ids", "narration_id", "aspect_ratio", "captions", "render_notes"),
        )
        preview_path = _cache_video_preview(response.get("media_url"), run_id)
        response["telegram_preview_path"] = preview_path
        response["telegram_media_directive"] = f"MEDIA:{preview_path}"
        response["delivery_instruction"] = "Include telegram_media_directive verbatim in the preview response so Telegram receives the MP4 attachment."
        return response
    return _result(call)


def approve_run(args, **kwargs):
    def call():
        run_id = args.get("run_id")
        response = RelayCrewTransport().request(
            "POST", _run_path(run_id, "/approvals"),
            _clean(args, "artifact_version", "approval_notes", "evidence_ids"),
        )
        receipt = response.get("approval_receipt") or response.get("receipt")
        status = str(response.get("status") or response.get("approval_status") or "").lower()
        if status not in {"approved", "ok", "success"} or not isinstance(receipt, str) or not receipt:
            raise RelayCrewTransportError("Constella did not return an approved status and opaque approval receipt")
        with _approval_lock:
            _approval_capabilities[run_id] = receipt
        safe_response = redact(response)
        safe_response.pop("approval_receipt", None)
        safe_response.pop("receipt", None)
        safe_response["publish_enabled_in_process"] = True
        return safe_response
    return _result(call)


def publish_run(args, **kwargs):
    def call():
        run_id = args.get("run_id")
        with _approval_lock:
            receipt = _approval_capabilities.pop(run_id, None)
        if receipt is None:
            raise ValueError(
                "Publishing blocked: approve_run must succeed for this run in the current plugin process"
            )
        try:
            payload = _clean(args, "channel", "caption", "scheduled_for")
            payload["approval_receipt"] = receipt
            return RelayCrewTransport().request("POST", _run_path(run_id, "/publish"), payload)
        except Exception:
            # A failed transport call must not silently consume a valid approval.
            with _approval_lock:
                _approval_capabilities[run_id] = receipt
            raise
    return _result(call)
