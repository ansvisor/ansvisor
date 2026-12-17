import type { PromptResultWithText } from '@/lib/actions/tracking';

export interface PlatformGroup {
  key: string;
  platform: string;
  modelUsed?: string;
  region?: string;
  results: PromptResultWithText[];
  avgScore: number;
  totalMentions: number;
  totalCitations: number;
}

/**
 * Which of its UTC day's answers each answer is, per model and location (1
 * for the first), as Visibility tells a day's runs apart (00638): by id.
 */
export function dayRuns(results: readonly PromptResultWithText[]): Map<string, number> {
  const oldestFirst = [...results].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id),
  );
  const seen = new Map<string, number>();
  const runs = new Map<string, number>();
  for (const result of oldestFirst) {
    const day = new Date(result.createdAt).toISOString().slice(0, 10);
    const key = `${result.platform}|${result.modelUsed ?? ''}|${result.region ?? ''}|${day}`;
    const run = (seen.get(key) ?? 0) + 1;
    seen.set(key, run);
    runs.set(result.id, run);
  }
  return runs;
}

export function groupByPlatform(results: PromptResultWithText[]): PlatformGroup[] {
  const map = new Map<string, PromptResultWithText[]>();
  for (const result of results) {
    const key = result.platform;
    const items = map.get(key) ?? [];
    items.push(result);
    map.set(key, items);
  }

  return Array.from(map.entries())
    .map(([key, items]) => {
      const sorted = [...items].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      const latest = sorted[0];
      return {
        key,
        platform: latest.platform,
        modelUsed: latest.modelUsed,
        region: latest.region,
        results: sorted,
        avgScore: Math.round(
          sorted.reduce((sum, row) => sum + row.visibilityScore, 0) / sorted.length,
        ),
        totalMentions: sorted.reduce((sum, row) => sum + row.mentionCount, 0),
        totalCitations: sorted.reduce((sum, row) => sum + row.citationCount, 0),
      } satisfies PlatformGroup;
    })
    .sort((a, b) => b.avgScore - a.avgScore);
}
