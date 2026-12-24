import type { PromptPositionCell } from '@/lib/prompt-position-summary';

/**
 * How a brand's first run fills Tracked Prompts in, from the rows the table
 * already reads (no read of its own): each platform's answers in so far,
 * and the prompts whose first answers just landed, to light up for a moment.
 */

/** One platform's answers in, of the active prompts that track it. */
export interface PlatformFill {
  id: string;
  label: string;
  done: number;
  total: number;
}

/**
 * Per platform, in the order the cells list them: how many of the active
 * prompts tracking it have an answer from it. A prompt with no cell yet
 * counts toward the platforms it tracks (`platforms`), not done.
 */
export function platformFill(
  prompts: readonly { id: string; isActive: boolean; platforms?: readonly string[] }[],
  positions: Readonly<Record<string, PromptPositionCell | undefined>>,
): PlatformFill[] {
  const fill = new Map<string, PlatformFill>();
  const entry = (id: string, label: string) => {
    let row = fill.get(id);
    if (!row) {
      row = { id, label, done: 0, total: 0 };
      fill.set(id, row);
    } else if (row.label === row.id && label !== id) {
      row.label = label;
    }
    return row;
  };
  // Labels and order from the cells first, so a prompt without one names
  // its platforms as the others do.
  for (const cell of Object.values(positions)) {
    for (const dot of cell?.dots ?? []) entry(dot.id, dot.label);
  }
  for (const p of prompts) {
    if (!p.isActive) continue;
    const cell = positions[p.id];
    const tracked = new Set<string>([
      ...(cell?.dots.map((d) => d.id) ?? []),
      ...(p.platforms ?? []).filter((id) => fill.has(id)),
    ]);
    for (const id of tracked) {
      const row = entry(id, id);
      row.total += 1;
      if ((cell?.dots.find((d) => d.id === id)?.runs ?? 0) > 0) row.done += 1;
    }
  }
  return [...fill.values()].filter((row) => row.total > 0);
}

/**
 * The prompts that have answers now and had none at the last read. None
 * from an empty or unknown last read: that is the page's own first read,
 * not answers landing.
 */
export function newlyAnswered(
  before: ReadonlySet<string> | null,
  now: ReadonlySet<string>,
): string[] {
  if (!before || before.size === 0) return [];
  return [...now].filter((id) => !before.has(id));
}

/**
 * A run's answers in, of those expected, summed over its platforms: the
 * "(12 of 40)" of a run this page follows itself (Track now), which has no
 * saved job to read the count from. Null with nothing expected.
 */
export function fillProgress(
  platforms: readonly PlatformFill[],
): { current: number; total: number } | null {
  let current = 0;
  let total = 0;
  for (const p of platforms) {
    current += Math.min(p.done, p.total);
    total += p.total;
  }
  return total > 0 ? { current, total } : null;
}

/** Every platform has all its answers in. */
export function fillDone(platforms: readonly PlatformFill[]): boolean {
  return platforms.length > 0 && platforms.every((p) => p.done >= p.total);
}
