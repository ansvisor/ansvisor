#!/usr/bin/env node
/**
 * Weekly AI visibility summary for one Ansvisor brand, printed as Markdown.
 *
 * Compares the last 7 complete UTC days with the 7 days before them. Node 20+,
 * no dependencies.
 *
 *   ANSVISOR_API_KEY=ans_... ANSVISOR_BRAND_ID=<uuid> node weekly-summary.mjs
 *
 * Optional: ANSVISOR_BASE_URL (default https://app.ansvisor.com).
 */
import { pathToFileURL } from "node:url";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BASE_URL = "https://app.ansvisor.com";

/** The two 7-day windows (inclusive, YYYY-MM-DD, UTC). */
export function weekWindows(now = new Date()) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const currentTo = today - DAY_MS;
  const currentFrom = currentTo - 6 * DAY_MS;
  const previousTo = currentFrom - DAY_MS;
  const previousFrom = previousTo - 6 * DAY_MS;
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  return {
    current: { from: day(currentFrom), to: day(currentTo) },
    previous: { from: day(previousFrom), to: day(previousTo) },
  };
}

function readConfig(env) {
  const apiKey = env.ANSVISOR_API_KEY;
  const brandId = env.ANSVISOR_BRAND_ID;
  if (!apiKey || !brandId) {
    throw new Error(
      "set ANSVISOR_API_KEY and ANSVISOR_BRAND_ID (see README.md)",
    );
  }
  const baseUrl = (env.ANSVISOR_BASE_URL || DEFAULT_BASE_URL).replace(
    /\/+$/,
    "",
  );
  return { apiKey, brandId, baseUrl };
}

async function getJson(config, path, params) {
  const query = new URLSearchParams({ brand_id: config.brandId, ...params });
  const res = await fetch(`${config.baseUrl}/api/v1/${path}?${query}`, {
    headers: { Authorization: `Bearer ${config.apiKey}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `${path} failed: HTTP ${res.status}${body.error ? ` (${body.error})` : ""}`,
    );
  }
  return body;
}

async function fetchWindow(config, window) {
  const params = { date_from: window.from, date_to: window.to };
  const [summary, comparison] = await Promise.all([
    getJson(config, "visibility-summary", params),
    getJson(config, "competitor-comparison", params),
  ]);
  return { summary, comparison };
}

/** Escapes a value for a Markdown table cell or list item. */
const cell = (value) =>
  String(value)
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ");
const num = (value, digits = 1) =>
  Number.isFinite(value) ? value.toFixed(digits) : "n/a";
const delta = (a, b, digits = 1, suffix = "") => {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "n/a";
  const d = a - b;
  return `${d > 0 ? "+" : ""}${d.toFixed(digits)}${suffix}`;
};
/** A window's data, or null when it has no answers. */
const active = (window) =>
  window.summary.totals.resultCount > 0 ? window : null;

/** Builds the Markdown report from the two fetched windows. */
export function buildMarkdown({ windows, current, previous }) {
  const brandName = current.summary.brand.name;
  const lines = [
    `# AI visibility: ${cell(brandName)}`,
    "",
    `Last 7 days (${windows.current.from} to ${windows.current.to}), compared with the 7 days before (${windows.previous.from} to ${windows.previous.to}).`,
    "",
  ];

  if (!active(current)) {
    lines.push(
      "No AI answers were tracked for this brand in the last 7 days yet. Check back after the next tracking run.",
      "",
    );
    return lines.join("\n");
  }

  const t = current.summary.totals;
  const prev = active(previous);
  const p = prev?.summary.totals;
  const sov = current.comparison.share_of_voice;
  const prevSov = prev?.comparison.share_of_voice;

  lines.push(
    "| Metric | Last 7 days | Previous 7 days | Change |",
    "|---|---|---|---|",
    `| AI visibility score (0-100) | ${num(t.aiVisibilityScore)} | ${num(p?.aiVisibilityScore)} | ${delta(t.aiVisibilityScore, p?.aiVisibilityScore)} |`,
    `| Mentions | ${num(t.totalMentions, 0)} | ${num(p?.totalMentions, 0)} | ${delta(t.totalMentions, p?.totalMentions, 0)} |`,
    `| Citations | ${num(t.totalCitations, 0)} | ${num(p?.totalCitations, 0)} | ${delta(t.totalCitations, p?.totalCitations, 0)} |`,
    `| Share of voice | ${num(sov.overall_sov_pct)}% | ${num(prevSov?.overall_sov_pct)}% | ${delta(sov.overall_sov_pct, prevSov?.overall_sov_pct, 1, " pts")} |`,
    "",
  );

  // Share of voice = a competitor's mentions over all brand and competitor mentions.
  // The ranking is the same as by mentions, because the denominator is shared.
  const total = sov.total_brand_mentions + sov.total_competitor_mentions;
  const top = current.comparison.competitors
    .filter((c) => c.total_mentions > 0)
    .sort((a, b) => b.total_mentions - a.total_mentions)
    .slice(0, 3);

  lines.push("## Top competitors by share of voice", "");
  if (top.length === 0) {
    lines.push("No competitor was named in AI answers this week.", "");
  } else {
    top.forEach((c, i) => {
      const share = total > 0 ? (c.total_mentions / total) * 100 : 0;
      lines.push(
        `${i + 1}. ${cell(c.name)}: ${num(share)}% (${c.total_mentions} mentions)`,
      );
    });
    lines.push("");
  }
  return lines.join("\n");
}

async function main() {
  const config = readConfig(process.env);
  const windows = weekWindows();
  const current = await fetchWindow(config, windows.current);
  const previous = await fetchWindow(config, windows.previous);
  process.stdout.write(buildMarkdown({ windows, current, previous }));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err) => {
    console.error(`weekly-summary: ${err.message}`);
    process.exitCode = 1;
  });
}
