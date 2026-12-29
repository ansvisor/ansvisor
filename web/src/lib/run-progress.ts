import { z } from 'zod';
import { platformLabel } from '@/config/platform-labels';
import type { PlatformFill } from '@/lib/first-run-fill';

/**
 * A full run's answers while it goes on (00775): how many are in of those
 * due, per platform, and which platforms are in for the rows a page shows.
 * Read by Tracked Prompts (the strip and the Today column) and Data health.
 */
export interface RunProgress {
  platforms: PlatformFill[];
  /** The prompts the run asks, and those with at least one answer in. */
  prompts: number;
  answered: number;
  /** By prompt: the platforms it's asked on, and those that are in. */
  rows: Record<string, RunRow>;
}

export interface RunRow {
  due: string[];
  in: string[];
}

/** The rows one read asks about, at most: a table page's. */
export const RUN_ROWS_MAX = 1_000;

const shape = z.object({
  platforms: z.array(z.object({ id: z.string(), total: z.number(), done: z.number() })),
  prompts: z.number(),
  answered: z.number(),
  rows: z.record(z.string(), z.object({ due: z.array(z.string()), in: z.array(z.string()) })),
});

/** tracking_run_progress's answer; null when it asks nothing. */
export function parseRunProgress(data: unknown): RunProgress | null {
  const { platforms, ...rest } = shape.parse(data);
  if (rest.prompts === 0) return null;
  return { ...rest, platforms: platforms.map((p) => ({ ...p, label: platformLabel(p.id) })) };
}

/** Every platform of the row is in. */
export function rowDone(row: RunRow | undefined): boolean {
  return row !== undefined && row.due.length > 0 && row.in.length >= row.due.length;
}

/**
 * The rows that got their last answer between two reads. A row only in the
 * second one (another page of the table) didn't just change.
 */
export function rowsJustDone(before: RunProgress | null, now: RunProgress | null): string[] {
  if (!before || !now) return [];
  return Object.keys(now.rows).filter(
    (id) => before.rows[id] !== undefined && !rowDone(before.rows[id]) && rowDone(now.rows[id]),
  );
}

/** The ISO weekday (1 = Monday) an instant falls on in the brand's zone, UTC without one. */
export function runWeekday(at: string, zone: string | null): number {
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const nameIn = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(new Date(at));
  let name: string;
  try {
    name = nameIn(zone ?? 'UTC');
  } catch {
    // A zone this runtime doesn't know: the run falls back to UTC too.
    name = nameIn('UTC');
  }
  return names.indexOf(name) + 1;
}
