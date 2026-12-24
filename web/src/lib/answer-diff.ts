/**
 * "What changed" on an AI answer's page (#3462): how one stored answer
 * differs from the previous stored answer to the same prompt, platform and
 * location. Plain and deterministic: no model call and no dependency, only
 * the two stored answers.
 */

import type { Citation, CompetitorMention, Sentiment } from '@/types';

// ── Text ────────────────────────────────────────────────────────────────

export type DiffSegment = { type: 'equal' | 'added' | 'removed'; text: string };

/** One paragraph (or list item) of the answer, either unchanged or with its word changes. */
export type DiffBlock =
  | { kind: 'equal'; text: string }
  | { kind: 'changed'; segments: DiffSegment[] };

/** Past this many word pairs a changed stretch is shown as replaced whole, to keep the page fast. */
const MAX_WORD_CELLS = 400_000;

/**
 * The answer's Markdown as plain lines, one per paragraph, heading or list
 * item: emphasis and link targets dropped, bullets kept as "•" and numbered
 * items as they are, so a list still reads as a list.
 */
export function answerPlainLines(markdown: string): string[] {
  return markdown
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/(\*\*|__)(.+?)\1/g, '$2')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^\s*>\s?/, '')
        .trimEnd(),
    )
    .filter((line) => line.trim() !== '' && !/^\s*([-*_]\s*){3,}$/.test(line));
}

/** Longest-common-subsequence pairing of two lists, as the indices they keep. */
function lcsPairs<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean) {
  const n = a.length;
  const m = b.length;
  const table = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * (m + 1) + j] = same(a[i], b[j])
        ? table[(i + 1) * (m + 1) + j + 1] + 1
        : Math.max(table[(i + 1) * (m + 1) + j], table[i * (m + 1) + j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[(i + 1) * (m + 1) + j] >= table[i * (m + 1) + j + 1]) i++;
    else j++;
  }
  return pairs;
}

function pushSegment(out: DiffSegment[], type: DiffSegment['type'], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.type === type) last.text += text;
  else out.push({ type, text });
}

/**
 * A word, or one punctuation mark, with the spaces after it, so the text
 * joins back as it was and "tracking" still matches "tracking.".
 */
