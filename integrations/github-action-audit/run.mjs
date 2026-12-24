// Runs `ansvisor-audit --json` on every target, writes the job summary and
// the results file, and exits 1 when a gate fails. action.yml calls it with:
//
//   ANSVISOR_CLI           path to packages/audit/cli.js
//   ANSVISOR_TARGETS       file with one URL or HTML file path per line
//   ANSVISOR_MIN_SCORE     optional, 0–100
//   ANSVISOR_FAIL_ON_DROP  optional, 0–100 points
//   ANSVISOR_BASE_RESULTS  optional, the base branch's results file
//   ANSVISOR_RESULTS       where to write this run's results
//   ANSVISOR_REPORT_ONLY   "true": report problems in the outputs but exit 0
//                          (action.yml fails the job in a later step, after
//                          it has saved the results)
//
// It never calls Ansvisor: files are read from disk, URLs are fetched by
// the CLI from this machine.
import { execFile } from "node:child_process";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import {
  evaluate,
  parseLimit,
  resultsJson,
  summaryMarkdown,
  toRow,
} from "./report.mjs";

const run = promisify(execFile);
const env = process.env;

async function auditOne(target) {
  try {
    const { stdout } = await run(
      process.execPath,
      [env.ANSVISOR_CLI, target, "--json"],
      {
        maxBuffer: 32 * 1024 * 1024,
        timeout: 120_000,
      },
    );
    return toRow(target, JSON.parse(stdout));
  } catch (error) {
    const message = (error.stderr || error.message || "")
      .trim()
      .split("\n")
      .pop();
    return toRow(target, null, message || "The audit failed");
  }
}

async function readBase(path) {
  if (!path) return null;
  try {
    const base = JSON.parse(await readFile(path, "utf8"));
    return Array.isArray(base?.pages) ? base : null;
  } catch {
    return null;
  }
}

function nodeIsTooOld() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  return major < 20 || (major === 20 && minor < 18);
}

async function main() {
  if (nodeIsTooOld()) {
    throw new Error(
      `Node ${process.versions.node} is too old: the audit needs Node 20.18.1 or newer. Add actions/setup-node before this step.`,
    );
  }
  const minScore = parseLimit("min-score", env.ANSVISOR_MIN_SCORE);
  const failOnDrop = parseLimit("fail-on-drop", env.ANSVISOR_FAIL_ON_DROP);
  const targets = (await readFile(env.ANSVISOR_TARGETS, "utf8"))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (targets.length === 0)
    throw new Error(
      "No pages to audit: set urls, or files that match at least one file.",
    );

  const rows = [];
  for (const target of targets) {
    console.log(`Auditing ${target}`);
    rows.push(await auditOne(target));
  }
  const base =
    failOnDrop === null ? null : await readBase(env.ANSVISOR_BASE_RESULTS);
  const result = evaluate(rows, { minScore, failOnDrop, base });
  const markdown = summaryMarkdown(result, { minScore, failOnDrop, base });

  console.log(markdown);
  if (env.GITHUB_STEP_SUMMARY)
    await appendFile(env.GITHUB_STEP_SUMMARY, markdown + "\n");
  if (env.ANSVISOR_RESULTS)
    await writeFile(
      env.ANSVISOR_RESULTS,
      JSON.stringify(resultsJson(rows), null, 2) + "\n",
    );
  if (env.GITHUB_OUTPUT) {
    const scores = rows
      .map((r) => r.score)
      .filter((s) => typeof s === "number");
    const lowest = scores.length ? Math.min(...scores) : "";
    await appendFile(
      env.GITHUB_OUTPUT,
      `lowest-score=${lowest}\nproblems=${result.problems.length}\n`,
    );
  }
  if (result.problems.length) {
    for (const p of result.problems) console.log(`::error::${p}`);
    if (env.ANSVISOR_REPORT_ONLY !== "true") process.exitCode = 1;
  }
}

main().catch((error) => {
  console.log(`::error::${error.message}`);
  process.exitCode = 1;
});
