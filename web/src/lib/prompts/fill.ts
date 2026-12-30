/**
 * The Playbook's "Fill your prompt quota" (00785, owner 2026-12-29): a
 * brand's free prompt slots split over where prompts come from, written as
 * suggestions by the API (server/src/lib/prompt-fill.js) and reviewed here
 * before any is tracked. Pure: the reads are lib/actions/prompt-fill.ts.
 */

export const FILL_SOURCES = ['catalog', 'keywords', 'own', 'gsc', 'fanout', 'follow_up'] as const;
export type FillSource = (typeof FILL_SOURCES)[number];

/** Prompts one fill writes at most, as the API's FILL_MAX. */
export const FILL_MAX = 250;
/** Slots offered where the plan has no limit (self-hosted): tracking costs its own keys. */
export const UNLIMITED_FILL = 50;

/** A source in the split: how many it gives, and the most it has (null: no end known). */
export interface FillShare {
  source: FillSource;
  count: number;
  /** tomorrow: written after the next daily run; closed: nothing to give now. */
  state: 'ready' | 'tomorrow' | 'closed';
  most: number | null;
}

export interface FillSplit {
  total: number;
  sources: FillShare[];
}

const PART_STATES = [
  'waiting',
  'writing',
  'ready',
  'tomorrow',
  'empty',
  'limit',
  'failed',
  'reviewed',
] as const;
export type FillPartState = (typeof PART_STATES)[number];

export interface FillPart {
  source: FillSource;
  want: number;
  state: FillPartState;
  /** The suggestions it wrote, until they are reviewed. */
  ids: string[];
}

export interface PromptFill {
  runId: string;
  status: 'writing' | 'ready' | 'done';
  parts: FillPart[];
}

/** A writer that hasn't moved for this long was cut off (the API's STALE_MS). */
const STALE_MS = 15 * 60 * 1000;
/** Later parts still promised this long after the fill began; the API gives up a day before. */
const LATER_MS = 5 * 24 * 3600 * 1000;

/** The stored row (prompt_fills) as the page reads it; null when it isn't one. */
export function parsePromptFill(
  row: {
    run_id: string;
    status: string;
    parts: unknown;
    created_at: string;
    updated_at: string;
  } | null,
  now = Date.now(),
): PromptFill | null {
  if (!row || !Array.isArray(row.parts)) return null;
  const cutOff = row.status === 'writing' && now - Date.parse(row.updated_at) > STALE_MS;
  const late = now - Date.parse(row.created_at) > LATER_MS;
  const parts = row.parts.flatMap((raw): FillPart[] => {
    const p = (raw ?? {}) as Partial<Record<keyof FillPart, unknown>>;
    const source = FILL_SOURCES.find((s) => s === p.source);
    const state = PART_STATES.find((s) => s === p.state);
    if (!source || !state) return [];
    const ids = Array.isArray(p.ids) ? p.ids.filter((id) => typeof id === 'string') : [];
    const stopped = cutOff && (state === 'waiting' || state === 'writing');
    return [
      {
        source,
        want: typeof p.want === 'number' ? p.want : 0,
        state: stopped
          ? ids.length
            ? 'ready'
            : 'failed'
          : state === 'tomorrow' && late
            ? 'empty'
            : state,
        ids,
      },
    ];
  });
  const status = parts.some((p) => p.ids.length > 0) ? 'ready' : 'done';
  return {
    runId: row.run_id,
    status: row.status === 'writing' && !cutOff ? 'writing' : status,
    parts,
  };
}

/** The prompts that come after the next daily run. */
export const tomorrowCount = (fill: PromptFill) =>
  fill.parts.reduce((sum, p) => sum + (p.state === 'tomorrow' ? p.want : 0), 0);

export const fillIds = (fill: PromptFill) => fill.parts.flatMap((p) => p.ids);

/** The fill without the suggestions decided on elsewhere (the Suggestions tab). */
export function openFill(fill: PromptFill, open: ReadonlySet<string>): PromptFill {
  if (fill.status === 'writing') return fill;
  const parts = fill.parts.map((p) => ({ ...p, ids: p.ids.filter((id) => open.has(id)) }));
  return { ...fill, parts, status: parts.some((p) => p.ids.length > 0) ? 'ready' : 'done' };
}

/** What the step says of the fill; null when it has nothing left to say. */
export type FillNote = { state: 'writing' | 'ready' | 'tomorrow'; count: number };

export function fillNote(fill: PromptFill | null): FillNote | null {
  if (!fill) return null;
  if (fill.status === 'writing') return { state: 'writing', count: 0 };
  const ready = fillIds(fill).length;
  if (ready > 0) return { state: 'ready', count: ready };
  const later = tomorrowCount(fill);
  return later > 0 ? { state: 'tomorrow', count: later } : null;
}

/**
 * The split with `source` moved by `by`, the total kept: the largest source
 * the person hasn't set themself (`touched`) gives or takes the difference,
 * then the others.
 */
export function changeSplit(
  sources: readonly FillShare[],
  source: FillSource,
  by: number,
  touched: ReadonlySet<FillSource>,
): FillShare[] {
  const next = sources.map((s) => ({ ...s }));
  const own = next.find((s) => s.source === source);
  if (!own) return next;
  const room = own.most === null ? Infinity : own.most - own.count;
  let left = by > 0 ? Math.min(by, room) : Math.min(-by, own.count);
  const others = next
    .filter((s) => s !== own && s.state !== 'closed')
    .sort(
      (a, b) => Number(touched.has(a.source)) - Number(touched.has(b.source)) || b.count - a.count,
    );
  for (const other of others) {
    const has =
      by > 0 ? other.count : other.most === null ? Infinity : Math.max(0, other.most - other.count);
    const moved = Math.min(left, has);
    other.count -= by > 0 ? moved : -moved;
    own.count += by > 0 ? moved : -moved;
    left -= moved;
    if (left <= 0) break;
  }
  return next;
}

/** The split once the person's own list is in: slots it doesn't fill go to keywords. */
export function withOwnList(sources: readonly FillShare[], lines: number): FillShare[] {
  const own = sources.find((s) => s.source === 'own')?.count ?? 0;
  const spare = Math.max(0, own - lines);
  return sources.map((s) =>
    s.source === 'own'
      ? { ...s, count: own - spare }
      : s.source === 'keywords'
        ? { ...s, count: s.count + spare }
        : { ...s },
  );
}
