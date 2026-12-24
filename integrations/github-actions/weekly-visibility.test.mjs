// Runs the report step of weekly-visibility.yml against a local fake Metrics API.
// Needs bash, curl and jq, as the GitHub-hosted Ubuntu runner has.
//
//   node --test integrations/github-actions/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WORKFLOW = new URL("./weekly-visibility.yml", import.meta.url);
const KEY = "ans_test_secret_key_do_not_print";
const BRAND = "11111111-2222-3333-4444-555555555555";

const yaml = await readFile(WORKFLOW, "utf8");
const lines = yaml.split("\n");

/** The `run: |` block of the step with `id: <id>`, dedented. */
function runBlock(id) {
  const start = lines.findIndex((l) => l.trim() === `id: ${id}`);
  assert.ok(start >= 0, `step ${id} not found`);
  const runAt = lines.findIndex((l, i) => i > start && /^\s*run: \|$/.test(l));
  const indent = lines[runAt].search(/\S/);
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line.trim() !== "" && line.search(/\S/) <= indent) break;
    body.push(line);
  }
  const min = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.search(/\S/)),
  );
  return body.map((l) => l.slice(min)).join("\n");
}

/** Every `run: |` block in the file, as raw text. */
function allRunBlocks() {
  const blocks = [];
  lines.forEach((line, i) => {
    if (!/^\s*run: \|$/.test(line)) return;
    const indent = line.search(/\S/);
    const body = [];
    for (const l of lines.slice(i + 1)) {
      if (l.trim() !== "" && l.search(/\S/) <= indent) break;
      body.push(l);
    }
    blocks.push(body.join("\n"));
  });
  return blocks;
}

const day = (offset) =>
  new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);

function fixtures({ empty = false } = {}) {
  const summary = (resultCount, score, mentions, citations) => ({
    brand: { id: BRAND, name: "Acme | Co" },
    totals: {
      resultCount,
      aiVisibilityScore: resultCount ? score : null,
      totalMentions: mentions,
      totalCitations: citations,
    },
    topCompetitors: [],
  });
  const comparison = (sov, brandMentions, competitors) => ({
    brand: { id: BRAND, name: "Acme | Co" },
    competitors,
    share_of_voice: {
      overall_sov_pct: sov,
      total_brand_mentions: brandMentions,
      total_competitor_mentions: competitors.reduce(
        (s, c) => s + c.total_mentions,
        0,
      ),
    },
  });
  return {
    current: {
      summary: empty ? summary(0, null, 0, 0) : summary(40, 21.44, 31, 12),
      comparison: comparison(38.2, 31, [
        { name: "Rival Co", total_mentions: 12 },
        { name: "Quiet Ltd", total_mentions: 0 },
        { name: "Other Brand", total_mentions: 7 },
        { name: "Third Name", total_mentions: 4 },
        { name: "Fourth", total_mentions: 1 },
      ]),
    },
    previous: {
      summary: summary(38, 18, 25, 9),
      comparison: comparison(35, 25, [
        { name: "Rival Co", total_mentions: 10 },
      ]),
    },
    citations: {
      totals: {},
      source_type_breakdown: [],
      top_domains: [
        {
          domain: "acme.com",
          category: "you",
          total_citations: 9,
          results_citing: 7,
        },
        {
          domain: "reddit.com",
          category: "forum",
          total_citations: 5,
          results_citing: 4,
        },
      ],
      top_urls: [],
    },
  };
}

