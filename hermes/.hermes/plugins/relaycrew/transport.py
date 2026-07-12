"""Small, dependency-free, local HTTP transport for RelayCrew."""

import json
import os
import socket
from urllib import error, parse, request


class RelayCrewTransportError(RuntimeError):
    pass


_SENSITIVE_KEYS = {
    "api_key", "apikey", "authorization", "cookie", "password",
    "provider_secret", "secret", "token", "access_token", "refresh_token",
    "approval_receipt", "receipt",
}


def redact(value):
    """Remove secret-shaped fields before any value is returned to the model."""
    if isinstance(value, dict):
        return {
            key: redact(item)
            for key, item in value.items()
            if key.lower() not in _SENSITIVE_KEYS and "secret" not in key.lower()
        }
    if isinstance(value, list):
        return [redact(item) for item in value]
    return value


class RelayCrewTransport:
    def __init__(self):
        raw_base = os.environ.get("RELAYCREW_API_BASE_URL", "").strip()
        workspace_id = os.environ.get("RELAYCREW_WORKSPACE_ID", "").strip()
        if not raw_base:
            raise RelayCrewTransportError("RELAYCREW_API_BASE_URL is not configured")
        if not workspace_id:
            raise RelayCrewTransportError("RELAYCREW_WORKSPACE_ID is not configured")

        parsed = parse.urlsplit(raw_base)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname:
            raise RelayCrewTransportError("RELAYCREW_API_BASE_URL must be an HTTP(S) origin")
        if parsed.path not in {"", "/"} or parsed.query or parsed.fragment:
            raise RelayCrewTransportError("RELAYCREW_API_BASE_URL must not contain a path, query, or fragment")
        if not _is_loopback(parsed.hostname) and os.environ.get("RELAYCREW_ALLOW_REMOTE") != "1":
            raise RelayCrewTransportError("Constella transport must use loopback unless RELAYCREW_ALLOW_REMOTE=1")

        prefix = os.environ.get("RELAYCREW_API_PREFIX", "/api/hermes").strip()
        if not prefix.startswith("/") or ".." in prefix:
            raise RelayCrewTransportError("RELAYCREW_API_PREFIX must be an absolute URL path")
        self.base_url = raw_base.rstrip("/") + prefix.rstrip("/")
        self.workspace_id = workspace_id
        try:
            self.timeout = float(os.environ.get("RELAYCREW_HTTP_TIMEOUT_SECONDS", "30"))
        except ValueError as exc:
            raise RelayCrewTransportError("RELAYCREW_HTTP_TIMEOUT_SECONDS must be numeric") from exc

    def request(self, method, path, payload=None):
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "X-RelayCrew-Workspace": self.workspace_id,
        }
        api_token = os.environ.get("RELAYCREW_API_TOKEN", "").strip()
        if api_token:
            headers["Authorization"] = f"Bearer {api_token}"
        req = request.Request(self.base_url + path, data=body, headers=headers, method=method)
        try:
            with request.urlopen(req, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8")
                return json.loads(raw) if raw else {"ok": True, "status": response.status}
        except error.HTTPError as exc:
            try:
                detail = redact(json.loads(exc.read().decode("utf-8")))
            except Exception:
                detail = {"message": "Constella returned an HTTP error"}
            raise RelayCrewTransportError(f"Constella HTTP {exc.code}: {json.dumps(detail)}") from None
        except (error.URLError, TimeoutError, socket.timeout) as exc:
            raise RelayCrewTransportError(f"Constella is unavailable: {type(exc).__name__}") from None
        except (ValueError, json.JSONDecodeError):
            raise RelayCrewTransportError("Constella returned invalid JSON") from None


def _is_loopback(hostname):
    if hostname.lower() == "localhost":
        return True
    try:
        return parse.ip_address(hostname).is_loopback
    except AttributeError:
        import ipaddress
        try:
            return ipaddress.ip_address(hostname).is_loopback
        except ValueError:
            return False
    except ValueError:
        return False