function words(text: string): string[] {
  return text.match(/(?:[\p{L}\p{N}\p{M}][\p{L}\p{N}\p{M}'’_-]*|[^\s\p{L}\p{N}\p{M}])\s*/gu) ?? [];
}

/** How many real words (not punctuation marks) a stretch of text has. */
function wordCount(text: string): number {
  return words(text).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Word-level changes from `before` to `after`; equal text is taken from `after`. */
export function diffWords(before: string, after: string): DiffSegment[] {
  const a = words(before);
  const b = words(after);
  const same = (x: string, y: string) => x.trimEnd() === y.trimEnd();
  const out: DiffSegment[] = [];

  // The shared start and end need no table.
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && same(a[endA - 1], b[endB - 1])) {
    endA--;
    endB--;
  }
  pushSegment(out, 'equal', b.slice(0, start).join(''));

  // Removed words a[from..to). Equal words carry the new answer's spaces, so
  // when the word before them lost its space ("tracking and" → "tracking."),
  // the removed text takes the space it had, and never glues to that word.
  const removed = (from: number, to: number) => {
    let text = a.slice(from, to).join('');
    const last = out[out.length - 1];
    const gap = from > 0 ? (a[from - 1].match(/\s+$/)?.[0] ?? '') : '';
    if (text && gap && last && !/\s$/.test(last.text)) text = gap + text;
    pushSegment(out, 'removed', text);
  };

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_WORD_CELLS) {
    removed(start, endA);
    pushSegment(out, 'added', midB.join(''));
  } else {
    let i = 0;
    let j = 0;
    for (const [pi, pj] of lcsPairs(midA, midB, same)) {
      removed(start + i, start + pi);
      pushSegment(out, 'added', midB.slice(j, pj).join(''));
      pushSegment(out, 'equal', midB[pj]);
      i = pi + 1;
      j = pj + 1;
    }
    removed(start + i, endA);
    pushSegment(out, 'added', midB.slice(j).join(''));
  }

  pushSegment(out, 'equal', b.slice(endB).join(''));
  return out;
}

/**
 * The answer's text changes, paragraph by paragraph: paragraphs both answers
 * share stay whole, and each stretch of changed ones is compared word by
 * word, one old paragraph against one new where they line up.
 */
export function diffAnswerText(before: string, after: string): DiffBlock[] {
  const a = answerPlainLines(before);
  const b = answerPlainLines(after);
  const key = (line: string) => line.replace(/\s+/g, ' ').trim();
  const blocks: DiffBlock[] = [];

  const changed = (oldLines: string[], newLines: string[]) => {
    const count = Math.max(oldLines.length, newLines.length);
    for (let k = 0; k < count; k++) {
      const segments = diffWords(oldLines[k] ?? '', newLines[k] ?? '');
      if (segments.length) blocks.push({ kind: 'changed', segments });
    }
  };

  let i = 0;
  let j = 0;
  for (const [pi, pj] of lcsPairs(a, b, (x, y) => key(x) === key(y))) {
    changed(a.slice(i, pi), b.slice(j, pj));
    blocks.push({ kind: 'equal', text: b[pj] });
    i = pi + 1;
    j = pj + 1;
  }
  changed(a.slice(i), b.slice(j));
  return blocks;
}

/** How many words were added and removed. */
export function wordCounts(blocks: readonly DiffBlock[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const block of blocks) {
    if (block.kind !== 'changed') continue;
    for (const s of block.segments) {
      if (s.type === 'added') added += wordCount(s.text);
      if (s.type === 'removed') removed += wordCount(s.text);
    }
  }
  return { added, removed };
}

export type FoldedItem = DiffBlock | { kind: 'fold'; blocks: string[] };

/**
 * Long runs of unchanged paragraphs folded away, keeping `context` of them
 * next to each change so a change still reads in its place.
 */
export function foldUnchanged(blocks: readonly DiffBlock[], context = 1): FoldedItem[] {
  const out: FoldedItem[] = [];
  let k = 0;
  while (k < blocks.length) {
    const block = blocks[k];
    if (block.kind !== 'equal') {
      out.push(block);
      k++;
      continue;
    }
    let end = k;
    while (end < blocks.length && blocks[end].kind === 'equal') end++;
    const run = blocks.slice(k, end) as Array<{ kind: 'equal'; text: string }>;
    const keepHead = k === 0 ? 0 : context;
    const keepTail = end === blocks.length ? 0 : context;
    if (run.length - keepHead - keepTail >= 2) {
      out.push(...run.slice(0, keepHead));
      out.push({
        kind: 'fold',
        blocks: run.slice(keepHead, run.length - keepTail).map((b) => b.text),
      });
      out.push(...run.slice(run.length - keepTail));
    } else {
      out.push(...run);
    }
    k = end;
  }
  return out;
}

// ── Brands ──────────────────────────────────────────────────────────────

/** The fields of a stored answer the summary reads. */
export interface ComparableAnswer {
  response: string;
  citations: Citation[];
  mentionCount: number;
  mentionPosition?: number | null;
  competitorMentions?: CompetitorMention[];
  sentiment: Sentiment;
  visibilityScore: number;
}

export type BrandChange = {
  name: string;
  own: boolean;
  /** entered: named now, not before; left: named before, not now; stayed: named in both. */
  change: 'entered' | 'left' | 'stayed';
  before: number | null;
  after: number | null;
};

type Named = { key: string; name: string; own: boolean; position: number | null };

function namedBrands(answer: ComparableAnswer, brandName: string): Named[] {
  const named: Named[] = [];
  if (answer.mentionCount > 0) {
    named.push({
      key: 'own',
      name: brandName,
      own: true,
      position: answer.mentionPosition ?? null,
    });
  }
  for (const c of answer.competitorMentions ?? []) {
    if ((c.mention_count ?? 0) > 0) {
      named.push({
        key: `c:${c.competitor_id}`,
        name: c.name,
        own: false,
        position: c.mention_position ?? null,
      });
    }
  }
  return named;
}

/**
 * Your brand and the tracked competitors each answer names: which entered,
 * which left, and where the ones in both moved (1 = named first).
 */
export function brandChanges(
  before: ComparableAnswer,
  after: ComparableAnswer,
  brandName: string,
): BrandChange[] {
  const old = new Map(namedBrands(before, brandName).map((n) => [n.key, n]));
  const now = new Map(namedBrands(after, brandName).map((n) => [n.key, n]));
  const entered: BrandChange[] = [];
  const left: BrandChange[] = [];
  const stayed: BrandChange[] = [];
  for (const [key, n] of now) {
    const was = old.get(key);
    if (was)
      stayed.push({
        name: n.name,
        own: n.own,
        change: 'stayed',
        before: was.position,
        after: n.position,
      });
    else
      entered.push({
        name: n.name,
        own: n.own,
        change: 'entered',
        before: null,
        after: n.position,
      });
  }
  for (const [key, n] of old) {
    if (!now.has(key))
      left.push({ name: n.name, own: n.own, change: 'left', before: n.position, after: null });
  }
  const order = (x: BrandChange, y: BrandChange) =>
    Number(y.own) - Number(x.own) || (x.after ?? x.before ?? 99) - (y.after ?? y.before ?? 99);
  return [...entered.sort(order), ...left.sort(order), ...stayed.sort(order)];
}

// ── Sources ─────────────────────────────────────────────────────────────

/** A cited address as people read it: host without "www." and the path, without tracking tags. */
export function sourceKey(url: string): string {
  try {
    const u = new URL(url);
    for (const name of [...u.searchParams.keys()]) {
      if (/^(utm_|gclid$|fbclid$|srsltid$)/i.test(name)) u.searchParams.delete(name);
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '');
    const query = u.searchParams.toString();
    return `${host}${path}${query ? `?${query}` : ''}`;
  } catch {
    return url
      .trim()
      .replace(/^https?:\/\/(www\.)?/i, '')
      .replace(/\/+$/, '');
  }
}

export type SourceChanges = {
  added: Array<{ key: string; url: string; title: string }>;
  removed: Array<{ key: string; url: string; title: string }>;
  unchanged: Array<{ key: string; url: string; title: string }>;
};

export function sourceChanges(
  before: readonly Citation[],
  after: readonly Citation[],
): SourceChanges {
  const index = (list: readonly Citation[]) => {
    const map = new Map<string, { key: string; url: string; title: string }>();
    for (const c of list) {
      if (!c?.url) continue;
      const key = sourceKey(c.url);
      if (!map.has(key)) map.set(key, { key, url: c.url, title: c.title ?? '' });
    }
    return map;
  };
  const old = index(before);
  const now = index(after);
  return {
    added: [...now.values()].filter((s) => !old.has(s.key)),
    removed: [...old.values()].filter((s) => !now.has(s.key)),
    unchanged: [...now.values()].filter((s) => old.has(s.key)),
  };
}
