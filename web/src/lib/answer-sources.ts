/**
 * Google AI Mode's answers carry the page's sources inside their text: a
 * chip after a paragraph (a word joiner, then "Acme +2"), cards with a site's
 * name, a page's title and a cut snippet, and a "## Sources" list of links at
 * the end. A brand named only there was cited, not mentioned: those are its
 * citations, counted from the answer's own sources, and they counted as
 * mentions too.
 *
 * Only a text of that shape is touched, so every other answer is read as it
 * is. The server's copy (server/src/lib/answer-sources.js) must stay the same.
 */

/** The mark before a source chip. */
const CHIP_MARK = '\u2060';

/** A chip: the mark, then a short name and maybe "+2", up to the line's end. */
const CHIP = /\u2060[^\n]{0,80}$/gm;

/** The heading of the list of sources that ends the answer, and one source in it. */
const LIST_HEADING = /^#{1,6}[ \t]+Sources[ \t]*$/;
const LIST_LINK = /^[ \t]*[-*][ \t]+\[(.*)\]\(.*\)[ \t]*$/;

/** A card's site name is at most this long; a longer line is prose. */
const MAX_LABEL = 60;

/** A shorter title could be a word of the answer's own. */
const MIN_TITLE = 8;

/** A line's words, without list marks, the end of a cut snippet or its case. */
function lineKey(line: string): string {
  return line
    .replace(/\\(?=[^\p{L}\p{N}\s])/gu, '')
    .replace(/^[ \t]*[-*][ \t]+/, '')
    .replace(/^#+[ \t]*/, '')
    .replace(/[ \t]*(?:\.{3}|…)[ \t]*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const isCut = (line: string) => /(?:\.{3}|…)\s*$/.test(line);

/** A card's site name: short, plain, and not a sentence or a list's opening. */
const isLabel = (line: string) => line.trim().length <= MAX_LABEL && !/\*\*|[.:;!?]\s*$/.test(line);

/** Whether a line is a source's title, whole or cut short with "...". */
function isTitle(line: string, titles: Set<string>): boolean {
  const key = lineKey(line);
  if (key.length < MIN_TITLE) return false;
  if (titles.has(key)) return true;
  if (!isCut(line)) return false;
  for (const title of titles) if (title.startsWith(key)) return true;
  return false;
}

/** A list line that is only a site's name: how a card opens. */
const opensCard = (line: string) => /^[ \t]*[-*][ \t]+/.test(line) && isLabel(line);

/** Whether a line under a card's opening is its title: "Used cars - Acme" under "- Acme". */
function endsWithSite(line: string, site: string): boolean {
  const key = lineKey(line);
  return key.length > site.length && key.includes(site, key.length - site.length - 4);
}

/**
 * The lines without the sources' cards. A card is known by its title, one of
 * the closing list's, or by its form: a site's name as a list line, then a
 * title ending with that name or a snippet cut short. The page also repeats a
 * paragraph's links under it, each on a line of its own: those go too.
 */
function withoutCards(lines: string[], titles: Set<string>): string[] {
  const filled = lines.map((_, at) => at).filter((at) => lines[at].trim() !== '');
  const drop = new Set<number>();
  filled.forEach((at, i) => {
    if (isTitle(lines[at], titles)) {
      drop.add(at);
      // The site's name above it, which the page may write twice.
      for (let up = i - 1; up >= Math.max(0, i - 2) && isLabel(lines[filled[up]]); up -= 1) {
        drop.add(filled[up]);
      }
      // The page's words under it, cut short.
      const next = filled[i + 1];
      if (next !== undefined && isCut(lines[next])) drop.add(next);
    }
    if (!opensCard(lines[at])) return;
    const site = lineKey(lines[at]);
    let last = -1;
    for (let down = i + 1; down <= Math.min(filled.length - 1, i + 3); down += 1) {
      const line = lines[filled[down]];
      if (/^[ \t]*(?:[-*]|#)|\*\*/.test(line)) break;
      if (isCut(line) || endsWithSite(line, site)) last = down;
    }
    for (let down = i; down <= last; down += 1) drop.add(filled[down]);
  });

  const seen = new Set<string>();
  return lines.filter((line, at) => {
    if (drop.has(at)) return false;
    if (line.trim() === '') return true;
    const key = lineKey(line);
    const alone = !lines[at - 1]?.trim() && !lines[at + 1]?.trim();
    if (
      alone &&
      isLabel(line) &&
      !/^[ \t]*(?:[-*]|#|\|)/.test(line) &&
      [...seen].some((k) => k.includes(key))
    ) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** The line the closing list starts at: a "Sources" heading, only links under it. */
function sourceListStart(lines: string[]): number {
  let links = 0;
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    if (LIST_LINK.test(lines[at])) links += 1;
    else if (LIST_HEADING.test(lines[at])) return links > 0 ? at : -1;
    else if (lines[at].trim() !== '') return -1;
  }
  return -1;
}

/**
 * The answer without its sources: chips, cards and the closing list.
 */
export function withoutAnswerSources(text: string): string {
  if (!text.includes(CHIP_MARK) && !text.includes('# Sources')) return text;
  const all = text.replace(CHIP, '').split('\n');
  const start = sourceListStart(all);
  if (start < 0) return all.join('\n');
  const titles = new Set(
    all
      .slice(start)
      .map((line) => lineKey(LIST_LINK.exec(line)?.[1] ?? ''))
      .filter((title) => title.length >= MIN_TITLE),
  );
  return withoutCards(all.slice(0, start), titles).join('\n');
}
