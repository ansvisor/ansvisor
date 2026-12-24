// Tests for the AI readiness action. No dependencies and no network:
//
//   node --test integrations/github-action-audit/action.test.mjs
//
// run.mjs is tested with a fake CLI; the workflow in
// .github/workflows/github-action-audit.yml runs the action with the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluate,
  pageKey,
  parseLimit,
  resultsJson,
  summaryMarkdown,
  toRow,
} from "./report.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));

function report(totalScore, fails = []) {
  return {
    url: "https://example.invalid/",
    rubricVersion: "test",
    totalScore,
    signals: [
      { key: "h1", label: "H1 quality", status: "pass", score: 1 },
      ...fails.map((label, i) => ({
        key: `f${i}`,
        label,
        status: "fail",
        score: 0,
      })),
      { key: "w", label: "Lists", status: "warn", score: 0.5 },
    ],
  };
}

test("pageKey compares URLs by path and files by path", () => {
  assert.equal(
    pageKey("https://pr-12.preview.example.com/docs/a?x=1"),
    "/docs/a?x=1",
  );
  assert.equal(pageKey("https://example.com/docs/a?x=1"), "/docs/a?x=1");
  assert.equal(pageKey("./out/index.html"), "out/index.html");
  assert.equal(pageKey("out/index.html"), "out/index.html");
});

test("toRow scores out of 100 and lists only failing checks", () => {
  const row = toRow("a.html", report(0.7527, ["FAQ schema", "Tables"]));
  assert.equal(row.score, 75.3);
  assert.deepEqual(row.failing, ["FAQ schema", "Tables"]);
  assert.equal(row.error, null);
  assert.equal(toRow("a.html", report(null)).score, null);
  const broken = toRow("b.html", null, "ENOENT");
  assert.equal(broken.error, "ENOENT");
  assert.equal(broken.score, null);
});

test("parseLimit accepts empty or 0–100 only", () => {
  assert.equal(parseLimit("min-score", ""), null);
  assert.equal(parseLimit("min-score", undefined), null);
  assert.equal(parseLimit("min-score", " 70 "), 70);
  assert.equal(parseLimit("min-score", "0"), 0);
  assert.throws(
    () => parseLimit("min-score", "abc"),
    /min-score must be a number/,
  );
  assert.throws(() => parseLimit("fail-on-drop", "101"), /fail-on-drop/);
  assert.throws(() => parseLimit("min-score", "-1"), /0 to 100/);
});

test("evaluate fails pages under the minimum, unscored pages and errors", () => {
  const rows = [
    toRow("good.html", report(0.8)),
    toRow("weak.html", report(0.4)),
    toRow("empty.html", report(null)),
    toRow("gone.html", null, "ENOENT: no such file"),
  ];
  const { problems, rows: checked } = evaluate(rows, { minScore: 50 });
  assert.equal(problems.length, 3);
  assert.deepEqual(checked[0].problems, []);
  assert.match(
    problems[0],
    /^weak\.html: score 40\.0 is under the minimum of 50$/,
  );
  assert.match(problems[1], /^empty\.html: score n\/a/);
  assert.match(problems[2], /^gone\.html: could not be audited: ENOENT/);
});

test("evaluate without gates only fails on errors", () => {
  const { problems } = evaluate([toRow("weak.html", report(0.1))]);
  assert.deepEqual(problems, []);
});

test("evaluate fails a drop larger than fail-on-drop against the base", () => {
  const base = resultsJson([
    toRow("https://example.com/a", report(0.8)),
    toRow("https://example.com/b", report(0.8)),
    toRow("https://example.com/c", report(0.8)),
  ]);
  const rows = [
    toRow("https://preview.example.com/a", report(0.74)), // -6
    toRow("https://preview.example.com/b", report(0.75)), // -5, not more than 5
    toRow("https://preview.example.com/new", report(0.1)), // not in base
  ];
  const result = evaluate(rows, { failOnDrop: 5, base });
  assert.equal(result.rows[0].change, -6);
  assert.equal(result.rows[1].change, -5);
  assert.equal(result.rows[2].change, null);
  assert.deepEqual(result.problems, [
    "https://preview.example.com/a: score dropped 6 points (more than 5)",
  ]);
});

