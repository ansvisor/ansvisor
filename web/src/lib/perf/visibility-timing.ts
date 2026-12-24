import type { VisibilityRead } from '@/lib/visibility-reads';
import { isSlow, type ReadCache, type ReadTiming } from './read-timing';

/**
 * The Visibility reads' timing log (/api/visibility/read): one structured line
 * per read, naming the tab it serves, the date range, the brand and how long
 * each section took. No prompt texts, domains or member details: the brand id
 * is the only identifier.
 *
 * Every slow or failed read is logged, as a warning. The rest are sampled
 * (FAST_SAMPLE_RATE) at info: opening a tab sends five to fifteen reads, so
 * logging every fast one would bury the slow ones and grow the logs for
 * little; a tenth is enough for a baseline per tab and range. `sample` on
 * each line says the rate it was kept at, so counts can be scaled back up.
 */

export const FAST_SAMPLE_RATE = 0.1;

export type VisibilityView = 'overview' | 'mentions' | 'citations' | 'product' | 'shared';

const VIEW_BY_PREFIX: [string, VisibilityView][] = [
  ['insights', 'overview'],
  ['mentions', 'mentions'],
  ['citation', 'citations'],
  ['hasCitations', 'citations'],
  ['shopping', 'product'],
];

/** The tab a read serves; the filters, prompts, topics and run line are shared by them. */
export function visibilityView(read: VisibilityRead): VisibilityView {
  return VIEW_BY_PREFIX.find(([prefix]) => read.startsWith(prefix))?.[1] ?? 'shared';
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from `from` to `to` (or now); `inclusive` counts both ends, as day windows do. */
function spanDays(from: unknown, to: unknown, inclusive = false): string | null {
  const start = typeof from === 'string' ? Date.parse(from) : NaN;
  if (Number.isNaN(start)) return null;
  const end = typeof to === 'string' && !Number.isNaN(Date.parse(to)) ? Date.parse(to) : Date.now();
  const days = Math.round((end - start) / DAY_MS) + (inclusive ? 1 : 0);
  return `${Math.max(1, days)}d`;
}

/**
 * The read's date range, from its filters (the argument after the brand):
 * a preset as the tab names it (24h, 7d, 30d, all), else the span in days.
 * Null when the read takes no range.
 */
export function visibilityRange(args: unknown[]): string | null {
  const opts = args[0];
  if (!opts || typeof opts !== 'object') return null;
  const o = opts as Record<string, unknown>;
  if (typeof o.datePreset === 'string') {
    return /^[a-z0-9]{1,12}$/i.test(o.datePreset) ? o.datePreset : 'custom';
  }
  if (o.anchor24h === true) return '24h';
  const days = o.days as { dayFrom?: unknown; dayTo?: unknown } | undefined;
  if (days && typeof days === 'object') {
    if (!days.dayFrom) return 'all';
    return spanDays(days.dayFrom, days.dayTo, true);
  }
  const span = spanDays(o.dateFrom ?? o.from, o.dateTo ?? o.to);
  if (span) return span;
  return 'dateFrom' in o || 'from' in o || 'days' in o ? 'all' : null;
}

export interface VisibilityTimingLine {
  view: VisibilityView;
  read: VisibilityRead;
  range: string | null;
  brandId: string;
  status: number;
  totalMs: number;
  sections: Record<string, number>;
  failed: string[];
  /** The result cache's outcome (lib/visibility-cache); null when the read doesn't use it. */
  cache: ReadCache['status'] | null;
  /** Why the cache was skipped, and the payload's sizes when it was computed for the cache. */
  cacheReason?: string;
  jsonBytes?: number;
  storedBytes?: number;
  slow: boolean;
  sample: number;
}

/** Log one read's timing, as the module comment says. Never throws. */
export function logVisibilityTiming(
  entry: {
    read: VisibilityRead;
    args: unknown[];
    brandId: string;
    status: number;
    totalMs: number;
    timing: ReadTiming;
  },
  random: () => number = Math.random,
): VisibilityTimingLine | null {
  try {
    const totalMs = Math.round(entry.totalMs);
    const slow = isSlow(totalMs, entry.timing.sections);
    const keep = slow || entry.status >= 400 || entry.timing.failed.length > 0;
    if (!keep && random() >= FAST_SAMPLE_RATE) return null;
    const line: VisibilityTimingLine = {
      view: visibilityView(entry.read),
      read: entry.read,
      range: visibilityRange(entry.args),
      brandId: entry.brandId,
      status: entry.status,
      totalMs,
      sections: entry.timing.sections,
      failed: entry.timing.failed,
      cache: entry.timing.cache?.status ?? null,
      ...(entry.timing.cache?.reason ? { cacheReason: entry.timing.cache.reason } : {}),
      ...(entry.timing.cache?.jsonBytes !== undefined
        ? { jsonBytes: entry.timing.cache.jsonBytes }
        : {}),
      ...(entry.timing.cache?.storedBytes !== undefined
        ? { storedBytes: entry.timing.cache.storedBytes }
        : {}),
      slow,
      sample: keep ? 1 : FAST_SAMPLE_RATE,
    };
    const text = JSON.stringify(line);
    if (keep) console.warn('[visibility/timing]', text);
    else console.info('[visibility/timing]', text);
    return line;
  } catch {
    return null;
  }
}
