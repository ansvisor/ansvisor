import { withoutAnswerSources } from '@/lib/answer-sources';
import { cleanAnswerText } from '@/lib/answer-text';

/**
 * Finding a brand's or competitor's name in an AI answer the way tracking
 * counts it (server/src/lib/response-parser.js — keep the two in sync): a
 * case-insensitive whole word, with a Unicode boundary only on a side where
 * the name ends in a letter or number of a space-separated script, in the
 * answer as its reader sees it (ChatGPT's entity tags read as their names,
 * links as their labels, bare URLs dropped, Google AI Mode's sources left out).
 */

const WORD_CHAR = /[\p{L}\p{N}_]/u;
// Scripts written without spaces between words, and Korean, whose particles
// attach to the noun: a name there is always flanked by other letters.
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Underscores beside a name are emphasis ("_Acme_") unless a letter or number
// stands beyond them ("my_acme", "acme_tools").
function namePattern(term: string): string {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const needsBoundary = (ch: string) => WORD_CHAR.test(ch) && !UNSPACED_SCRIPT.test(ch);
  const chars = [...term];
  const before = needsBoundary(chars[0]) ? '(?<![\\p{L}\\p{N}]_*)' : '';
  const after = needsBoundary(chars[chars.length - 1]) ? '(?!_*[\\p{L}\\p{N}])' : '';
  return `${before}${escaped}${after}`;
}

/** One regex for several names, the longest first so "Acme Coffee" wins over "Acme". */
function namesRegex(terms: string[]): RegExp | null {
  const unique = [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  return unique.length > 0 ? new RegExp(unique.map(namePattern).join('|'), 'giu') : null;
}

/**
 * A site's name by its first part, "Acme" for "acme.com", as tracking counts
 * it (server/src/lib/site-names.js, which also decides whether it counts):
 * only for quoting, and marking the name in, an answer that names the brand no
 * other way.
 */
function siteStemRegex(terms: string[]): RegExp | null {
  const stems = terms
    .map((t) => /^([\p{L}\p{N}][\p{L}\p{N}-]{2,})(?:\.[a-z]{2,}){1,2}$/iu.exec(t.trim())?.[1])
    .filter((stem): stem is string => !!stem)
    .map((stem) => stem[0].toUpperCase() + stem.slice(1).toLowerCase());
  return stems.length > 0 ? new RegExp([...new Set(stems)].map(namePattern).join('|'), 'gu') : null;
}

/** Whether a text names one of the terms, as tracking finds a name. */
export function namesAny(text: string, terms: string[]): boolean {
  return namesRegex(terms)?.test(text) ?? false;
}

/**
 * "[label](https://…)" → "label"; bare URLs dropped; numbered source marks
 * ("[1]", "[[1]](https://…)", "[2](https://…)") dropped with the space before.
 */
function stripUrls(text: string): string {
  return text
    .replace(/[ \t]*\[\[?\d+\]?\](?:\([^)]*\))?/g, '')
    .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s)>\]]+/g, '');
}

/** A table's line under its header: "| :--- | ---: |". */
const TABLE_RULE = /^[ \t]*\|?(?:[ \t]*:?-{2,}:?[ \t]*\|)+[ \t]*(?::?-{2,}:?[ \t]*)?$/;

/**
 * A markdown table read as prose: its rule lines dropped and each row's cells
 * joined, "| 7 | Acme | Tracking |" → "7 · Acme · Tracking.", so a quote from
 * a table reads as words rather than pipes.
 */
function tablesAsProse(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      if (!/^[ \t]*\|.*\|[ \t]*$/.test(line)) return line;
      if (TABLE_RULE.test(line)) return '';
      const cells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean);
      if (cells.length === 0) return '';
      const row = cells.join(' · ');
      return /[.!?:;]$/.test(row) ? row : `${row}.`;
    })
    .join('\n');
}

/**
 * The answer as plain prose for a quote: names matched as tracking does, and
 * markdown's own marks dropped (headings, quote and bullet marks at a line
 * start, bold, code, tables' pipes and rules), whitespace collapsed. "#1
 * pick" or "A > B" stay.
 */
export function answerProse(response: string): string {
  return tablesAsProse(
    stripUrls(withoutAnswerSources(cleanAnswerText(response))).replace(
      /^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+)/gm,
      '',
    ),
  )
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** About this many characters of context each side of the name. */
const EXCERPT_RADIUS = 110;

/**
 * The passage around the brand's first mention in an answer (spec §7,
 * "Mention context"), cut on whole words with "…" where it was cut. Falls back
 * to the answer's opening when no name matches (a rename since the answer).
 */
export function mentionExcerpt(response: string, brandTerms: string[]): string {
  const prose = answerProse(response);
  const match = namesRegex(brandTerms)?.exec(prose) ?? siteStemRegex(brandTerms)?.exec(prose);
  if (!match) return cut(prose, 0, EXCERPT_RADIUS * 2);
  return cut(prose, match.index - EXCERPT_RADIUS, match.index + match[0].length + EXCERPT_RADIUS);
}

function cut(text: string, from: number, to: number): string {
  let start = Math.max(0, from);
  let end = Math.min(text.length, to);
  // Move inward to the nearest space so no word is cut.
  if (start > 0) {
    const space = text.indexOf(' ', start);
    start = space === -1 || space >= end ? start : space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    end = space > start ? space : end;
  }
  const body = text.slice(start, end).trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

export type MentionKind = 'brand' | 'competitor';

export interface TextSegment {
  text: string;
  /** Set on a name: the brand's or a competitor's. */
  kind?: MentionKind;
}

/**
 * A text split around the names in it, for highlighting: the brand's names
 * and the competitors'. The longer name wins where two overlap, and a name
 * on both lists counts as the brand's. A text that names a brand called
 * after its site no other way has the site's first part marked ("Acme").
 */
export function highlightSegments(
  text: string,
  names: { brand: string[]; competitors: string[] },
): TextSegment[] {
  return nameSegmenter(names, { stems: !namesAny(text, names.brand) })(text);
}

/**
 * highlightSegments with its pattern built once, for splitting many texts
 * by the same names (every text node of a long answer). `stems` also marks a
 * site's name by its first part, for an answer that names the brand no other
 * way.
 */
export function nameSegmenter(
  names: { brand: string[]; competitors: string[] },
  { stems = false }: { stems?: boolean } = {},
): (text: string) => TextSegment[] {
  const brand = new Set(names.brand.map((n) => n.trim().toLowerCase()).filter(Boolean));
  const regex = namesRegex([...names.brand, ...names.competitors]);
  const stem = stems ? siteStemRegex(names.brand) : null;
  const split = (
    text: string,
    pattern: RegExp | null,
    kindOf: (name: string) => MentionKind,
  ): TextSegment[] => {
    if (!pattern || !text) return text ? [{ text }] : [];
    const segments: TextSegment[] = [];
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      const at = match.index ?? 0;
      if (at > last) segments.push({ text: text.slice(last, at) });
      segments.push({ text: match[0], kind: kindOf(match[0]) });
      last = at + match[0].length;
    }
    if (last < text.length) segments.push({ text: text.slice(last) });
    return segments;
  };
  return (text) => {
    const named = split(text, regex, (name) =>
      brand.has(name.toLowerCase()) ? 'brand' : 'competitor',
    );
    if (!stem) return named;
    return named.flatMap((part) => (part.kind ? [part] : split(part.text, stem, () => 'brand')));
  };
}
