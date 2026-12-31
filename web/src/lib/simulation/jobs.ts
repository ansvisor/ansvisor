import { readPages, type NeedsBySays } from './page-facts';
import type { PageState, ResultRow } from './results';

/** What to do first: the pages whose answers leave out the most. */

const MOST = 3;
/** Fewer points than this aren't worth a job. */
const LEAST = 3;
const NEEDS = 4;

export type JobEffect = 'high' | 'medium' | 'low';

export interface Job {
  /** The own page the answers cite; null where they cite none. */
  url: string | null;
  state?: PageState;
  prompts: string[];
  /** What the answers leave out about the brand, the most often left out first. */
  unsaid: string[];
  /** Where they say it falls short, when nothing is left out. */
  unmet: string[];
  /** What the page itself says of those; none where it wasn't read. */
  says?: NeedsBySays;
  effect: JobEffect;
  /** The result with the most to win. */
  open: string;
}

const effectOf = (points: number): JobEffect =>
  points >= 25 ? 'high' : points >= 10 ? 'medium' : 'low';

function often(lists: string[][]): string[] {
  const count = new Map<string, number>();
  for (const one of lists.flat()) count.set(one, (count.get(one) ?? 0) + 1);
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, NEEDS)
    .map(([one]) => one);
}

function grouped<T>(list: T[], keyOf: (one: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const one of list) {
    const key = keyOf(one);
    groups.set(key, [...(groups.get(key) ?? []), one]);
  }
  return [...groups.values()];
}

/**
 * Up to `most` jobs for these results, one for each page, by what the
 * brand would win on average if the answers said it all and recommended it.
 */
export function jobsOf(rows: ResultRow[], most = MOST): Job[] {
  const prompts = grouped(rows, (r) => r.promptKey).map((of) => {
    const cited = of.flatMap((r) => r.page.pages).sort((a, b) => b.answers - a.answers);
    return { url: cited[0]?.url ?? null, state: cited[0]?.state, rows: of };
  });
  const gain = (r: ResultRow) => Math.max(0, r.page.best - r.share);
  return grouped(prompts, (p) => p.url ?? `prompt ${p.rows[0].promptKey}`)
    .map((of) => {
      const all = of.flatMap((p) => p.rows);
      const unsaid = often(all.map((r) => r.page.unsaid));
      const unmet = unsaid.length ? [] : often(all.map((r) => r.page.unmet));
      const read = readPages(all).find((p) => p.url === of[0].url);
      const about = (needs: string[]) => [...unsaid, ...unmet].filter((n) => needs.includes(n));
      return {
        points: all.reduce((sum, r) => sum + gain(r), 0) / all.length,
        job: {
          url: of[0].url,
          state: of[0].state,
          prompts: of.map((p) => p.rows[0].text),
          unsaid,
          unmet,
          ...(read && {
            says: {
              yes: about(read.says.yes),
              no: about(read.says.no),
              missing: about(read.says.missing),
              unsure: about(read.says.unsure),
            },
          }),
          open: all.reduce((best, r) => (gain(r) > gain(best) ? r : best)).id,
        },
      };
    })
    .filter(({ points, job }) => points >= LEAST && (job.unsaid.length || job.unmet.length))
    .sort((a, b) => b.points - a.points)
    .slice(0, most)
    .map(({ points, job }) => ({ ...job, effect: effectOf(points) }));
}
