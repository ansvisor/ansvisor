#!/usr/bin/env python3
"""A local stand-in for the Ansvisor API with invented data, to try the notebook without a key.

Every brand, competitor, site and number here is made up. Standard library only.

Run: python integrations/api-examples/notebook/fake_api.py
"""

import base64
import datetime as dt
import http.server
import json
import random
import urllib.parse
import uuid

API_KEY = "ans_test_key"
BRAND_ID = "11111111-2222-3333-4444-555555555555"
BRANDS = {"brands": [{"id": BRAND_ID, "name": "Acme", "slug": "acme", "region": "US"}]}
WEEKS = 8

# platform: (answers a day, share of answers that name the brand in the first week)
PLATFORMS = {"chatgpt": (6, 0.40), "gemini": (5, 0.30), "perplexity": (4, 0.50), "google-ai-overviews": (3, 0.20)}
COMPETITORS = {"Rival Co": 0.46, "Other Brand": 0.31, "Third Name": 0.18, "Fourth Label": 0.09}
SITES = {
    "https://www.reviews.example/best-running-shoes": 0.42,
    "https://forum.example/t/flat-feet": 0.33,
    "https://news.example/running/guide": 0.24,
    "https://shop.example/shoes": 0.15,
    "https://acme.example/": 0.12,
}


def make_answers(last_day):
    """The answers of the WEEKS weeks that end on `last_day`, oldest first, the same on every run."""
    rng = random.Random(7)
    answers = []
    for day_number in range(WEEKS * 7):
        day = last_day - dt.timedelta(days=WEEKS * 7 - 1 - day_number)
        for platform, (per_day, first_rate) in PLATFORMS.items():
            for number in range(per_day):
                named = rng.random() < first_rate + 0.025 * (day_number // 7)
                urls = [url for url, share in SITES.items() if rng.random() < share]
                answers.append(
                    {
                        "id": str(uuid.UUID(int=rng.getrandbits(128), version=4)),
                        "prompt": {"id": str(uuid.UUID(int=number + 1)), "text": "best running shoes for flat feet"},
                        "platform": platform,
                        "model": None,
                        "region": "US",
                        "created_at": f"{day.isoformat()}T03:00:{number:02d}.123456+00:00",
                        "run": 1,
                        "response": "An invented answer.",
                        "citations": [
                            {"position": place, "url": url, "title": None} for place, url in enumerate(urls, 1)
                        ],
                        "brand": {"mention_count": 2 if named else 0, "position": 1 if named else None},
                        "competitors": [
                            {
                                "competitor_id": name.lower().replace(" ", "-"),
                                "name": name,
                                "mention_count": 1,
                                "citation_count": 0,
                                "position": 2,
                            }
                            for name, share in COMPETITORS.items()
                            if rng.random() < share
                        ],
                        "visibility_score": 50 if named else 0,
                        "sentiment": "neutral",
                    }
                )
    return sorted(answers, key=lambda answer: (answer["created_at"], answer["id"]))


class FakeApi(http.server.BaseHTTPRequestHandler):
    """Answers like /api/v1/brands and /api/v1/answers, from `server.answers`."""

    def log_message(self, *args):
        pass

    def _send(self, status, body, headers=None):
        payload = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        query = dict(urllib.parse.parse_qsl(url.query))
        self.server.requests.append((url.path, query))
        if self.server.refusals:
            return self._send(*self.server.refusals.pop(0))
        if self.headers.get("Authorization") != f"Bearer {API_KEY}":
            return self._send(401, {"error": "Invalid API key"})
        if url.path == "/api/v1/brands":
            return self._send(200, BRANDS)
        if url.path != "/api/v1/answers":
            return self._send(404, {"error": "Not found"})
        if query.get("brand_id") != BRAND_ID:
            return self._send(404, {"error": "Brand not found"})
        limit = int(query.get("limit", "100"))
        if not 1 <= limit <= 500:
            return self._send(400, {"error": "limit must be a number between 1 and 500"})

        found = [a for a in self.server.answers if query["date_from"] <= a["created_at"][:10] <= query["date_to"]]
        if "cursor" in query:
            after = json.loads(base64.urlsafe_b64decode(query["cursor"]))
            found = [a for a in found if [a["created_at"], a["id"]] > after]
        page = found[:limit]
        next_cursor = None
        if len(found) > limit:
            last = [page[-1]["created_at"], page[-1]["id"]]
            next_cursor = base64.urlsafe_b64encode(json.dumps(last).encode("utf-8")).decode("ascii")
        self._send(200, {"answers": page, "next_cursor": next_cursor})


def make_server(answers, port=0):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), FakeApi)
    server.answers = answers
    server.requests = []  # (path, query) of every request, for the tests
    server.refusals = []  # (status, body, headers) to send before anything else, for the tests
    return server


def main():
    yesterday = dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)
    server = make_server(make_answers(yesterday), port=8899)
    print("A fake Ansvisor API with invented data is running. In another terminal:\n")
    print(f"  export ANSVISOR_BASE_URL=http://127.0.0.1:{server.server_address[1]}")
    print(f"  export ANSVISOR_API_KEY={API_KEY}")
    print(f"  export ANSVISOR_BRAND_ID={BRAND_ID}")
    print("  jupyter notebook integrations/api-examples/notebook/ai-answers.ipynb\n")
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
