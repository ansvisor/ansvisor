import {
  ratioOf,
  type CellCounts,
  type CellEvidence,
  type WhyCell,
  type WhyMetric,
} from './explain';
import { scoreOf, totalOf } from './score';

/**
 * Where a number moved (explain_change): its value on each platform and
 * topic in both periods, and the prompts whose answers stopped or started
 * naming the brand, with the competitor that gained there. Facts, not
 * causes: a why answer opens with them, so it always says what is known,
 * also when no cause shows or the change is within normal swing. Counted
 * from the same cells as the analysis. Pure.
 */

/** Platforms, topics and prompts listed, at most. */
const MAX_PLATFORMS = 13;
const MAX_TOPICS = 5;
const MAX_PROMPTS = 5;
/** Answers a topic needs in each period to be listed: fewer swing by one answer. */
export const MIN_TOPIC_ANSWERS = 10;

/**
 * Hits a prompt's silent period would hold at the other period's rate, for
 * its silence to say something. 2 of 28 answers, then 0 of 3, is that same
 * rate; so is 1 of 7, then 0 of 7, one time in three. At 2 expected, none at
 * all comes by chance about one time in seven at most.
 */
const MIN_EXPECTED_HITS = 2;

/** Whether no hit in `silent` answers is a change from `hits` in `answers`. */
export const silenceSays = (hits: number, answers: number, silent: number) =>
  hits * silent >= MIN_EXPECTED_HITS * answers;

export interface MovedPlatform {
  slug: string;
  /** Null when the platform wasn't tracked in that period, or had nothing to count. */
  before: number | null;
  now: number | null;
  change: number | null;
  answers_before: number;
  answers_now: number;
}

export interface MovedTopic {
  topic: string;
  before: number;
  now: number;
  change: number;
}

/** A prompt on one platform whose answers stopped, or started, naming (or citing) the brand. */
export interface MovedPrompt {
  prompt: string;
  slug: string;
  /** Answers naming the brand, of the answers tracked, in each period. */
  hits_before: number;
  answers_before: number;
  hits_now: number;
  answers_now: number;
  /** The competitor whose share of its answers moved most the other way; null when none did or it wasn't read. */
  rival: string | null;
}

export interface WhyMoved {
  platforms: MovedPlatform[];
  topics: MovedTopic[];
  /** `by`: what the prompts are counted on, being named or being cited. */
  by: 'named' | 'cited';
  lost: { total: number; prompts: MovedPrompt[] };
  gained: { total: number; prompts: MovedPrompt[] };
}

const round = (value: number) => Math.round(value * 10) / 10;
const answersOf = (cells: WhyCell[], period: 'a' | 'b') =>
  cells.reduce((sum, cell) => sum + (cell[period]?.answers ?? 0), 0);

/** The metric over some prompt × platform cells in one period; null with nothing to count. */
export function valueOver(metric: WhyMetric, cells: WhyCell[], period: 'a' | 'b'): number | null {
  const counts = cells.flatMap((cell) => {
    const c = cell[period];
    return c && c.runs > 0 ? [{ promptId: cell.promptId, c }] : [];
  });
  if (metric === 'visibility_score') {
    const value = scoreOf(totalOf(counts.map(({ c }) => c)));
    return value === null ? null : round(value);
  }
  if (metric === 'visibility') {
    // A prompt counts once, however many of the cells show it.
    const prompts = new Map<string, boolean>();
    for (const { promptId, c } of counts) {
      prompts.set(promptId, prompts.get(promptId) === true || c.visibleRuns > 0);
    }
    if (prompts.size === 0) return null;
    return round((100 * [...prompts.values()].filter(Boolean).length) / prompts.size);
  }
  const parts = counts.map(({ c }) => ratioOf(metric, c));
  const den = parts.reduce((sum, part) => sum + part.den, 0);
  if (den <= 0) return null;
  const value = parts.reduce((sum, part) => sum + part.num, 0) / den;
  return round(metric === 'avg_position' ? value : 100 * value);
}

const groupBy = (cells: WhyCell[], keyOf: (cell: WhyCell) => string | null | undefined) => {
  const out = new Map<string, WhyCell[]>();
  for (const cell of cells) {
    const key = keyOf(cell);
    if (!key) continue;
    const list = out.get(key);
    if (list) list.push(cell);
    else out.set(key, [cell]);
  }
  return out;
};

