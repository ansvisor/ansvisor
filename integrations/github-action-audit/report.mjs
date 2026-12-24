// Pure helpers for the AI readiness action: turn `ansvisor-audit --json`
// reports into rows, check the score gates and write the job summary.
// No I/O here, so the tests can call every function directly.

const MAX_FAILING = 5;

/**
 * The key a page is compared by across runs. URLs compare by path and query,
 * so a pull request's preview deployment matches the base branch's pages.
 */
export function pageKey(target) {
  if (/^https?:\/\//i.test(target)) {
    const url = new URL(target);
    return url.pathname + url.search;
  }
  return target.replace(/^\.\//, "");
}

/** One summary row from a target and the CLI's JSON report (or an error). */
export function toRow(target, report, error = null) {
  if (error || !report) {
    return {
      page: target,
      key: pageKey(target),
      score: null,
      failing: [],
      error: error || "No report",
    };
  }
  const score =
    report.totalScore === null
      ? null
      : Math.round(report.totalScore * 1000) / 10;
  const failing = report.signals
    .filter((s) => s.status === "fail")
    .map((s) => s.label);
  return { page: target, key: pageKey(target), score, failing, error: null };
}

/**
 * Parse a number input. Empty means "not set" (null); anything else must be
 * a number from 0 to 100.
 */
export function parseLimit(name, raw) {
  const text = String(raw ?? "").trim();
  if (text === "") return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`${name} must be a number from 0 to 100, got "${text}"`);
  }
  return value;
}

/**
 * Apply the gates. Returns each row with `change` (points against the base
 * run, when there is one) and `problems` (why it fails the job), plus the
 * list of all problems.
 */
export function evaluate(
  rows,
  { minScore = null, failOnDrop = null, base = null } = {},
) {
  const baseByKey = new Map((base?.pages ?? []).map((p) => [p.key, p]));
  const problems = [];
  const checked = rows.map((row) => {
    const rowProblems = [];
    const before = baseByKey.get(row.key);
    const change =
      before &&
      typeof before.score === "number" &&
      typeof row.score === "number"
        ? Math.round((row.score - before.score) * 10) / 10
        : null;
    if (row.error) rowProblems.push(`could not be audited: ${row.error}`);
    else if (
      minScore !== null &&
      (row.score === null || row.score < minScore)
    ) {
      rowProblems.push(
        `score ${formatScore(row.score)} is under the minimum of ${minScore}`,
      );
    }
    if (failOnDrop !== null && change !== null && -change > failOnDrop) {
      rowProblems.push(
        `score dropped ${-change} points (more than ${failOnDrop})`,
      );
    }
    for (const p of rowProblems) problems.push(`${row.page}: ${p}`);
    return { ...row, change, problems: rowProblems };
  });
  return { rows: checked, problems };
}

function formatScore(score) {
  return score === null ? "n/a" : score.toFixed(1);
}

function formatChange(change) {
  if (change === null) return "–";
  if (change === 0) return "0";
  return (change > 0 ? "+" : "") + change.toFixed(1);
}

/** Escape a value for a Markdown table cell. */
function cell(text) {
  return String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** The Markdown written to $GITHUB_STEP_SUMMARY. */
export function summaryMarkdown(
  { rows, problems },
  { minScore = null, failOnDrop = null, base = null } = {},
) {
  const lines = ["## AI readiness", ""];
  const showChange = base !== null;
  const header = [
    "Page",
    "Score",
    ...(showChange ? ["Change"] : []),
    "Failing checks",
  ];
  lines.push(
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  );
  for (const row of rows) {
    let failing;
    if (row.error) failing = `Error: ${row.error}`;
    else if (row.failing.length === 0) failing = "None";
    else {
      const shown = row.failing.slice(0, MAX_FAILING).join(", ");
      const more = row.failing.length - MAX_FAILING;
      failing = more > 0 ? `${shown} and ${more} more` : shown;
    }
    const mark = row.problems.length ? " ❌" : "";
    const values = [
      cell(row.page) + mark,
      formatScore(row.score),
      ...(showChange ? [formatChange(row.change)] : []),
      cell(failing),
    ];
    lines.push(`| ${values.join(" | ")} |`);
  }
  lines.push("");
  const gates = [];
  if (minScore !== null) gates.push(`minimum score ${minScore}`);
  if (failOnDrop !== null) {
    gates.push(
      base === null
        ? `fail on a drop of more than ${failOnDrop} points (no base branch result found, so nothing was compared)`
        : `fail on a drop of more than ${failOnDrop} points against the base branch`,
    );
  }
  if (gates.length) lines.push(`Gates: ${gates.join("; ")}.`, "");
  if (problems.length) {
    lines.push(
      `**${problems.length} problem${problems.length === 1 ? "" : "s"}:**`,
      "",
    );
    for (const p of problems) lines.push(`- ${cell(p)}`);
    lines.push("");
  }
  lines.push(
    "Scores are out of 100, from Ansvisor's open, deterministic AI readiness rules. " +
      "Checks that need an AI model, Wikidata or a live crawler are left out of the score.",
    "",
  );
  return lines.join("\n");
}

/** The JSON saved for the next run to compare against. */
export function resultsJson(rows) {
  return {
    version: 1,
    pages: rows.map(({ page, key, score, failing, error }) => ({
      page,
      key,
      score,
      failing,
      error,
    })),
  };
}
