/**
 * A brand's first results on Tracked Prompts, read from its first days'
 * answers: how many name the brand, and per prompt the competitor that
 * leads it, for the line above the table ("Profound is ahead of you on 14
 * prompts") and the rows' "Not mentioned · Profound #1".
 */

/** A brand counts as in its first days for this long after its first prompt. */
export const FIRST_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

/** The most answers read for it: a new brand's first days are far fewer. */
export const FIRST_RESULTS_MAX_ANSWERS = 2000;

/** True while every prompt of the brand is under FIRST_DAYS_MS old. */
export function inFirstDays(
  prompts: readonly { createdAt?: string | null }[],
  now: number,
): boolean {
  if (prompts.length === 0) return false;
  let oldest = Infinity;
  for (const p of prompts) {
    const at = p.createdAt ? Date.parse(p.createdAt) : NaN;
    if (Number.isNaN(at)) return false;
    oldest = Math.min(oldest, at);
  }
  return now - oldest < FIRST_DAYS_MS;
}

/** One answer, as read: the brand's place, and the competitors named in it. */
export interface FirstAnswer {
  promptId: string;
  /** The brand's place in the answer; null when not ranked. */
  brandPosition: number | null;
  brandMentioned: boolean;
  rivals: { id: string; name: string; position: number | null; mentioned: boolean }[];
}

/** An answer's row as read from prompt_results, for firstAnswerOf. */
export type FirstAnswerRow = {
  prompt_id: string | null;
  mention_count: number | null;
  mention_position: number | null;
  competitor_mentions: unknown;
};

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** One answer as summarizeFirstResults reads it, from its row (prompt_id not null). */
export function firstAnswerOf(row: FirstAnswerRow): FirstAnswer {
  return {
    promptId: row.prompt_id as string,
    brandPosition: num(row.mention_position),
    brandMentioned: (row.mention_count ?? 0) > 0,
    rivals: (Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [])
      .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
      .filter((m) => typeof m.competitor_id === 'string' && typeof m.name === 'string')
      .map((m) => ({
        id: m.competitor_id as string,
        name: m.name as string,
        position: num(m.mention_position),
        mentioned: (num(m.mention_count) ?? 0) > 0,
      })),
  };
}

export interface PromptLeader {
  name: string;
  /** Its best place in the prompt's answers; null when named without one. */
  position: number | null;
}

export interface FirstResults {
  answers: number;
  answersWithBrand: number;
  /** Per prompt, the competitor ahead of the brand there; absent when none is. */
  leaders: Record<string, PromptLeader>;
  /** The competitor ahead on the most prompts, and those prompts. */
  topRival: { name: string; promptIds: string[] } | null;
}

interface RivalTally {
  name: string;
  mentioned: number;
  best: number | null;
  sum: number;
  ranked: number;
}

/**
 * Per prompt: the brand's average place over the answers naming it, and each
 * competitor's. A competitor is ahead when it is named and the brand isn't,
 * or its average place is better. The prompt's leader is the one ahead with
 * the best average (then the most answers, then the name).
 */
export function summarizeFirstResults(answers: readonly FirstAnswer[]): FirstResults {
  const byPrompt = new Map<string, FirstAnswer[]>();
  for (const a of answers) {
    const list = byPrompt.get(a.promptId);
    if (list) list.push(a);
    else byPrompt.set(a.promptId, [a]);
  }
  const leaders: Record<string, PromptLeader> = {};
  const aheadOn = new Map<string, { name: string; promptIds: string[] }>();
  for (const [promptId, list] of byPrompt) {
    const mentioned = list.filter((a) => a.brandMentioned);
    const ranked = mentioned.filter((a) => a.brandPosition !== null && a.brandPosition > 0);
    const brandAvg =
      ranked.length > 0
        ? ranked.reduce((s, a) => s + (a.brandPosition ?? 0), 0) / ranked.length
        : null;
    const rivals = new Map<string, RivalTally>();
    for (const a of list) {
      for (const r of a.rivals) {
        if (!r.mentioned) continue;
        const t = rivals.get(r.id) ?? { name: r.name, mentioned: 0, best: null, sum: 0, ranked: 0 };
        t.mentioned += 1;
        if (r.position !== null && r.position > 0) {
          t.sum += r.position;
          t.ranked += 1;
          t.best = t.best === null ? r.position : Math.min(t.best, r.position);
        }
        rivals.set(r.id, t);
      }
    }
    const ahead = [...rivals.entries()]
      .map(([id, t]) => ({ id, ...t, avg: t.ranked > 0 ? t.sum / t.ranked : null }))
      .filter((t) =>
        mentioned.length === 0 ? true : brandAvg !== null && t.avg !== null && t.avg < brandAvg,
      )
      .sort(
        (a, b) =>
          (a.avg ?? Infinity) - (b.avg ?? Infinity) ||
          b.mentioned - a.mentioned ||
          a.name.localeCompare(b.name),
      );
    for (const t of ahead) {
      const tally = aheadOn.get(t.id) ?? { name: t.name, promptIds: [] };
      tally.promptIds.push(promptId);
      aheadOn.set(t.id, tally);
    }
    if (ahead[0]) leaders[promptId] = { name: ahead[0].name, position: ahead[0].best };
  }
  const topRival =
    [...aheadOn.values()].sort(
      (a, b) => b.promptIds.length - a.promptIds.length || a.name.localeCompare(b.name),
    )[0] ?? null;
  return {
    answers: answers.length,
    answersWithBrand: answers.filter((a) => a.brandMentioned).length,
    leaders,
    topRival,
  };
}

/**
 * The prompt to fix first: the one a competitor leads that the brand is
 * furthest behind on (not named at all before a late place), ties to the
 * most answers in. Null when no competitor leads any.
 */
export function fixFirst(
  results: FirstResults,
  brandAvg: Readonly<Record<string, number | null | undefined>>,
): string | null {
  const ids = Object.keys(results.leaders);
  if (ids.length === 0) return null;
  const behind = (id: string) => brandAvg[id] ?? Infinity;
  return ids.sort((a, b) => behind(b) - behind(a) || a.localeCompare(b))[0] ?? null;
}
