import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { buildMarkdown, weekWindows } from "./weekly-summary.mjs";

const SCRIPT = fileURLToPath(new URL("./weekly-summary.mjs", import.meta.url));

const windows = {
  current: { from: "2026-12-14", to: "2026-12-20" },
  previous: { from: "2026-12-07", to: "2026-12-13" },
};

// Fixture field names follow the live responses: `brand` and `totals` from
// visibility-summary, `competitors` and `share_of_voice` from
// competitor-comparison (web/src/lib/mcp/data.ts). They were checked against
// that source, not against a running install.
function window({
  resultCount,
  score,
  mentions,
  citations,
  sov,
  competitors = [],
}) {
  return {
    summary: {
      brand: { name: "Acme | Co" },
      totals: {
        resultCount,
        aiVisibilityScore: score,
        totalMentions: mentions,
        totalCitations: citations,
      },
    },
    comparison: {
      competitors,
      share_of_voice: {
        overall_sov_pct: sov,
        total_brand_mentions: mentions,
        total_competitor_mentions: competitors.reduce(
          (s, c) => s + c.total_mentions,
          0,
        ),
      },
    },
  };
}

test("weekWindows returns the last 7 complete UTC days and the 7 before", () => {
  const w = weekWindows(new Date("2026-12-21T09:00:00Z"));
  assert.deepEqual(w.current, { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(w.previous, { from: "2026-12-07", to: "2026-12-13" });
});

test("buildMarkdown prints a friendly line when the brand has no answers yet", () => {
  const md = buildMarkdown({
    windows,
    current: window({
      resultCount: 0,
      score: null,
      mentions: 0,
      citations: 0,
      sov: 0,
    }),
    previous: window({
      resultCount: 0,
      score: null,
      mentions: 0,
      citations: 0,
      sov: 0,
    }),
  });
  assert.match(md, /^# AI visibility: Acme \\\| Co/);
  assert.match(
    md,
    /No AI answers were tracked for this brand in the last 7 days yet/,
  );
  assert.doesNotMatch(md, /\|---/);
});

test("buildMarkdown prints the KPI table and the top 3 competitors by share of voice", () => {
  const competitors = [
    { name: "Low", total_mentions: 1 },
    { name: "Rival A", total_mentions: 12 },
    { name: "Rival | B", total_mentions: 8 },
    { name: "Rival C", total_mentions: 5 },
    { name: "Rival D", total_mentions: 3 },
    { name: "Silent", total_mentions: 0 },
  ];
  const md = buildMarkdown({
    windows,
    current: window({
      resultCount: 40,
      score: 21.4,
      mentions: 30,
      citations: 10,
      sov: 40,
      competitors,
    }),
    previous: window({
      resultCount: 35,
      score: 18,
      mentions: 25,
      citations: 9,
      sov: 35,
    }),
  });
  assert.match(
    md,
    /\| AI visibility score \(0-100\) \| 21\.4 \| 18\.0 \| \+3\.4 \|/,
  );
  assert.match(md, /\| Mentions \| 30 \| 25 \| \+5 \|/);
  assert.match(md, /\| Share of voice \| 40\.0% \| 35\.0% \| \+5\.0 pts \|/);
  const list = md
    .split("## Top competitors by share of voice")[1]
    .trim()
    .split("\n");
  assert.equal(list.length, 3);
  // Share = mentions / (30 brand + 29 competitor) = 59.
  assert.equal(list[0], "1. Rival A: 20.3% (12 mentions)");
  assert.equal(list[1], "2. Rival \\| B: 13.6% (8 mentions)");
  assert.equal(list[2], "3. Rival C: 8.5% (5 mentions)");
});

test("the script fetches both windows with the key and prints the Markdown", async () => {
  const seen = [];
  const previousFrom = weekWindows().previous.from;
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    seen.push({
      path: url.pathname,
      brand: url.searchParams.get("brand_id"),
      auth: req.headers.authorization,
      from: url.searchParams.get("date_from"),
    });
    const empty = url.searchParams.get("date_from") === previousFrom;
    const body = url.pathname.endsWith("visibility-summary")
      ? window({
          resultCount: empty ? 0 : 4,
          score: 10,
          mentions: 3,
          citations: 1,
          sov: 20,
        }).summary
      : window({
          resultCount: empty ? 0 : 4,
          score: 10,
          mentions: 3,
          citations: 1,
          sov: 20,
          competitors: [{ name: "Rival", total_mentions: 2 }],
        }).comparison;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [SCRIPT],
        {
          env: {
            PATH: process.env.PATH,
            ANSVISOR_API_KEY: "ans_test",
            ANSVISOR_BRAND_ID: "brand-1",
            ANSVISOR_BASE_URL: `http://127.0.0.1:${port}/`,
          },
        },
        (err, out) => (err ? reject(err) : resolve(out)),
      );
    });
    assert.match(stdout, /^# AI visibility: Acme \\\| Co/);
    assert.match(stdout, /## Top competitors by share of voice/);
    assert.equal(seen.length, 4);
    assert.ok(
      seen.every((r) => r.auth === "Bearer ans_test" && r.brand === "brand-1"),
    );
    assert.ok(
      seen.some(
        (r) =>
          r.path === "/api/v1/competitor-comparison" && r.from === previousFrom,
      ),
    );
    assert.match(stdout, /\| Mentions \| 3 \| n\/a \| n\/a \|/);
  } finally {
    server.close();
  }
});
