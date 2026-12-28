/**
 * A brand named after its site ("acme.com") that answers call by its first
 * part: "Acme, Globex and Initech are the best places to look". Counted on
 * the full name alone, those answers showed no mention.
 *
 * The first part is often an everyday word, so on its own it isn't enough: it
 * counts only written with a capital (or holding a digit), and only
 *   - as the text of a link to the brand's own site,
 *   - in a list with another site or a tracked name ("Acme, Globex and ..."),
 *   - or as the name a list line, heading or table cell opens with
 *     ("**Acme:** the widest choice").
 * Anywhere else it is left as a word.
 */

const SITE_NAME = /^([\p{L}\p{N}][\p{L}\p{N}-]{2,})(?:\.[a-z]{2,}){1,2}$/iu;

/** Words that join the last name of a list, in the languages answers come in. */
const AND = 've|veya|ya da|and|or|und|oder|et|ou|y|o|e|en|of|i|lub';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The first part of a site's name, or null for any other name. */
export function siteStem(name) {
  return SITE_NAME.exec(String(name ?? '').trim())?.[1] ?? null;
}

/** The ways a site's first part is written as a name: "Acme", "ACME" (Turkish "İ" too). */
function spellings(stem) {
  if (/\p{N}/u.test(stem)) return [stem, stem.toUpperCase()];
  const rest = stem.slice(1).toLowerCase();
  return [
    stem[0].toUpperCase() + rest,
    stem[0].toLocaleUpperCase('tr') + rest,
    stem.toUpperCase(),
    stem.toLocaleUpperCase('tr'),
  ];
}

/**
 * Where the first part of the entity's site name stands for the entity, as
 * [start, end) ranges in the text as given (markdown and all), in order.
 *
 * @param {string} text
 * @param {{ names: string[], domains?: string[] }} entity
 * @param {string[]} [others] - the other tracked names a list may hold
 */
export function siteNameRanges(text, { names, domains = [] }, others = []) {
  const stems = [...new Set(names.map(siteStem).filter(Boolean).flatMap(spellings))];
  if (stems.length === 0) return [];
  const word = `(?<![\\p{L}\\p{N}_.@/-])(?:${stems.map(escape).join('|')})(?![\\p{L}\\p{N}_-]|\\.\\p{L})`;
  // Another name in the same list: a site's address, or a tracked name, also
  // by its own first part.
  const known = [...others, ...others.map(siteStem).filter(Boolean).flatMap(spellings)]
    .filter((name) => String(name ?? '').trim().length > 1)
    .map(escape);
  const name = `(?:${[...known, '[\\p{L}\\p{N}-]+\\.(?:com|net|org)(?:\\.[a-z]{2})?'].join('|')})(?![\\p{L}\\p{N}_])`;
  const mark = '[*_\\[]{0,3}';
  const close = '(?:\\]\\([^)\\s]*\\))?[*_]{0,2}';
  // A single line break is a space in markdown.
  const gap = '[ \\t]*\\n?[ \\t]*';
  const join = `(?:${gap}[,/&|]${gap}(?:(?:${AND})[ \\t]+)?|[ \\t\\n][ \\t]*(?:${AND})[ \\t]*[ \\t\\n])`;
  const patterns = [
    // "Acme, Globex", "Globex and Acme"
    `${word}(?=${close}${join}${mark}${name})`,
    `(?<=(?<![\\p{L}\\p{N}_])${name}${close}${join}${mark})${word}`,
    // "- **Acme:** ...", "## 2. Acme", "| Acme | ..."
    `(?<=^[ \\t]*(?:(?:[-*+]|#{1,6}|\\d{1,2}[.)])[ \\t]+){1,2}${mark})${word}(?=${close}[ \\t]*(?:[:(–—-]|\\.?${close}[ \\t]*$|\\.\\*\\*))`,
    `(?<=\\|[ \\t]*${mark})${word}(?=${close}[ \\t]*\\|)`,
  ];
  // "[Acme – homes to rent](https://www.acme.com/rent)"
  const sites = domains.map((d) => String(d ?? '').replace(/^www\./i, '')).filter(Boolean);
  if (sites.length > 0) {
    patterns.push(
      `(?<=\\[[*_]{0,2})${word}(?=[^\\]\\n]*\\]\\(https?://(?:[a-z0-9-]+\\.)*(?:${sites.map(escape).join('|')})(?:[/?#)]))`,
    );
  }
  const found = new Map();
  for (const pattern of patterns) {
    for (const match of text.matchAll(new RegExp(pattern, 'gmu'))) {
      found.set(match.index, [match.index, match.index + match[0].length]);
    }
  }
  return [...found.values()].sort((a, b) => a[0] - b[0]);
}
