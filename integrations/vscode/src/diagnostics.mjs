// Maps an audit report to editor diagnostics: one per check that does not
// pass, on the line of the element the finding is about when it names one,
// else on the first line. Pure, so it is tested without VS Code.

/**
 * Checks about the whole site rather than the file (robots.txt, llms.txt,
 * the live protocol). A local file can't fix them, so they are not shown,
 * though they count in the score as they do in `ansvisor-audit <file>`.
 */
export const SITE_LEVEL_KEYS = new Set([
  "ai-bot-access",
  "llms-txt-presence",
  "https",
]);

/** The first sentence of a check's fix, the one line the editor shows. */
export function firstSentence(text) {
  const match = String(text ?? "").match(
    /^.*?(?<!\b(?:e\.g|i\.e))[.!?](?=\s|$)/s,
  );
  return (match ? match[0] : String(text ?? "")).replace(/\s+/g, " ").trim();
}

const HEAD = { html: /<head\b/i };
const TITLE = { html: /<title\b/i, markdown: /^title:/ };
const H1 = { html: /<h1\b/i, markdown: /^ {0,3}#(?!#)\s/ };
const JSON_LD = { html: /application\/ld\+json/i };

/** Where each check's element is in the source, by format, tried in order. */
const PATTERNS = {
  "title-tag": [TITLE],
  "h1-quality": [H1, TITLE],
  "alt-text": [{ html: /<img\b(?![^>]*\balt\s*=)/i }, { html: /<img\b/i }],
  "json-ld-presence": [HEAD],
  "json-ld-validity": [JSON_LD],
  "json-ld-relevance": [JSON_LD],
  "faq-schema": [JSON_LD],
  "product-structured-data": [JSON_LD],
  "organization-same-as": [JSON_LD],
  "article-attribution": [JSON_LD],
  "breadcrumb-structured-data": [JSON_LD],
  "date-markup": [JSON_LD],
  "open-graph": [{ html: /property\s*=\s*["']?og:/i }, HEAD],
  "twitter-card": [{ html: /name\s*=\s*["']?twitter:/i }, HEAD],
  canonical: [{ html: /rel\s*=\s*["']?canonical/i }, HEAD],
  viewport: [{ html: /name\s*=\s*["']?viewport/i }, HEAD],
  "meta-description": [
    { html: /name\s*=\s*["']?description/i, markdown: /^description:/ },
    HEAD,
  ],
  hreflang: [{ html: /hreflang/i }, HEAD],
};

/** For stale-year: the field the year was found in, as a pattern. */
const FIELD_PATTERNS = {
  title: TITLE,
  H1,
  "og:title": { html: /og:title/i, markdown: /^title:/ },
};

/**
 * What a finding points at: headings and phrases named in its evidence, and
 * the patterns of the element the check is about.
 *
 * @param {{ key: string, evidence?: any }} signal
 * @returns {Array<{ heading: string } | { text: string } | { pattern: Record<string, RegExp> }>}
 */
export function anchorsOf(signal) {
  const evidence = signal.evidence ?? {};
  const anchors = [];
  const heading = (value) => {
    if (typeof value === "string" && value.trim())
      anchors.push({ heading: value.trim() });
  };
  heading(evidence.heading);
  for (const item of Array.isArray(evidence.missing) ? evidence.missing : [])
    heading(item?.heading);
  heading(evidence.shortest?.heading);
  for (const item of Array.isArray(evidence.top) ? evidence.top : [])
    if (typeof item?.phrase === "string") anchors.push({ text: item.phrase });
  if (signal.key === "stale-year") {
    for (const field of Array.isArray(evidence.fields) ? evidence.fields : [])
      if (FIELD_PATTERNS[field])
        anchors.push({ pattern: FIELD_PATTERNS[field] });
    if (evidence.year) anchors.push({ text: String(evidence.year) });
  }
  for (const pattern of PATTERNS[signal.key] ?? []) anchors.push({ pattern });
  return anchors;
}

const squash = (text) => text.replace(/\s+/g, " ").toLowerCase();

const isHeadingLine = {
  html: (line) => /<h[1-6]\b/i.test(line),
  markdown: (line) => /^ {0,3}#{1,6}\s/.test(line) || /<h[1-6]\b/i.test(line),
};

function lineOf(lines, anchor, format) {
  if ("pattern" in anchor) {
    // Markdown may hold raw HTML, so its HTML patterns apply too.
    const patterns = [
      anchor.pattern[format],
      format === "markdown" && anchor.pattern.html,
    ];
    for (const pattern of patterns.filter(Boolean)) {
      const line = lines.findIndex((text) => pattern.test(text));
      if (line !== -1) return line;
    }
    return -1;
  }
  const needle = squash("heading" in anchor ? anchor.heading : anchor.text);
  const found = (test) =>
    lines.findIndex((line) => test(line) && squash(line).includes(needle));
  if ("heading" in anchor) {
    const onHeading = found(isHeadingLine[format]);
    if (onHeading !== -1) return onHeading;
  }
  return found(() => true);
}

/**
 * The 0-based line of the first anchor found in the source, or 0.
 *
 * @param {string} source
 * @param {ReturnType<typeof anchorsOf>} anchors
 * @param {'html' | 'markdown'} format
 */
export function findLine(source, anchors, format) {
  const lines = source.split("\n");
  for (const anchor of anchors) {
    const line = lineOf(lines, anchor, format);
    if (line !== -1) return line;
  }
  return 0;
}

/**
 * @typedef {object} Finding
 * @property {string} key the check's stable key, the diagnostic's code
 * @property {number} line 0-based
 * @property {'warning' | 'information'} severity fail is a warning, warn (partly met) information
 * @property {string} message the check's name and its one-line fix
 */

/**
 * @param {{ signals: Array<{ key: string, label: string, status: string, evidence?: any }> }} report
 *   what auditHtml returns
 * @param {{ source: string, format: 'html' | 'markdown', fixes: Record<string, { howToFix?: string }> }} options
 *   fixes: the rubric's signals by key
 * @returns {Finding[]}
 */
export function toFindings(report, { source, format, fixes }) {
  const findings = [];
  for (const signal of report.signals) {
    if (signal.status !== "fail" && signal.status !== "warn") continue;
    if (SITE_LEVEL_KEYS.has(signal.key)) continue;
    const fix = firstSentence(fixes[signal.key]?.howToFix);
    findings.push({
      key: signal.key,
      line: findLine(source, anchorsOf(signal), format),
      severity: signal.status === "fail" ? "warning" : "information",
      message: fix ? `${signal.label}: ${fix}` : signal.label,
    });
  }
  return findings;
}

/** The score out of 100 for the status bar, or null when nothing was scored. */
export function scoreOutOf100(report) {
  return typeof report.totalScore === "number"
    ? Math.round(report.totalScore * 100)
    : null;
}