test("summaryMarkdown writes the table, change column and problems", () => {
  const base = resultsJson([toRow("a.html", report(0.9))]);
  const many = ["A", "B", "C", "D", "E", "F", "G"];
  const result = evaluate(
    [
      toRow("a.html", report(0.8, many)),
      toRow("b|c.html", report(0.6)),
      toRow("gone.html", null, "missing"),
    ],
    { minScore: 70, failOnDrop: 5, base },
  );
  const md = summaryMarkdown(result, { minScore: 70, failOnDrop: 5, base });
  assert.match(md, /^## AI readiness$/m);
  assert.match(md, /^\| Page \| Score \| Change \| Failing checks \|$/m);
  assert.match(
    md,
    /^\| a\.html ❌ \| 80\.0 \| -10\.0 \| A, B, C, D, E and 2 more \|$/m,
  );
  assert.match(md, /^\| b\\\|c\.html ❌ \| 60\.0 \| – \| None \|$/m);
  assert.match(md, /^\| gone\.html ❌ \| n\/a \| – \| Error: missing \|$/m);
  assert.match(
    md,
    /Gates: minimum score 70; fail on a drop of more than 5 points against the base branch\./,
  );
  assert.match(md, /\*\*3 problems:\*\*/);
});

test("summaryMarkdown has no change column without a base and says so", () => {
  const result = evaluate([toRow("a.html", report(0.8))], { failOnDrop: 5 });
  const md = summaryMarkdown(result, { failOnDrop: 5 });
  assert.match(md, /^\| Page \| Score \| Failing checks \|$/m);
  assert.match(md, /no base branch result found/);
  assert.doesNotMatch(md, /problems?:\*\*/);
});

// --- run.mjs, with a fake CLI ------------------------------------------------

const FAKE_CLI = `
const target = process.argv[2];
if (process.argv[3] !== "--json") process.exit(3);
if (target.includes("missing")) { console.error("ENOENT: no such file, open '" + target + "'"); process.exit(2); }
const score = target.includes("thin") ? 0.15 : 0.75;
console.log(JSON.stringify({ url: "https://example.invalid/", rubricVersion: "t", totalScore: score,
  signals: [{ key: "faq", label: "FAQ schema", status: target.includes("thin") ? "fail" : "pass", score: 0 }] }));
`;

async function runAction(targets, extraEnv = {}) {
  const dir = await mkdtemp(join(tmpdir(), "ansvisor-audit-test-"));
  const cli = join(dir, "cli.mjs");
  await writeFile(cli, FAKE_CLI);
  await writeFile(join(dir, "targets.txt"), targets.join("\n") + "\n");
  const files = {
    summary: join(dir, "summary.md"),
    output: join(dir, "output.txt"),
    results: join(dir, "results.json"),
  };
  await Promise.all(Object.values(files).map((f) => writeFile(f, "")));
  const env = {
    PATH: process.env.PATH,
    ANSVISOR_CLI: cli,
    ANSVISOR_TARGETS: join(dir, "targets.txt"),
    ANSVISOR_RESULTS: files.results,
    GITHUB_STEP_SUMMARY: files.summary,
    GITHUB_OUTPUT: files.output,
    ...extraEnv,
  };
  const code = await new Promise((resolve) => {
    execFile(
      process.execPath,
      [join(here, "run.mjs")],
      { env },
      (error, stdout) => {
        resolve({ code: error ? error.code : 0, stdout });
      },
    );
  });
  const read = async (f) => readFile(f, "utf8");
  return {
    dir,
    ...code,
    summary: await read(files.summary),
    output: await read(files.output),
    results: await read(files.results),
  };
}

test("run.mjs passes, writes the summary, outputs and results", async () => {
  const r = await runAction(["out/guide.html", "out/thin.html"], {
    ANSVISOR_MIN_SCORE: "10",
  });
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.summary, /\| out\/guide\.html \| 75\.0 \| None \|/);
  assert.match(r.summary, /\| out\/thin\.html \| 15\.0 \| FAQ schema \|/);
  assert.match(r.output, /^lowest-score=15$/m);
  assert.match(r.output, /^problems=0$/m);
  const results = JSON.parse(r.results);
  assert.equal(results.version, 1);
  assert.deepEqual(
    results.pages.map((p) => [p.key, p.score]),
    [
      ["out/guide.html", 75],
      ["out/thin.html", 15],
    ],
  );
});

test("run.mjs exits 1 when a page is under min-score, or 0 in report-only mode", async () => {
  const failing = await runAction(["guide.html", "thin.html"], {
    ANSVISOR_MIN_SCORE: "50",
  });
  assert.equal(failing.code, 1);
  assert.match(
    failing.stdout,
    /::error::thin\.html: score 15\.0 is under the minimum of 50/,
  );
  assert.match(failing.output, /^problems=1$/m);

  const reportOnly = await runAction(["thin.html"], {
    ANSVISOR_MIN_SCORE: "50",
    ANSVISOR_REPORT_ONLY: "true",
  });
  assert.equal(reportOnly.code, 0);
  assert.match(reportOnly.output, /^problems=1$/m);
});

