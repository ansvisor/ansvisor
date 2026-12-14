import type { DemandLevel } from '@/lib/prompt-demand';

/**
 * Each prompt's Demand level, as Tracked Prompts shows it in place of an
 * estimated AI search volume (owner, 2026-12-14: no AI volume number reaches
 * a user). One meaning everywhere:
 *
 * 1. The level the prompt's measured demand came to (PROMPT-014: Search
 *    Console, Google Trends, People Also Ask, YouTube), when it has one.
 * 2. Otherwise where its Google searches stand among the brand's active
 *    prompts: the top third High, the middle third Medium, the rest Low, as
 *    Today's first day and the prompt swap rank them (demandTiers). Equal
 *    searches get the same level, and a paused prompt is placed among the
 *    active ones.
 * 3. Otherwise none: the page says there isn't enough data yet.
 */
export function promptDemandLevels(
  prompts: readonly { id: string; isActive: boolean }[],
  volumes: ReadonlyMap<string, { estAiVolume: number }>,
  measured: Readonly<Record<string, DemandLevel>>,
): Map<string, DemandLevel> {
  const levelOf = demandThirds(
    prompts.filter((p) => p.isActive).map((p) => volumes.get(p.id)?.estAiVolume ?? 0),
  );
  const levels = new Map<string, DemandLevel>();
  for (const p of prompts) {
    const level = measured[p.id] ?? levelOf(volumes.get(p.id)?.estAiVolume ?? 0);
    if (level) levels.set(p.id, level);
  }
  return levels;
}

/**
 * Where a value stands among `values`: the top third High, the middle third
 * Medium, the rest Low. Equal values get the same level; a value of 0 or
 * less, or any value when none of `values` is above 0, has none.
 */
export function demandThirds(values: readonly number[]): (value: number) => DemandLevel | null {
  const ranked = values.filter((v) => v > 0).sort((a, b) => b - a);
  const n = ranked.length;
  if (n === 0) return () => null;
  // The lowest value in the top third, and in the top two thirds.
  const highFloor = ranked[Math.ceil(n / 3) - 1];
  const mediumFloor = ranked[Math.ceil((2 * n) / 3) - 1];
  return (value) =>
    value <= 0 ? null : value >= highFloor ? 'high' : value >= mediumFloor ? 'medium' : 'low';
}

/** A level's place in a sort: High first when descending. */
export function demandRank(level: DemandLevel | null | undefined): number | null {
  return level === 'high' ? 3 : level === 'medium' ? 2 : level === 'low' ? 1 : null;
}
