"""Runs every code cell of ai-answers.ipynb, top to bottom, against a local fake API. No network, no Jupyter.

Run: python integrations/api-examples/notebook/test_ai_answers.py
"""

import contextlib
import copy
import datetime as dt
import io
import json
import os
import pathlib
import re
import threading
import unittest
from unittest import mock

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt

import fake_api

NOTEBOOK = pathlib.Path(__file__).with_name("ai-answers.ipynb")
LAST_DAY = dt.date(2026, 12, 27)  # a Sunday: the fake answers cover 8 whole weeks


def answer(number, day, platform="chatgpt", mentions=0, competitors=(), urls=()):
    return {
        "id": f"00000000-0000-4000-8000-{number:012d}",
        "created_at": f"{day}T03:00:00+00:00",
        "platform": platform,
        "brand": {"mention_count": mentions},
        "competitors": [{"name": name, "mention_count": count} for name, count in competitors],
        "citations": [{"url": url} for url in urls],
    }


class NotebookTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.notebook = json.loads(NOTEBOOK.read_text(encoding="utf-8"))
        cls.code = [cell for cell in cls.notebook["cells"] if cell["cell_type"] == "code"]
        cls.sample = fake_api.make_answers(LAST_DAY)

    def setUp(self):
        self.server = fake_api.make_server(self.sample)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.addCleanup(plt.close, "all")

    def run_notebook(self, **env):
        """Runs the cells in one namespace, as a kernel does. Returns it, and what was printed."""
        settings = {
            "ANSVISOR_BASE_URL": f"http://127.0.0.1:{self.server.server_address[1]}",
            "ANSVISOR_API_KEY": fake_api.API_KEY,
            "ANSVISOR_BRAND_ID": fake_api.BRAND_ID,
            "ANSVISOR_DATE_FROM": "2026-11-02",
            "ANSVISOR_DATE_TO": "2026-12-27",
            "NO_PROXY": "127.0.0.1",
            **env,
        }
        self.shown = []
        # to_html() renders a table as Jupyter would, so a bad format string fails here too.
        namespace = {"__name__": "__main__", "display": lambda table: self.shown.append(table.to_html())}
        out = io.StringIO()
        with mock.patch.dict(os.environ, settings), mock.patch("time.sleep") as self.sleep:
            # Without a screen, plt.show() only warns.
            with contextlib.redirect_stdout(out), mock.patch("matplotlib.pyplot.show"):
                for number, cell in enumerate(self.code, 1):
                    exec(compile("".join(cell["source"]), f"code cell {number}", "exec"), namespace)
        return namespace, out.getvalue()

    def fails_with(self, message, **env):
        with self.assertRaises(Exception) as caught:
            self.run_notebook(**env)
        self.assertEqual(type(caught.exception).__name__, "NotebookError", caught.exception)
        self.assertIn(message, str(caught.exception))
        self.assertNotIn(fake_api.API_KEY, str(caught.exception))

    def test_committed_without_outputs_or_ids(self):
        for cell in self.code:
            self.assertEqual(cell["outputs"], [], "clear the outputs before you commit")
            self.assertIsNone(cell["execution_count"], "clear the outputs before you commit")
        text = NOTEBOOK.read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"ans_\w", text), "an API key in the notebook")
        self.assertIsNone(re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-", text, re.I), "a brand id in the notebook")
        for cell in self.notebook["cells"]:
            self.assertNotIn("attachments", cell)

    def test_runs_top_to_bottom_over_every_page(self):
        result, out = self.run_notebook()
        self.assertEqual(len(self.sample), 1008)
        self.assertIn("1,008 answers from 2026-11-02 to 2026-12-27", out)
        self.assertEqual(set(result["answers"]["id"]), {a["id"] for a in self.sample})
        self.assertEqual(len(plt.get_fignums()), 3)
        self.assertEqual(len(self.shown), 4)

        # Three pages, same filters, each asking with the cursor of the one before.
        queries = [query for path, query in self.server.requests]
        self.assertEqual(len(queries), 3)
        self.assertEqual([q.pop("cursor", None) is not None for q in queries], [False, True, True])
        self.assertTrue(all(q == queries[0] for q in queries))
        self.assertEqual(queries[0]["limit"], "500")

        chatgpt = [a for a in self.sample if a["platform"] == "chatgpt"]
        named = sum(a["brand"]["mention_count"] > 0 for a in chatgpt)
        row = result["by_platform"].loc["chatgpt"]
        self.assertEqual((row["answers"], row["naming_the_brand"]), (len(chatgpt), named))
        self.assertEqual(list(result["weekly"]["answers"]), [126] * 8)

    def test_counts(self):
        self.server.answers = [
            answer(1, "2026-11-02", mentions=3, competitors=[("Rival Co", 5), ("Only Cited", 0)],
                   urls=["https://www.reviews.example/a", "https://reviews.example/b", "http://[broken"]),
            answer(2, "2026-11-08", competitors=[("Rival Co", 1), ("Other Brand", 1)], urls=["https://news.example/"]),
            answer(3, "2026-11-16", platform="gemini", urls=["https://REVIEWS.example/c"]),
        ]
        result, _ = self.run_notebook()
        self.assertEqual(result["by_platform"]["mention_rate"].to_dict(), {"chatgpt": 0.5, "gemini": 0.0})
        # Monday and Sunday share a week; the week of 9 November had no answers and stays as a gap.
        self.assertEqual(list(result["weekly"]["answers"]), [2, 0, 1])
        self.assertTrue(result["weekly"]["mention_rate"].isna().iloc[1])
        self.assertEqual(result["top_competitors"]["answers"].to_dict(), {"Rival Co": 2, "Other Brand": 1})
        self.assertEqual(result["top_domains"]["answers"].to_dict(), {"reviews.example": 2, "news.example": 1})

    def test_runs_without_competitors_mentions_or_citations(self):
        self.server.answers = [answer(1, "2026-11-02")]
        result, _ = self.run_notebook()
        self.assertTrue(result["top_competitors"].empty and result["top_domains"].empty)

    def test_waits_and_retries_when_told_to(self):
        limited = (429, {"error": "Too many requests", "code": "rate_limited"})
        self.server.refusals = [limited + ({"Retry-After": "7"},), limited]
        result, out = self.run_notebook()
        self.assertEqual([call.args[0] for call in self.sleep.call_args_list], [7, 60])
        self.assertEqual(result["total"], 1008)

    def test_gives_up_when_the_limit_stays(self):
        self.server.refusals = [(429, {"error": "Too many requests"}, {"Retry-After": "1"})] * 6
        self.fails_with("429 Too Many Requests")
        self.assertEqual(self.sleep.call_count, 5)

    def test_does_not_follow_a_redirect_with_the_key(self):
        self.server.refusals = [(307, {}, {"Location": "/api/v1/brands"})]
        self.fails_with("redirects elsewhere")
        self.assertEqual(len(self.server.requests), 1)

    def test_no_answers_in_the_range(self):
        self.fails_with("No answers between 2025-01-01 and 2025-01-31",
                        ANSVISOR_DATE_FROM="2025-01-01", ANSVISOR_DATE_TO="2025-01-31")

    def test_problems_are_explained(self):
        self.fails_with("ANSVISOR_API_KEY is not set", ANSVISOR_API_KEY="")
        self.fails_with("401 Unauthorized", ANSVISOR_API_KEY="ans_wrong")
        self.fails_with("404 Not Found from answers (Brand not found)", ANSVISOR_BRAND_ID="not-a-brand")
        self.fails_with("must be a date", ANSVISOR_DATE_FROM="1 December")
        self.fails_with("must not be after", ANSVISOR_DATE_FROM="2026-12-28")
        self.fails_with("cannot reach", ANSVISOR_BASE_URL="http://127.0.0.1:1")
        self.server.refusals = [(500, {"error": "Failed"})]
        self.fails_with("500 server error")

    def test_lists_brands_when_no_brand_is_set(self):
        self.fails_with(f"{fake_api.BRAND_ID}  Acme", ANSVISOR_BRAND_ID="")

    def test_default_range_starts_on_a_monday(self):
        self.server.answers = [
            dict(copy.deepcopy(self.sample[0]), created_at=f"{dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)}T00:00:00+00:00")
        ]
        result, _ = self.run_notebook(ANSVISOR_DATE_FROM="", ANSVISOR_DATE_TO="")
        self.assertEqual(result["DATE_FROM"].weekday(), 0)
        self.assertEqual((result["DATE_TO"] - result["DATE_FROM"]).days // 7, 7)


if __name__ == "__main__":
    unittest.main()