test("run.mjs reports a page it cannot read as a problem", async () => {
  const r = await runAction(["missing.html"]);
  assert.equal(r.code, 1);
  assert.match(
    r.summary,
    /\| missing\.html ❌ \| n\/a \| Error: ENOENT: no such file/,
  );
});

test("run.mjs compares to the base results with fail-on-drop", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ansvisor-audit-base-"));
  const basePath = join(dir, "results.json");
  await writeFile(
    basePath,
    JSON.stringify(
      resultsJson([toRow("https://example.com/guide", report(0.9))]),
    ),
  );
  const r = await runAction(["https://pr-1.preview.example.com/guide"], {
    ANSVISOR_FAIL_ON_DROP: "10",
    ANSVISOR_BASE_RESULTS: basePath,
  });
  assert.equal(r.code, 1);
  assert.match(r.summary, /\| -15\.0 \|/);
  assert.match(r.stdout, /score dropped 15 points \(more than 10\)/);

  const noBase = await runAction(["guide.html"], {
    ANSVISOR_FAIL_ON_DROP: "10",
    ANSVISOR_BASE_RESULTS: join(dir, "nope.json"),
  });
  assert.equal(noBase.code, 0);
  assert.match(noBase.summary, /no base branch result found/);
});

test("run.mjs rejects bad inputs and an empty page list", async () => {
  const bad = await runAction(["guide.html"], { ANSVISOR_MIN_SCORE: "high" });
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /::error::min-score must be a number from 0 to 100/);

  const empty = await runAction([]);
  assert.equal(empty.code, 1);
  assert.match(empty.stdout, /::error::No pages to audit/);
});

// --- action.yml's "List the pages" step ----------------------------------------

const lines = (await readFile(join(here, "action.yml"), "utf8")).split("\n");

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
  const strip = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.search(/\S/)),
  );
  return body.map((l) => l.slice(strip)).join("\n");
}

async function listPages(urls, files) {
  const dir = await mkdtemp(join(tmpdir(), "ansvisor-audit-list-"));
  await mkdir(join(dir, "out/docs"), { recursive: true });
  for (const f of [
    "out/index.html",
    "out/docs/a.html",
    "out/docs/b.html",
    "out/docs/notes.txt",
  ]) {
    await writeFile(join(dir, f), "<p>x</p>");
  }
  await mkdir(join(dir, "tmp"));
  const output = join(dir, "output.txt");
  await writeFile(output, "");
  const env = {
    PATH: process.env.PATH,
    URLS: urls,
    FILES: files,
    RUNNER_TEMP: join(dir, "tmp"),
    GITHUB_OUTPUT: output,
  };
  const result = await new Promise((resolve) => {
    execFile(
      "bash",
      ["-c", runBlock("prepare")],
      { cwd: dir, env },
      (error, stdout) => resolve({ code: error ? error.code : 0, stdout }),
    );
  });
  let targets = "";
  try {
    targets = await readFile(
      join(dir, "tmp/ansvisor-audit/targets.txt"),
      "utf8",
    );
  } catch {}
  return {
    ...result,
    targets: targets.split("\n").filter(Boolean),
    output: await readFile(output, "utf8"),
  };
}

// The step needs bash 4+ (globstar), as GitHub's runners have. macOS ships 3.2.
const bashMajor = await new Promise((resolve) =>
  execFile("bash", ["-c", "echo ${BASH_VERSINFO[0]}"], (error, stdout) =>
    resolve(error ? 0 : Number(stdout)),
  ),
);
const needsBash4 = bashMajor >= 4 ? {} : { skip: "needs bash 4 or newer" };

test(
  "the prepare step lists URLs and expands file globs",
  needsBash4,
  async () => {
    const r = await listPages(
      "  https://example.com/a\n\nhttp://localhost:3000/b \n",
      "out/**/*.html\nmissing/*.html\n",
    );
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(r.targets, [
      "https://example.com/a",
      "http://localhost:3000/b",
      "out/docs/a.html",
      "out/docs/b.html",
      "out/index.html",
    ]);
    assert.match(
      r.stdout,
      /::warning::files: "missing\/\*\.html" matched no file/,
    );
    assert.match(r.output, /^cache-prefix=ansvisor-audit-[0-9a-f]{16}-$/m);
  },
);

test(
  "the prepare step rejects a URL that is not http(s)",
  needsBash4,
  async () => {
    const r = await listPages("file:///etc/passwd", "");
    assert.equal(r.code, 1);
    assert.match(
      r.stdout,
      /::error::urls: "file:\/\/\/etc\/passwd" is not an http\(s\) URL/,
    );
  },
);
