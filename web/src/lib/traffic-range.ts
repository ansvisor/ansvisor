/**
 * The AI Traffic page's range (AT-017, spec §3.01): it opens on the last 30
 * days and remembers the member's last choice. Client-side: the presets
 * are the range control's (config/date-presets.ts). How a window is
 * bucketed is traffic-buckets.ts.
 */

import { ALL_DATE_PRESETS, type DateRangePreset } from '@/config/date-presets';
import { getDateRange } from '@/lib/date-range';

/**
 * The range a first visit opens on. Not 24 hours: Search Console is about two
 * days late, and a day of AI visits says little on most sites.
 */
export const DEFAULT_TRAFFIC_PRESET: DateRangePreset = '30d';

/** localStorage: the last range chosen, kept per browser like the app's other view settings. */
export const TRAFFIC_RANGE_KEY = 'aeo:traffic-range';

export interface TrafficRangeChoice {
  preset: DateRangePreset;
  /** A custom range's days (YYYY-MM-DD); empty for a preset. */
  from: string;
  to: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The browser's localStorage, or null where reading it throws (blocked storage). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The remembered range, or the default. Anything unreadable — no storage
 * (private mode), a value from an older shape, a preset that no longer
 * exists — falls back to the default rather than throwing.
 */
export function readTrafficRange(
  storage: Pick<Storage, 'getItem'> | null | undefined,
): TrafficRangeChoice {
  const fallback = { preset: DEFAULT_TRAFFIC_PRESET, from: '', to: '' };
  try {
    const raw = storage?.getItem(TRAFFIC_RANGE_KEY);
    if (!raw) return fallback;
    const value = JSON.parse(raw) as Partial<TrafficRangeChoice>;
    if (!ALL_DATE_PRESETS.includes(value.preset as DateRangePreset)) return fallback;
    const day = (d: unknown) => (typeof d === 'string' && DAY.test(d) ? d : '');
    return value.preset === 'custom'
      ? { preset: 'custom', from: day(value.from), to: day(value.to) }
      : { preset: value.preset as DateRangePreset, from: '', to: '' };
  } catch {
    return fallback;
  }
}

export function writeTrafficRange(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  choice: TrafficRangeChoice,
): void {
  try {
    storage?.setItem(
      TRAFFIC_RANGE_KEY,
      JSON.stringify(
        choice.preset === 'custom' ? choice : { preset: choice.preset, from: '', to: '' },
      ),
    );
  } catch {
    // Storage full or blocked: the page still works, it just won't remember.
  }
}

/**
 * The window the page's reads take for a range. A 7, 30 or 90-day preset is
 * that many whole UTC days, today included, as everywhere else in the app
 * (date-range.ts): Google Analytics is stored by whole days, so a window that
 * opened mid-day gave revenue its first day and left the visits without it.
 * The 24 hours roll, and a custom range is its days.
 */
export function trafficWindow(
  preset: DateRangePreset,
  custom: { from: string; to: string },
  now: Date = new Date(),
): { dateFrom?: string; dateTo?: string } {
  if (preset === 'all') return {};
  if (preset === 'custom') {
    return {
      dateFrom: custom.from || undefined,
      dateTo: custom.to ? `${custom.to}T23:59:59.999Z` : undefined,
    };
  }
  return { dateFrom: getDateRange(preset, custom, now).dateFrom };
}

const DAY_MS = 86_400_000;

/**
 * The window just before [from, to], as long. One that opens on a UTC
 * midnight moves back by its number of days, so the two share no day and end
 * at the same time of day: a day still running is compared with as much of
 * the day it replaces.
 */
export function previousTrafficWindow(from: string, to: string): { from: string; to: string } {
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (start % DAY_MS !== 0 || end <= start) {
    return { from: new Date(start - (end - start)).toISOString(), to: from };
  }
  const span = (Math.floor(end / DAY_MS) - start / DAY_MS + 1) * DAY_MS;
  return {
    from: new Date(start - span).toISOString(),
    to: new Date(end - span).toISOString(),
  };
}
