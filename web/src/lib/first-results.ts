/**
 * A brand's first results on Tracked Prompts, read from its first days'
 * answers: how many name the brand, and per prompt the competitor that
 * leads it, for the line above the table ("Profound is ahead of you on 14
 * prompts") and the rows' "Not mentioned · Profound #1".
 */

import { byMostPrompts, type RivalLead } from '@/lib/rival-leads';

/** A brand counts as in its first days for this long after its first prompt. */
export const FIRST_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

/** How often Tracked reads again while some of the first answers are still due. */
export const FIRST_RESULTS_POLL_MS = 2 * 60 * 1000;

/** Answers one read brings: PostgREST's row cap. */
export const FIRST_RESULTS_PAGE = 1000;
/** The most answers read to find who leads; a few days of thousands of prompts fit. */
export const FIRST_RESULTS_MAX_ANSWERS = 20_000;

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

/** An active prompt, as far as the answers it is due go. */
export interface FirstPrompt {
  id: string;
  platforms: string[] | null;
  regions: string[] | null;
}

/** ChatGPT Shopping asks for products, not an answer that can name the brand. */
export const NOT_AN_ANSWER = 'chatgpt-shopping';

const answeringPlatforms = (p: FirstPrompt) =>
  [...new Set(p.platforms ?? [])].filter((platform) => platform !== NOT_AN_ANSWER);

/**
 * One answer per prompt, platform and location, the latest: a second day's
 * answers don't count the same question twice. Answers of paused or deleted
 * prompts, and of platforms a prompt no longer tracks, are left out, so what
 * is in never passes what is due. `rows` come latest first.
 */
export function latestAnswers<
  R extends { prompt_id: string | null; platform: string; region: string | null },
>(rows: readonly R[], prompts: readonly FirstPrompt[]): R[] {
  const tracked = new Map(prompts.map((p) => [p.id, p]));
  const seen = new Set<string>();
  return rows.filter((row) => {
    const prompt = row.prompt_id ? tracked.get(row.prompt_id) : undefined;
    if (!prompt || !answeringPlatforms(prompt).includes(row.platform)) return false;
    // One location: whatever its answers say, they are that location's.
    const regions = prompt.regions ?? [];
    if (regions.length > 1 && row.region && !regions.includes(row.region)) return false;
    const slot = `${prompt.id}|${row.platform}|${regions.length > 1 ? (row.region ?? '') : ''}`;
    if (seen.has(slot)) return false;
    seen.add(slot);
    return true;
  });
}

export interface DueAnswers {
  /** Active prompts. */
  prompts: number;
  /** The platforms each of them asks; null when they differ, or some ask in several locations. */
  platforms: number | null;
  /** One answer per prompt, platform and location. */
  answers: number;
}

/** The answers the active prompts are due: "1,250 prompts × 3 platforms = 3,750 answers". */
export function dueAnswers(prompts: readonly FirstPrompt[]): DueAnswers {
  let answers = 0;
  const each = new Set<number>();
  for (const p of prompts) {
    const n = answeringPlatforms(p).length * Math.max(1, new Set(p.regions ?? []).size);
    answers += n;
    each.add((p.regions?.length ?? 0) > 1 ? -1 : n);
  }
  const [only] = each;
  return {
    prompts: prompts.length,
    platforms: each.size === 1 && only! > 0 ? only! : null,
    answers,
  };
}

export interface FirstResults {
  /** What the brand's active prompts are due. */
  due: DueAnswers;
  /** The answers in, one per prompt, platform and location. */
  answers: number;
  answersWithBrand: number;
  /** Per prompt, the competitor ahead of the brand there; absent when none is. */
  leaders: Record<string, PromptLeader>;
  /** Each competitor ahead somewhere and the prompts it is ahead on, most first. */
  rivals: RivalLead[];
  /** The first of them: ahead on the most prompts. */
  topRival: RivalLead | null;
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
export function summarizeFirstResults(
  answers: readonly FirstAnswer[],
  prompts: readonly FirstPrompt[],
): FirstResults {
  const byPrompt = new Map<string, FirstAnswer[]>();
  for (const a of answers) {
    const list = byPrompt.get(a.promptId);
    if (list) list.push(a);
    else byPrompt.set(a.promptId, [a]);
  }
  const leaders: Record<string, PromptLeader> = {};
  const aheadOn = new Map<string, RivalLead>();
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
      const tally = aheadOn.get(t.id) ?? { id: t.id, name: t.name, promptIds: [] };
      tally.promptIds.push(promptId);
      aheadOn.set(t.id, tally);
    }
    if (ahead[0]) leaders[promptId] = { name: ahead[0].name, position: ahead[0].best };
  }
  const rivals = [...aheadOn.values()].sort(byMostPrompts);
  return {
    due: dueAnswers(prompts),
    answers: answers.length,
    answersWithBrand: answers.filter((a) => a.brandMentioned).length,
    leaders,
    rivals,
    topRival: rivals[0] ?? null,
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

/** What the line above Tracked Prompts counts over the page's dates. */
export interface RangeAnswers {
  /** The prompts with answers in the dates. */
  prompts: number;
  /** The platforms each of them asks; null when they differ, or some ask in several locations. */
  platforms: number | null;
  answers: number;
  answersWithBrand: number;
}

/**
 * The answers behind the table, from the figures it already has: every day's,
 * not only the latest. Null while there are none. `located`: the figures are
 * of one location, so each prompt counts there once.
 */
export function rangeAnswers(
  prompts: readonly {
    id: string;
    platforms?: readonly string[] | null;
    /** The API models it is also asked on: each answers like a platform. */
    models?: readonly string[] | null;
    regions?: readonly string[] | null;
  }[],
  figures: Readonly<Record<string, { runs: number; mentionAnswers: number } | undefined>>,
  { located = false }: { located?: boolean } = {},
): RangeAnswers | null {
  const answered = prompts.filter((p) => (figures[p.id]?.runs ?? 0) > 0);
  if (answered.length === 0) return null;
  const { platforms } = dueAnswers(
    answered.map((p) => ({
      id: p.id,
      platforms: [...(p.platforms ?? []), ...(p.models ?? [])],
      regions: located ? [] : [...(p.regions ?? [])],
    })),
  );
  let answers = 0;
  let answersWithBrand = 0;
  for (const p of answered) {
    const f = figures[p.id]!;
    answers += f.runs;
    answersWithBrand += f.mentionAnswers;
  }
  return { prompts: answered.length, platforms, answers, answersWithBrand };
}