const biggest = <T extends { change: number | null }>(rows: T[]) =>
  [...rows].sort((x, y) => Math.abs(y.change ?? 0) - Math.abs(x.change ?? 0));

/** `cells` are prompt × platform × location, whatever the metric. */
export function whereMoved(input: {
  metric: WhyMetric;
  cells: WhyCell[];
  /** A prompt's words and topic, by its id. */
  prompts: Map<string, { text: string; topic: string | null }>;
  evidence: Map<string, CellEvidence>;
}): WhyMoved {
  const { metric, cells } = input;
  const platforms = biggest(
    [...groupBy(cells, (cell) => cell.engine)].map(([slug, list]) => {
      const before = valueOver(metric, list, 'a');
      const now = valueOver(metric, list, 'b');
      return {
        slug,
        before,
        now,
        change: before === null || now === null ? null : round(now - before),
        answers_before: answersOf(list, 'a'),
        answers_now: answersOf(list, 'b'),
      };
    }),
  ).slice(0, MAX_PLATFORMS);

  const topics = biggest(
    [...groupBy(cells, (cell) => input.prompts.get(cell.promptId)?.topic)].flatMap(
      ([topic, list]) => {
        const before = valueOver(metric, list, 'a');
        const now = valueOver(metric, list, 'b');
        if (before === null || now === null || before === now) return [];
        if (answersOf(list, 'a') < MIN_TOPIC_ANSWERS || answersOf(list, 'b') < MIN_TOPIC_ANSWERS)
          return [];
        return [{ topic, before, now, change: round(now - before) }];
      },
    ),
  ).slice(0, MAX_TOPICS);

  // Named (or cited, for the citation rate) in one period and not at all in the other,
  // where its rate says it should have been.
  const by = metric === 'citations' ? ('cited' as const) : ('named' as const);
  const hitsOf = (c: CellCounts) => (by === 'cited' ? c.citationAnswers : c.mentionAnswers);
  const swapped = [...groupBy(cells, (cell) => `${cell.promptId}|${cell.engine}`).values()].flatMap(
    (list) => {
      const sum = (period: 'a' | 'b', of: (c: CellCounts) => number) =>
        list.reduce((total, cell) => total + (cell[period] ? of(cell[period]!) : 0), 0);
      const row = {
        promptId: list[0].promptId,
        slug: list[0].engine,
        keys: list.map((cell) => cell.key),
        hits_before: sum('a', hitsOf),
        answers_before: sum('a', (c) => c.answers),
        hits_now: sum('b', hitsOf),
        answers_now: sum('b', (c) => c.answers),
      };
      const both = row.answers_before > 0 && row.answers_now > 0;
      if (!both || row.hits_before > 0 === row.hits_now > 0) return [];
      const says =
        row.hits_before > 0
          ? silenceSays(row.hits_before, row.answers_before, row.answers_now)
          : silenceSays(row.hits_now, row.answers_now, row.answers_before);
      return says ? [row] : [];
    },
  );
  const listOf = (lost: boolean) => {
    const rows = swapped
      .filter((row) => row.hits_before > 0 === lost)
      .sort(
        (x, y) =>
          (lost ? y.hits_before - x.hits_before : y.hits_now - x.hits_now) ||
          x.promptId.localeCompare(y.promptId),
      );
    const prompts = rows.flatMap(({ promptId, keys, ...row }) => {
      const text = input.prompts.get(promptId)?.text;
      return text ? [{ prompt: text, ...row, rival: rivalOf(keys, input.evidence, lost) }] : [];
    });
    return { total: rows.length, prompts: prompts.slice(0, MAX_PROMPTS) };
  };
  return { platforms, topics, by, lost: listOf(true), gained: listOf(false) };
}

/** The competitor whose share of the cells' answers rose most (lost), or fell most (gained). */
function rivalOf(keys: string[], evidence: Map<string, CellEvidence>, lost: boolean) {
  let most: { name: string; by: number } | null = null;
  for (const key of keys) {
    const found = evidence.get(key);
    if (!found || found.partial) continue;
    for (const rival of found.rivals ?? []) {
      const moved = lost ? rival.b - rival.a : rival.a - rival.b;
      if (moved > 0 && (!most || moved > most.by)) most = { name: rival.name, by: moved };
    }
  }
  return most?.name ?? null;
}
