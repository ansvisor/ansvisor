import type {
  FanoutEngineCoverage,
  FanoutSourcePrompt,
  QueryFanoutData,
} from '@/lib/actions/fanout';

/**
 * Fan-outs' range, read as short windows side by side
 * (query_fanout_window, 00746) and added together here, and the compact form
 * it travels to the browser in. Plain functions: the server action, the
 * route and the page share them.
 */

const DAY_MS = 86_400_000;

/** How many windows are read at once. */
export const FANOUT_WINDOWS_AT_ONCE = 5;

export interface FanoutWindow {
  from: string;
  /** Exclusive; null for "up to now". */
  to: string | null;
}

/**
 * The range cut into windows that meet without overlapping: a day each up
 * to ten days, longer ones for longer ranges, so 90 days stays at fifteen.
 * `until` is inclusive, as the page asks for it.
 */
export function fanoutWindows(since: string, until?: string, now = Date.now()): FanoutWindow[] {
  const start = Date.parse(since);
  // A millisecond past the last answer the range takes in.
  const asked = until ? Date.parse(until) + 1 : NaN;
  // Nothing was answered in the future: an end there is "up to now".
  const end = asked <= now ? asked : null;
  const span = Math.max(0, (end ?? now) - start);
  const days = span / DAY_MS;
  const step = (days <= 10 ? 1 : days <= 31 ? 3 : 6) * DAY_MS;
  const count = Math.max(1, Math.ceil(span / step));
  return Array.from({ length: count }, (_, i) => ({
    from: new Date(start + i * step).toISOString(),
    to:
      i < count - 1
        ? new Date(start + (i + 1) * step).toISOString()
        : end === null
          ? null
          : new Date(end).toISOString(),
  }));
}

/** One window as query_fanout_window answers it. */
export interface FanoutWindowRows {
  /** [prompt id, platform, answers, answers that ran a search] */
  answers: [string | null, string | null, number, number][];
  /** [the search, answers that ran it, platforms, prompt ids] */
  queries: [string, number, string[], string[]][];
}

/** Runs `read` over the items, at most `limit` at a time, in order. */
export async function mapAtOnce<T, R>(
  items: readonly T[],
  limit: number,
  read: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await read(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * The page's data as sent to the browser: each prompt's text and each
 * platform's name once, and the searches point at them by number. A brand
 * with thousands of prompts has tens of thousands of searches, and each
 * used to carry its prompts' full texts.
 */
export interface PackedFanout {
  prompts: FanoutSourcePrompt[];
  platforms: string[];
  /** [query, platforms, times searched, prompts, tracked prompt's id or 0] */
  queries: [string, number[], number, number[], string | 0][];
  /** [prompt, answers, answers with fan-out, platforms, platforms with fan-out] */
  coverage: [number, number, number, number[], number[]][];
  engines: FanoutEngineCoverage[];
  truncated: boolean;
}

export function packFanout(data: QueryFanoutData): PackedFanout {
  const prompts: FanoutSourcePrompt[] = [];
  const promptAt = new Map<string, number>();
  const platforms: string[] = [];
  const platformAt = new Map<string, number>();
  const prompt = (p: FanoutSourcePrompt) => {
    let at = promptAt.get(p.id);
    if (at === undefined) {
      at = prompts.push({ id: p.id, text: p.text }) - 1;
      promptAt.set(p.id, at);
    }
    return at;
  };
  const platform = (name: string) => {
    let at = platformAt.get(name);
    if (at === undefined) {
      at = platforms.push(name) - 1;
      platformAt.set(name, at);
    }
    return at;
  };
  return {
    queries: data.subQueries.map((sq) => [
      sq.query,
      sq.engines.map(platform),
      sq.timesSearched,
      sq.sourcedPrompts.map(prompt),
      sq.trackedPromptId ?? 0,
    ]),
    coverage: data.promptCoverage.map((c) => [
      prompt(c),
      c.totalRuns,
      c.runsWithFanout,
      c.platforms.map(platform),
      c.fanoutPlatforms.map(platform),
    ]),
    prompts,
    platforms,
    engines: data.engines,
    truncated: data.truncated,
  };
}

export function unpackFanout(packed: PackedFanout): QueryFanoutData {
  const names = (at: number[]) => at.map((i) => packed.platforms[i]);
  return {
    subQueries: packed.queries.map(([query, engines, timesSearched, prompts, tracked]) => ({
      query,
      engines: names(engines),
      timesSearched,
      sourcedPrompts: prompts.map((i) => packed.prompts[i]),
      tracked: tracked !== 0,
      trackedPromptId: tracked === 0 ? null : tracked,
    })),
    totalObserved: packed.queries.length,
    promptCoverage: packed.coverage.map(([at, totalRuns, runsWithFanout, platforms, fanout]) => ({
      ...packed.prompts[at],
      totalRuns,
      runsWithFanout,
      platforms: names(platforms),
      fanoutPlatforms: names(fanout),
    })),
    engines: packed.engines,
    truncated: packed.truncated,
  };
}
