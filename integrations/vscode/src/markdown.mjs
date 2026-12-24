// Turns a Markdown or MDX file into the HTML page Site Audit's rules read.
// Front matter `title` becomes the page's <title> and, when the body has no
// H1 of its own, its H1 (static site generators print it there); front matter
// `description` becomes the meta description.
import { Marked } from "marked";

const FRONT_MATTER =
  /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

/** The text of a one-line YAML scalar, without its quotes. */
function scalar(value) {
  const text = value.trim();
  const quoted = text.match(/^(["'])(.*)\1$/);
  if (quoted)
    return quoted[1] === "'" ? quoted[2].replace(/''/g, "'") : quoted[2];
  return text.replace(/\s+#.*$/, "");
}

/**
 * Splits off a leading YAML front matter block. Only one-line `key: value`
 * pairs are read: enough for title and description.
 *
 * @param {string} source
 * @returns {{ data: Record<string, string>, body: string }}
 */
export function splitFrontMatter(source) {
  const match = source.match(FRONT_MATTER);
  if (!match) return { data: {}, body: source };
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = line.match(/^([A-Za-z_][\w-]*):[ \t]*(.*)$/);
    if (pair && pair[2].trim() !== "") data[pair[1]] = scalar(pair[2]);
  }
  return { data, body: source.slice(match[0].length) };
}

/** MDX `import` / `export` lines are code, not page text. */
function withoutMdxStatements(body) {
  return body
    .split("\n")
    .map((line) => (/^(import|export)\s/.test(line) ? "" : line))
    .join("\n");
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const marked = new Marked({ gfm: true, async: false });

/**
 * @param {string} source the Markdown file's text
 * @param {{ mdx?: boolean }} [options]
 * @returns {string} a whole HTML document
 */
export function markdownToHtml(source, { mdx = false } = {}) {
  const { data, body } = splitFrontMatter(source);
  const markdown = mdx ? withoutMdxStatements(body) : body;
  const tokens = marked.lexer(markdown);
  const hasH1 = tokens.some(
    (token) => token.type === "heading" && token.depth === 1,
  );
  const title = data.title ? escapeHtml(data.title) : "";
  const head = [
    '<meta charset="utf-8">',
    title && `<title>${title}</title>`,
    data.description &&
      `<meta name="description" content="${escapeHtml(data.description)}">`,
  ]
    .filter(Boolean)
    .join("\n");
  const h1 = title && !hasH1 ? `<h1>${title}</h1>\n` : "";
  const content = marked.parser(tokens);
  return `<!doctype html>\n<html>\n<head>\n${head}\n</head>\n<body>\n<main>\n${h1}${content}</main>\n</body>\n</html>\n`;
}
