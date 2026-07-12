import importlib.util
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / ".hermes" / "plugins" / "relaycrew"


def load_plugin():
    name = "relaycrew_test_plugin"
    for key in list(sys.modules):
        if key == name or key.startswith(name + "."):
            del sys.modules[key]
    spec = importlib.util.spec_from_file_location(
        name, PACKAGE / "__init__.py", submodule_search_locations=[str(PACKAGE)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class FakeContext:
    def __init__(self):
        self.tools = []
        self.hooks = []
        self.skills = []

    def register_tool(self, **kwargs):
        self.tools.append(kwargs)

    def register_hook(self, name, handler):
        self.hooks.append((name, handler))

    def register_skill(self, name, path):
        self.skills.append((name, path))


class PluginSmokeTests(unittest.TestCase):
    def setUp(self):
        self.plugin = load_plugin()
        self.env = patch.dict(os.environ, {
            "RELAYCREW_API_BASE_URL": "http://127.0.0.1:3210",
            "RELAYCREW_WORKSPACE_ID": "workspace-from-config",
            "RELAYCREW_API_TOKEN": "transport-secret",
        }, clear=True)
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def test_registers_ten_tools_two_skills_and_gate(self):
        ctx = FakeContext()
        self.plugin.register(ctx)
        self.assertEqual(10, len(ctx.tools))
        self.assertIn("asset_ingest", {tool["name"] for tool in ctx.tools})
        self.assertIn("linkup_research", {tool["name"] for tool in ctx.tools})
        self.assertEqual({"logbook", "correspondent"}, {name for name, _ in ctx.skills})
        gate = ctx.hooks[0][1]
        gated = gate("approve_run", {"run_id": "run-1", "artifact_version": 2})
        self.assertEqual("approve", gated["action"])
        self.assertEqual("relaycrew:approve_run:run-1:v2", gated["rule_key"])
        self.assertNotEqual(gated["rule_key"], gate("approve_run", {"run_id": "run-1", "artifact_version": 3})["rule_key"])
        self.assertIsNone(gate("render_reel", {"run_id": "run-1"}))

    def test_schemas_never_accept_workspace_or_provider_secrets(self):
        for value in vars(self.plugin.schemas).values():
            if isinstance(value, dict) and "parameters" in value:
                names = set(value["parameters"]["properties"])
                self.assertFalse(names & {"workspace_id", "api_key", "token", "provider_secret", "approval_receipt"})
                self.assertFalse(value["parameters"].get("additionalProperties", True))

    @patch("urllib.request.urlopen")
    def test_transport_injects_identity_and_secret_header(self, urlopen):
        response = urlopen.return_value.__enter__.return_value
        response.read.return_value = b'{"status":"ok"}'
        response.status = 200
        out = json.loads(self.plugin.tools.journal_log_event({
            "event_type": "decision", "summary": "Use verified footage"
        }))
        self.assertTrue(out["ok"])
        request = urlopen.call_args.args[0]
        headers = {key.lower(): value for key, value in request.header_items()}
        self.assertEqual("workspace-from-config", headers["x-relaycrew-workspace"])
        self.assertEqual("Bearer transport-secret", headers["authorization"])

    @patch("urllib.request.urlopen")
    def test_publish_is_blocked_until_approve_tool_succeeds(self, urlopen):
        blocked = json.loads(self.plugin.tools.publish_run({"run_id": "run-9", "channel": "social"}))
        self.assertFalse(blocked["ok"])
        self.assertEqual(0, urlopen.call_count)

        approval_response = urlopen.return_value.__enter__.return_value
        approval_response.read.return_value = b'{"status":"approved","approval_receipt":"opaque-secret"}'
        approval_response.status = 200
        approved = json.loads(self.plugin.tools.approve_run({
            "run_id": "run-9", "artifact_version": 1, "approval_notes": "Reviewed final", "evidence_ids": ["ev-1"]
        }))
        self.assertTrue(approved["ok"])
        self.assertNotIn("approval_receipt", json.dumps(approved))

        publish_response = urlopen.return_value.__enter__.return_value
        publish_response.read.return_value = b'{"status":"published","publication_id":"pub-1"}'
        published = json.loads(self.plugin.tools.publish_run({"run_id": "run-9", "channel": "social"}))
        self.assertTrue(published["ok"])
        body = json.loads(urlopen.call_args.args[0].data)
        self.assertEqual("opaque-secret", body["approval_receipt"])

    def test_remote_transport_fails_closed(self):
        os.environ["RELAYCREW_API_BASE_URL"] = "https://relay.example"
        result = json.loads(self.plugin.tools.journal_query({"scope": "journal"}))
        self.assertFalse(result["ok"])
        self.assertIn("loopback", result["error"])

    def test_asset_ingest_rejects_arbitrary_local_files(self):
        result = json.loads(self.plugin.tools.asset_ingest({
            "run_id": "run-1",
            "request_token": "request-1",
            "file_path": str(Path(__file__).resolve()),
        }))
        self.assertFalse(result["ok"])
        self.assertIn("cache", result["error"])

    def test_linkup_research_uses_typed_bridge_route_without_provider_key(self):
        with patch.object(self.plugin.tools.RelayCrewTransport, "request", return_value={
            "provider": "linkup", "answer": "Grounded context", "sources": []
        }) as request:
            result = json.loads(self.plugin.tools.linkup_research({
                "query": "What changed in agentic social publishing this week?",
                "depth": "standard", "max_results": 4,
            }))
        self.assertTrue(result["ok"])
        request.assert_called_once_with("POST", "/research/search", {
            "query": "What changed in agentic social publishing this week?",
            "depth": "standard", "max_results": 4,
        })
        self.assertNotIn("api_key", json.dumps(request.call_args))

    def test_render_returns_native_telegram_media_directive(self):
        with patch.object(self.plugin.tools.RelayCrewTransport, "request", return_value={
            "status": "awaiting_approval", "media_url": "http://127.0.0.1:8787/media/render.mp4"
        }), patch.object(self.plugin.tools, "_cache_video_preview", return_value=r"C:\Hermes\cache\videos\preview.mp4"):
            result = json.loads(self.plugin.tools.render_reel({
                "run_id": "run-1", "asset_ids": ["asset-1"], "narration_id": "audio-1"
            }))
        self.assertTrue(result["ok"])
        self.assertEqual(
            r"MEDIA:C:\Hermes\cache\videos\preview.mp4",
            result["data"]["telegram_media_directive"],
        )


if __name__ == "__main__":
    unittest.main()
