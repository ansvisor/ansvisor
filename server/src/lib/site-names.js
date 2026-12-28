/**
 * A brand named after its site ("acme.com") that answers call by its first
 * part: "Acme, Globex and Initech are the best places to look". Counted on
 * the full name alone, those answers showed no mention.
 *
 * The first part is often an everyday word, so on its own it isn't enough: it
 * counts only written with a capital (or holding a digit), and only
 *   - as the text of a link to the brand's own site,
 *   - in a list with another site or a tracked name ("Acme, Globex and ..."),
 *   - as the name a list line, heading or table cell opens with
 *     ("**Acme:** the widest choice"),
 *   - or as the start of a page's name ("Acme Istanbul Flats"), beside another
 *     site's or, in an answer that also gives the site's address, as a link's
 *     text: Google AI Mode writes one on a line of its own, mid-sentence.
 * Anywhere else it is left as a word.
 */

const SITE_NAME = /^([\p{L}\p{N}][\p{L}\p{N}-]{2,})(?:\.[a-z]{2,}){1,2}$/iu;

/** Words that join the last name of a list, in the languages answers come in. */
const AND = 've|veya|ya da|and|or|und|oder|et|ou|y|o|e|en|of|i|lub';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What follows the site in a page's name: " Istanbul 3+1 Flats". Written in capitals, as titles are. */
const PAGE = "(?:[ \\t]+[\\p{Lu}\\p{N}][\\p{L}\\p{N}+&'’-]*){1,7}";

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

/** Compiled patterns by their source: compiling one costs more than reading an answer with it. */
const compiled = new Map();
const MAX_COMPILED = 2000;

function patternOf(source) {
  let regex = compiled.get(source);
  if (!regex) {
    if (compiled.size >= MAX_COMPILED) compiled.clear();
    regex = new RegExp(source, 'gmu');
    compiled.set(source, regex);
  }
  return regex;
}

/** Whether the text holds the entity's site address, in a link or written out. */
export function givesAddress(text, { names, domains = [] }) {
  const lower = text.toLowerCase();
  return [...names.filter(siteStem), ...domains]
    .map((site) =>
      String(site ?? '')
        .trim()
        .toLowerCase()
        .replace(/^www\./, ''),
    )
    .some((site) => site !== '' && lower.includes(site));
}

/**
 * Where the first part of the entity's site name stands for the entity, as
 * [start, end) ranges in the text as given (markdown and all), in order.
 *
 * @param {string} text
 * @param {{ names: string[], domains?: string[] }} entity
 * @param {string[]} [others] - the other tracked names a list may hold
 * @param {{ cited?: boolean }} [answer] - `cited`: the whole answer, its sources
 *   included, gives the site's address; read from the text when left out
 */
export function siteNameRanges(
  text,
  { names, domains = [] },
  others = [],
  { cited = givesAddress(text, { names, domains }) } = {},
) {
  const stems = [...new Set(names.map(siteStem).filter(Boolean).flatMap(spellings))];
  // Most answers don't hold the name at all: the patterns below are slow, and
  // counting an answer runs on the thread that serves every request.
  if (!stems.some((stem) => text.includes(stem))) return [];
  // Looked for first, so what must come before it is only read where it stands.
  const here = `(?=${stems.map(escape).join('|')})`;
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
    `${here}${word}(?=${close}${join}${mark}${name})`,
    `${here}(?<=(?<![\\p{L}\\p{N}_])${name}${close}${join}${mark})${word}`,
    // "Acme Istanbul Flats, Globex Istanbul", "Globex Istanbul and Acme Istanbul Flats"
    `${here}${word}(?=${PAGE}${close}${join}${mark}${name})`,
    `${here}(?<=(?<![\\p{L}\\p{N}_])${name}${PAGE}${close}${join}${mark})${word}(?=${PAGE})`,
    // "- **Acme:** ...", "## 2. Acme", "| Acme | ..."
    `${here}(?<=^[ \\t]*(?:(?:[-*+]|#{1,6}|\\d{1,2}[.)])[ \\t]+){1,2}${mark})${word}(?=${close}[ \\t]*(?:[:(–—-]|\\.?${close}[ \\t]*$|\\.\\*\\*))`,
    `${here}(?<=\\|[ \\t]*${mark})${word}(?=${close}[ \\t]*\\|)`,
  ];
  if (cited) {
    // "To filter them, use\nAcme Istanbul Flats\n and the map."
    patterns.push(
      `${here}(?<=^[ \\t]*(?:[-*+][ \\t]+)?)${word}(?=${PAGE}[ \\t]*\\n(?:[ \\t]+\\p{Ll}|[ \\t]*[,;.)]))`,
    );
  }
  // "[Acme – homes to rent](https://www.acme.com/rent)"
  const sites = domains.map((d) => String(d ?? '').replace(/^www\./i, '')).filter(Boolean);
  if (sites.length > 0) {
    patterns.push(
      `${here}(?<=\\[[*_]{0,2})${word}(?=[^\\]\\n]*\\]\\(https?://(?:[a-z0-9-]+\\.)*(?:${sites.map(escape).join('|')})(?:[/?#)]))`,
    );
  }
  const found = new Map();
  for (const pattern of patterns) {
    for (const match of text.matchAll(patternOf(pattern))) {
      found.set(match.index, [match.index, match.index + match[0].length]);
    }
  }
  return [...found.values()].sort((a, b) => a[0] - b[0]);
}