/** A fake Metrics API. Records every request. */
async function fakeApi(data, { status = 200 } = {}) {
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    requests.push({
      path: url.pathname,
      query: url.searchParams,
      auth: req.headers.authorization,
    });
    res.setHeader("content-type", "application/json");
    if (status !== 200) {
      res.statusCode = status;
      return res.end(JSON.stringify({ error: "Invalid API key" }));
    }
    const current = url.searchParams.get("date_to") === day(1);
    const w = current ? data.current : data.previous;
    const body = {
      "/api/v1/visibility-summary": w.summary,
      "/api/v1/competitor-comparison": w.comparison,
      "/api/v1/citations": data.citations,
    }[url.pathname];
    res.statusCode = body ? 200 : 404;
    res.end(JSON.stringify(body ?? { error: "not found" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    server,
    requests,
    url: `http://127.0.0.1:${server.address().port}/`,
  };
}

async function runReport(env) {
  const dir = await mkdtemp(join(tmpdir(), "ansvisor-gha-"));
  const summary = join(dir, "summary.md");
  const output = join(dir, "output.txt");
  await writeFile(summary, "");
  await writeFile(output, "");
  const result = await new Promise((resolve) => {
    execFile(
      "bash",
      ["-c", runBlock("report")],
      {
        env: {
          PATH: process.env.PATH,
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_OUTPUT: output,
          ...env,
        },
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
  return {
    ...result,
    summary: await readFile(summary, "utf8"),
    output: await readFile(output, "utf8"),
  };
}

test("writes the weekly report to the job summary and the step outputs", async () => {
  const api = await fakeApi(fixtures());
  try {
    const r = await runReport({
      ANSVISOR_API_KEY: KEY,
      ANSVISOR_BRAND_ID: BRAND,
      ANSVISOR_BASE_URL: api.url,
    });
    assert.equal(r.code, 0, r.stderr);

    assert.match(r.summary, /^## AI visibility: Acme \\\| Co$/m);
    assert.ok(
      r.summary.includes(
        `Last 7 days (${day(7)} to ${day(1)}), compared with the 7 days before (${day(14)} to ${day(8)}).`,
      ),
    );
    assert.match(
      r.summary,
      /\| AI visibility score \(0-100\) \| 21\.4 \| 18\.0 \| \+3\.4 \|/,
    );
    assert.match(
      r.summary,
      /\| Share of voice \| 38\.2% \| 35\.0% \| \+3\.2 pts \|/,
    );
    assert.match(r.summary, /\| Mentions \| 31 \| 25 \| \+6 \|/);
    assert.match(r.summary, /\| Citations \| 12 \| 9 \| \+3 \|/);
    // 31 brand + 24 competitor mentions: Rival Co 12/55.
    assert.match(
      r.summary,
      /1\. Rival Co: 21\.8% \(12 mentions\)\n2\. Other Brand: 12\.7% \(7 mentions\)\n3\. Third Name: 7\.3% \(4 mentions\)\n/,
    );
    assert.doesNotMatch(r.summary, /Quiet Ltd|Fourth/);
    assert.match(
      r.summary,
      /\| acme\.com \| you \| 9 \| 7 \|\n\| reddit\.com \| forum \| 5 \| 4 \|/,
    );

    assert.ok(
      r.output.includes(
        `title=AI visibility: Acme | Co, ${day(7)} to ${day(1)}\n`,
      ),
    );
    assert.ok(r.output.includes(`date=${day(1)}\n`));
    const markdown = r.output.match(
      /^markdown<<(ANSVISOR_[0-9a-f]{32})\n([\s\S]*)\n\1\n$/m,
    );
    assert.ok(markdown, r.output);
    assert.equal(markdown[2] + "\n", r.summary);

    assert.equal(api.requests.length, 5);
    for (const req of api.requests) {
      assert.equal(req.auth, `Bearer ${KEY}`);
      assert.equal(req.query.get("brand_id"), BRAND);
    }
    const citations = api.requests.find((q) => q.path === "/api/v1/citations");
    assert.equal(citations.query.get("limit"), "5");
    assert.equal(citations.query.get("date_from"), day(7));

    for (const text of [r.stdout, r.stderr, r.summary, r.output]) {
      assert.ok(!text.includes(KEY), "the API key leaked");
    }
  } finally {
    api.server.close();
  }
});

test("shows a short note when the brand has no answers yet", async () => {
  const api = await fakeApi(fixtures({ empty: true }));
  try {
    const r = await runReport({
      ANSVISOR_API_KEY: KEY,
      ANSVISOR_BRAND_ID: BRAND,
      ANSVISOR_BASE_URL: api.url,
    });
    assert.equal(r.code, 0, r.stderr);
    assert.match(
      r.summary,
      /No AI answers were tracked for this brand in the last 7 days/,
    );
    assert.doesNotMatch(r.summary, /\| Metric/);
  } finally {
    api.server.close();
  }
});

test("fails with the API's error and never prints the key", async () => {
  const api = await fakeApi(fixtures(), { status: 401 });
  try {
    const r = await runReport({
      ANSVISOR_API_KEY: KEY,
      ANSVISOR_BRAND_ID: BRAND,
      ANSVISOR_BASE_URL: api.url,
    });
    assert.equal(r.code, 1);
    assert.match(
      r.stdout,
      /::error::GET \/api\/v1\/visibility-summary answered HTTP 401: Invalid API key/,
    );
    assert.equal(r.summary, "");
    for (const text of [r.stdout, r.stderr]) assert.ok(!text.includes(KEY));
  } finally {
    api.server.close();
  }
});

test("asks for the secret and the brand variable when they are missing", async () => {
  let r = await runReport({ ANSVISOR_BRAND_ID: BRAND });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /::error::Add the ANSVISOR_API_KEY repository secret/);

  r = await runReport({ ANSVISOR_API_KEY: KEY, ANSVISOR_BRAND_ID: "x&evil=1" });
  assert.equal(r.code, 1);
  assert.match(
    r.stdout,
    /::error::Set the ANSVISOR_BRAND_ID repository variable/,
  );
});

test("keeps permissions minimal and secrets out of run scripts", () => {
  assert.match(yaml, /^permissions:\n  contents: read\n/m);
  assert.match(
    yaml,
    /open-issue:[\s\S]*?permissions:\n      issues: write\n    steps:/,
  );
  assert.match(
    yaml,
    /commit-report:[\s\S]*?permissions:\n      contents: write\n    steps:/,
  );
  assert.match(yaml, /^  schedule:\n    - cron: '0 7 \* \* 1'/m);
  assert.match(yaml, /^  workflow_dispatch:/m);
  for (const block of allRunBlocks()) {
    // Expressions in a script are an injection risk; pass values through env.
    assert.ok(!block.includes("${{"), block);
    assert.doesNotMatch(block, /set -x|set -o xtrace/);
  }
});
