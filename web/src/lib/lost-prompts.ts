import { PLATFORM_LABELS } from '@/config/platform-labels';
import type { Citation } from '@/types';

/**
 * Visibility › Lost this week (development plan, item 5): the prompts the
 * brand lost on an engine this week, from visibility_lost_prompts (00591).
 * A cell is a prompt on one engine; it is lost when the brand was named
 * there last week and this week it isn't ('gone'), or is named at least 2
 * places lower on average ('dropped').
 */

export type LostKind = 'gone' | 'dropped';

/** A week's answers on a cell: how many, how many named the brand, and where (1 = first). */
export interface LostSide {
  answers: number;
  mentions: number;
  /** The average place the brand was named at; null when it wasn't named. */
  position: number | null;
}

/** The live competitor that took the brand's place on a cell. */
export interface LostRival {
  competitorId: string;
  name: string;
  /** This week's answers naming it there, and last week's. */
  mentions: number;
  beforeMentions: number;
}

export interface LostCell {
  promptId: string;
  text: string;
  platform: string;
  kind: LostKind;
  before: LostSide;
  now: LostSide;
  rival: LostRival | null;
}

export interface LostPrompts {
  /** False while a rollup row read predates its newer columns (refresh_insights_daily). */
  complete: boolean;
  /** The week's last day, `YYYY-MM-DD` (the brand's latest rollup day); null with no data yet. */
  asOf: string | null;
  cells: LostCell[];
  /** Last week's lost cells, and how many of them are back this week. */
  lastWeekLost: number;
  regained: number;
}

const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const count = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

const place = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function parseSide(raw: unknown): LostSide {
  const side = obj(raw);
  return {
    answers: count(side?.answers),
    mentions: count(side?.mentions),
    position: place(side?.position),
  };
}

function parseRival(raw: unknown): LostRival | null {
  const rival = obj(raw);
  const competitorId = text(rival?.competitor_id);
  const name = text(rival?.name);
  if (!rival || !competitorId || !name) return null;
  return {
    competitorId,
    name,
    mentions: count(rival.mentions),
    beforeMentions: count(rival.before_mentions),
  };
}

function parseCell(raw: unknown): LostCell | null {
  const cell = obj(raw);
  const promptId = text(cell?.prompt_id);
  const platform = text(cell?.platform);
  const kind = cell?.kind;
  if (!cell || !promptId || !platform || (kind !== 'gone' && kind !== 'dropped')) return null;
  return {
    promptId,
    text: text(cell.text),
    platform,
    kind,
    before: parseSide(cell.before),
    now: parseSide(cell.now),
    rival: parseRival(cell.rival),
  };
}

/** visibility_lost_prompts' answer; null for no answer (no access). */
export function parseLostPrompts(raw: unknown): LostPrompts | null {
  const data = obj(raw);
  if (!data) return null;
  const asOf = text(data.as_of);
  return {
    complete: data.complete !== false,
    asOf: /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : null,
    cells: Array.isArray(data.cells)
      ? data.cells.map(parseCell).filter((c): c is LostCell => c !== null)
      : [],
    lastWeekLost: count(data.last_week_lost),
    regained: count(data.regained),
  };
}

const DAY_MS = 86_400_000;

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The two weeks compared, each its first and last day (UTC), from the week's last day. */
export function lostWeeks(asOf: string): {
  now: { from: string; to: string };
  before: { from: string; to: string };
} {
  const end = Date.parse(`${asOf}T00:00:00Z`);
  return {
    now: { from: dayOf(end - 6 * DAY_MS), to: asOf },
    before: { from: dayOf(end - 13 * DAY_MS), to: dayOf(end - 7 * DAY_MS) },
  };
}

export interface LostSummary {
  /** Lost cells (a prompt on one engine), and the prompts among them. */
  losses: number;
  prompts: number;
  /** The competitor that took the most lost cells, with how many. */
  topRival: { name: string; count: number } | null;
  /** The engine with the most lost cells. */
  topEngine: { platform: string; count: number } | null;
}

function top<T extends string>(values: T[]): { key: T; count: number } | null {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: { key: T; count: number } | null = null;
  for (const [key, n] of counts) {
    // Ties go to the first in the list (the cells come most lost first).
    if (!best || n > best.count) best = { key, count: n };
  }
  return best;
}

/** The figures above the list. */
export function summarizeLost(cells: LostCell[]): LostSummary {
  const rival = top(cells.flatMap((c) => (c.rival ? [c.rival.name] : [])));
  const engine = top(cells.map((c) => c.platform));
  return {
    losses: cells.length,
    prompts: new Set(cells.map((c) => c.promptId)).size,
    topRival: rival ? { name: rival.key, count: rival.count } : null,
    topEngine: engine ? { platform: engine.key, count: engine.count } : null,
  };
}

/** An engine's name, by the platform id answers are stored under. */
export const engineName = (platform: string): string => PLATFORM_LABELS[platform] ?? platform;

/** A row's key in the URL: the prompt and the engine. */
export const cellKey = (cell: Pick<LostCell, 'promptId' | 'platform'>): string =>
  `${cell.promptId}:${cell.platform}`;

/** The place a side shows: "#2", or null when the brand wasn't named. */
export function placeLabel(side: LostSide): string | null {
  return side.mentions > 0 && side.position !== null ? `#${Math.round(side.position)}` : null;
}

// ─── The two answers ─────────────────────────────────────────────────────────

/** One answer shown in the comparison: its passage, place and cited pages. */
export interface LostAnswer {
  id: string;
  createdAt: string;
  /** The passage around the name it is shown for, cut on whole words. */
  excerpt: string;
  /** Where the brand was named, 1 = first; null when it wasn't. */
  position: number | null;
  citations: Citation[];
}

export interface LostAnswers {
  /** Last week's newest answer naming the brand, and this week's newest. */
  before: LostAnswer | null;
  now: LostAnswer | null;
  /** The brand's names (its name and domains), for the highlight. */
  brandTerms: string[];
}

export type CitedMark = 'added' | 'removed' | 'kept';

export interface CitedPage {
  url: string;
  title: string;
  /** The page as shown: host and path, no scheme or `www.`. */
  label: string;
  mark: CitedMark;
}

/** A page's identity across answers: host without `www.`, path without its last slash; no query or hash. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '');
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function pages(citations: Citation[]): { url: string; title: string; key: string }[] {
  const seen = new Set<string>();
  const out: { url: string; title: string; key: string }[] = [];
  for (const c of citations) {
    if (!c || typeof c.url !== 'string' || !c.url) continue;
    const key = pageKey(c.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: c.url, title: typeof c.title === 'string' ? c.title : '', key });
  }
  return out;
}

/**
 * The pages each answer cites, marked against the other: a page last week's
 * answer cited and this week's doesn't is removed, one only this week's
 * cites is added, and one both cite is kept.
 */
export function citedPages(
  before: Citation[],
  now: Citation[],
): { before: CitedPage[]; now: CitedPage[] } {
  const a = pages(before);
  const b = pages(now);
  const inA = new Set(a.map((p) => p.key));
  const inB = new Set(b.map((p) => p.key));
  return {
    before: a.map((p) => ({
      url: p.url,
      title: p.title,
      label: p.key,
      mark: inB.has(p.key) ? 'kept' : 'removed',
    })),
    now: b.map((p) => ({
      url: p.url,
      title: p.title,
      label: p.key,
      mark: inA.has(p.key) ? 'kept' : 'added',
    })),
  };
}
