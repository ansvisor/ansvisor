"""Tests for ansvisor_export.py against a local fake of the Metrics API. No network.

Run: python integrations/api-examples/python/test_ansvisor_export.py
"""

import contextlib
import csv
import http.server
import io
import json
import os
import tempfile
import threading
import unittest
import urllib.parse
from unittest import mock

import ansvisor_export

API_KEY = "ans_test_key"
BRAND_ID = "11111111-2222-3333-4444-555555555555"

BRANDS = {"brands": [{"id": BRAND_ID, "name": "Acme", "slug": "acme", "region": "US"}]}
TREND = {
    "granularity": "day",
    "buckets": [
        {
            "date": "2026-12-01",
            "result_count": 4,
            "ai_visibility_score": 21.4,
            "avg_visibility_score": 47,
            "total_mentions": 3,
            "total_citations": 1,
            "avg_competitor_score": 39,
        }
    ],
}
PROMPTS = {
    "brand": {"id": BRAND_ID, "name": "Acme"},
    "total": 1,
    "prompts": [
        {
            "prompt_id": "p1",
            "prompt_text": "best running shoes, flat feet",
            "topic_name": "Running",
            "result_count": 4,
            "avg_visibility": 50,
            "total_mentions": 3,
            "total_citations": 1,
            "avg_competitor_score": 20,
            "ai_visibility_score": 33.3,
            "coverage_pct": 75,
        }
    ],
}


class FakeApi(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, status, body):
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.headers.get("Authorization") != f"Bearer {API_KEY}":
            return self._send(401, {"error": "Unauthorized"})
        url = urllib.parse.urlparse(self.path)
        query = dict(urllib.parse.parse_qsl(url.query))
        if url.path == "/api/v1/brands":
            return self._send(200, BRANDS)
        if query.get("brand_id") != BRAND_ID:
            return self._send(404, {"error": "Brand not found"})
        if url.path == "/api/v1/visibility-trend" and query.get("granularity") == "day":
            return self._send(200, TREND)
        if url.path == "/api/v1/prompt-performance":
            return self._send(200, PROMPTS)
        return self._send(404, {"error": "Not found"})


class ExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), FakeApi)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.server.server_address[1]}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def run_main(self, argv, api_key=API_KEY):
        env = {"ANSVISOR_BASE_URL": self.base_url}
        if api_key is not None:
            env["ANSVISOR_API_KEY"] = api_key
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.dict(os.environ, env, clear=False):
            if api_key is None:
                os.environ.pop("ANSVISOR_API_KEY", None)
            code = ansvisor_export.main(argv, out=out, err=err)
        return code, out.getvalue(), err.getvalue()

    def test_writes_trend_and_prompt_csv_files(self):
        with tempfile.TemporaryDirectory() as out_dir:
            code, out, err = self.run_main(
                ["--brand-id", BRAND_ID, "--from", "2026-12-01", "--to", "2026-12-01", "--out-dir", out_dir]
            )
            self.assertEqual(code, 0, err)
            with open(os.path.join(out_dir, "visibility-trend.csv"), newline="", encoding="utf-8") as handle:
                rows = list(csv.DictReader(handle))
            self.assertEqual(rows[0]["date"], "2026-12-01")
            self.assertEqual(rows[0]["ai_visibility_score"], "21.4")
            with open(os.path.join(out_dir, "prompt-performance.csv"), newline="", encoding="utf-8") as handle:
                rows = list(csv.DictReader(handle))
            self.assertEqual(rows[0]["prompt_text"], "best running shoes, flat feet")
            self.assertEqual(rows[0]["coverage_pct"], "75")

    def test_lists_brands_without_brand_id(self):
        code, out, err = self.run_main([])
        self.assertEqual(code, 0, err)
        self.assertIn(BRAND_ID, out)

    def test_missing_key_is_reported(self):
        code, out, err = self.run_main(["--brand-id", BRAND_ID], api_key=None)
        self.assertEqual(code, 1)
        self.assertIn("ANSVISOR_API_KEY is not set", err)

    def test_rejected_key_is_reported(self):
        code, out, err = self.run_main(["--brand-id", BRAND_ID], api_key="ans_wrong")
        self.assertEqual(code, 1)
        self.assertIn("401 Unauthorized", err)

    def test_unknown_brand_is_reported(self):
        code, out, err = self.run_main(["--brand-id", "not-a-brand"])
        self.assertEqual(code, 1)
        self.assertIn("404 Not Found from visibility-trend (Brand not found)", err)

    def test_server_error_is_reported(self):
        with mock.patch.object(ansvisor_export, "api_get", side_effect=ansvisor_export.ExportError("500 server error")):
            code, out, err = self.run_main([])
        self.assertEqual(code, 1)
        self.assertIn("500 server error", err)

    def test_bad_date_order_is_rejected(self):
        with self.assertRaises(SystemExit):
            with contextlib.redirect_stderr(io.StringIO()):
                ansvisor_export.parse_args(["--brand-id", BRAND_ID, "--from", "2026-12-05", "--to", "2026-12-01"])


if __name__ == "__main__":
    unittest.main()
