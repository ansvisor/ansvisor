// Checks one open file: Markdown is rendered to HTML first, then Site
// Audit's offline rules run on it through packages/audit. No request leaves
// the machine.
import { auditHtml } from "../../../packages/audit/index.js";
import { signalsByKey } from "../../../server/src/lib/audit/rubric.js";
import { scoreOutOf100, toFindings } from "./diagnostics.mjs";
import { markdownToHtml } from "./markdown.mjs";

/** The address files are checked under when no site URL is set, as in the CLI. */
export const DEFAULT_SITE_URL = "https://example.invalid/";

/**
 * Which kind of file the editor has open, or null when it isn't one we check.
 *
 * @param {string} languageId
 * @param {string} fileName
 * @returns {'html' | 'markdown' | 'mdx' | null}
 */
export function formatOf(languageId, fileName) {
  const name = fileName.toLowerCase();
  if (name.endsWith(".mdx") || languageId === "mdx") return "mdx";
  if (languageId === "markdown" || /\.(md|markdown)$/.test(name))
    return "markdown";
  if (languageId === "html" || /\.html?$/.test(name)) return "html";
  return null;
}

/**
 * The page's address: the file's path in the workspace under the site URL.
 * Only its host and protocol matter to the checks (which links are internal).
 *
 * @param {string | undefined} siteUrl
 * @param {string} relativePath with forward slashes
 */
export function pageUrl(siteUrl, relativePath) {
  let base;
  try {
    base = new URL(siteUrl || DEFAULT_SITE_URL);
    if (!["http:", "https:"].includes(base.protocol))
      throw new TypeError("protocol");
  } catch {
    base = new URL(DEFAULT_SITE_URL);
  }
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const path = relativePath
    .replace(/^\/+/, "")
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return new URL(path, base).href;
}

/**
 * @param {{ text: string, format: 'html' | 'markdown' | 'mdx', url: string }} file
 * @returns {Promise<{ score: number | null, findings: import('./diagnostics.mjs').Finding[] }>}
 */
export async function checkDocument({ text, format, url }) {
  const html =
    format === "html" ? text : markdownToHtml(text, { mdx: format === "mdx" });
  const report = await auditHtml({ url, html });
  return {
    score: scoreOutOf100(report),
    findings: toFindings(report, {
      source: text,
      format: format === "html" ? "html" : "markdown",
      fixes: signalsByKey,
    }),
  };
}
