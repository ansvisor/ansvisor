import type { DemandLevel } from '@/lib/prompt-demand';
import { keywordKey, usesPromptWords } from '@/lib/prompt-words';

/**
 * A Google keyword the prompt's topic is searched as, with its monthly
 * searches (Google Ads Keyword Planner data); null: too few to count.
 */
export interface DemandKeyword {
  keyword: string;
  searches: number | null;
}

/**
 * A prompt's Demand (owner, 2026-12-14): how much it is searched on Google,
 * and nothing else. Search Console doesn't move it.
 *
 * Its keywords come in two groups once its brand's prompts are analyzed with
 * them (00626, `split`): the prompt's own, made of its words, which the bars
 * count, and broader searches close to its topic that feed it, shown as
 * context. Before that, every keyword counts, as it always did.
 */
export interface PromptDemandDetail {
  /**
   * 1 to 5 bars: where `total` stands among the brand's active prompts, the
   * most searched fifth 5. 0: none of `keywords` has searches to count.
   */
  bars: number;
  /** The word agents and exports use: 4 or 5 bars High, 2 or 3 Medium, else Low. */
  level: DemandLevel;
  /** The monthly Google searches of `keywords` added up: what the bars rank. */
  total: number;
  /**
   * The keywords the bars count, the most searched first: the prompt's own
   * when `split`, else all of them.
   */
  keywords: DemandKeyword[];
  /** Whether `keywords` are the prompt's own and `feeds` the broader searches. */
  split: boolean;
  /** The broader searches that feed the prompt, the most searched first: context, outside the bars. */
  feeds: DemandKeyword[];
  /** The monthly Google searches of `feeds` added up. */
  feedsTotal: number;
  /** Where the searches were read: a DataForSEO location code; null worldwide (lib/keyword-location). */
  locationCode: number | null;
}

/** What a prompt's volume row says about its keywords. */
export interface PromptKeywordVolumes {
  keywords?: readonly string[] | null;
  /**
   * The prompt's own keywords, made of its words (00626); null: an analysis
   * from before, whose keywords aren't told apart.
   */
  promptKeywords?: readonly string[] | null;
  googleVolumes?: Readonly<Record<string, number>> | null;
  locationCode?: number | null;
}

/** A prompt as Demand reads it: its text only tells an older analysis's own keywords apart. */
export interface DemandPrompt {
  id: string;
  isActive: boolean;
  text?: string | null;
}

/**
 * A prompt's keywords and their monthly Google searches, the most searched
 * first. The searches are keyed by the keyword Google returned, which may be
 * spelled differently from the one asked for; a keyword Google returned
 * nothing for still shows, without searches.
 */
export function demandKeywords(row: PromptKeywordVolumes): DemandKeyword[] {
  const out: DemandKeyword[] = [];
  const seen = new Set<string>();
  const add = (keyword: string, searches: number | null) => {
    const key = keywordKey(keyword);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ keyword: keyword.trim(), searches });
  };
  for (const [keyword, searches] of Object.entries(row.googleVolumes ?? {})) {
    add(keyword, Number(searches) > 0 ? Number(searches) : null);
  }
  for (const keyword of row.keywords ?? []) add(String(keyword), null);
  // Most searched first; those without searches last, in the order given.
  return out
    .map((k, i) => ({ k, i }))
    .sort((a, b) => (b.k.searches ?? -1) - (a.k.searches ?? -1) || a.i - b.i)
    .map(({ k }) => k);
}

/** A prompt's keywords' monthly Google searches added up. */
export function demandTotal(keywords: readonly DemandKeyword[]): number {
  return keywords.reduce((sum, k) => sum + (k.searches ?? 0), 0);
}

/**
 * Whether the brand's prompts count their own keywords (00626): every active
 * prompt with an analysis has them. Until the nightly analysis has made a
 * brand's older analyses again, every keyword counts, so its prompts are
 * ranked alike.
 */
export function countsOwnKeywords(
  prompts: readonly DemandPrompt[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): boolean {
  let analyzed = false;
  for (const p of prompts) {
    const row = p.isActive ? volumes.get(p.id) : undefined;
    if (!row) continue;
    if (!Array.isArray(row.promptKeywords)) return false;
    analyzed = true;
  }
  return analyzed;
}

/**
 * The prompts whose text tells their own keywords apart: paused ones whose
 * analysis is from before 00626, in a brand that counts its own keywords
 * (the nightly analysis makes only active prompts' again).
 */
export function promptsNeedingText(
  prompts: readonly DemandPrompt[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): string[] {
  if (!countsOwnKeywords(prompts, volumes)) return [];
  return prompts
    .filter((p) => {
      const row = volumes.get(p.id);
      return row && !Array.isArray(row.promptKeywords);
    })
    .map((p) => p.id);
}

/**
 * Each prompt's Demand, as Tracked Prompts, the Action Center, the prompt
 * page, Chat and MCP show it: its keywords' monthly Google searches added up,
 * and where that total stands among the brand's active prompts in fifths
 * (demandFifths). Once the brand counts its prompts' own keywords
 * (countsOwnKeywords), the broader searches that feed a prompt are context:
 * they don't move its bars. Equal totals get the same bars, and a paused
 * prompt is placed among the active ones. A prompt whose keywords aren't in
 * yet has none: the page says there isn't enough data.
 */
export function promptDemandDetails(
  prompts: readonly DemandPrompt[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): Map<string, PromptDemandDetail> {
  const split = countsOwnKeywords(prompts, volumes);
  const groupsOf = new Map<string, { own: DemandKeyword[]; feeds: DemandKeyword[] }>();
  for (const p of prompts) {
    const row = volumes.get(p.id);
    if (!row) continue;
    const keywords = demandKeywords(row);
    if (keywords.length === 0) continue;
    if (!split) {
      groupsOf.set(p.id, { own: keywords, feeds: [] });
      continue;
    }
    const isOwn = ownKeyword(row, p.text);
    groupsOf.set(p.id, {
      own: keywords.filter((k) => isOwn(k.keyword)),
      feeds: keywords.filter((k) => !isOwn(k.keyword)),
    });
  }
  const barsOf = demandFifths(
    prompts.filter((p) => p.isActive).map((p) => demandTotal(groupsOf.get(p.id)?.own ?? [])),
  );
  const details = new Map<string, PromptDemandDetail>();
  for (const p of prompts) {
    const groups = groupsOf.get(p.id);
    if (!groups) continue;
    const total = demandTotal(groups.own);
    const bars = barsOf(total);
    details.set(p.id, {
      bars,
      level: demandLevelOfBars(bars),
      total,
      keywords: groups.own,
      split,
      feeds: groups.feeds,
      feedsTotal: demandTotal(groups.feeds),
      locationCode: volumes.get(p.id)?.locationCode ?? null,
    });
  }
  return details;
}

/**
 * Whether a keyword, however Google spelled it, is one of the prompt's own:
 * one its analysis named (00626), or, for an analysis from before, one made
 * of the prompt's words. Without the text, an older analysis has none.
 */
function ownKeyword(
  row: PromptKeywordVolumes,
  text: string | null | undefined,
): (keyword: string) => boolean {
  if (Array.isArray(row.promptKeywords)) {
    const own = new Set(row.promptKeywords.map((k) => keywordKey(String(k))));
    return (keyword) => own.has(keywordKey(keyword));
  }
  return (keyword) => (text ? usesPromptWords(text, keyword) : false);
}

/** Each prompt's Demand as a word, for agents and exports (promptDemandDetails). */
export function promptDemandLevels(
  prompts: readonly DemandPrompt[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): Map<string, DemandLevel> {
  const levels = new Map<string, DemandLevel>();
  for (const [id, detail] of promptDemandDetails(prompts, volumes)) levels.set(id, detail.level);
  return levels;
}

/** 4 or 5 bars High, 2 or 3 Medium, fewer Low. */
export function demandLevelOfBars(bars: number): DemandLevel {
  return bars >= 4 ? 'high' : bars >= 2 ? 'medium' : 'low';
}

/**
 * Where a value stands among `values`, in fifths: 5 for the top fifth down to
 * 1 for the bottom one. Equal values get the same bars; a value of 0 or less,
 * or any value when none of `values` is above 0, gets 0.
 */
export function demandFifths(values: readonly number[]): (value: number) => number {
  const ranked = values.filter((v) => v > 0).sort((a, b) => b - a);
  const n = ranked.length;
  if (n === 0) return () => 0;
  // The lowest value in the top fifth, the top two fifths, and so on.
  const floors = [1, 2, 3, 4].map((k) => ranked[Math.ceil((k * n) / 5) - 1]);
  return (value) => {
    if (value <= 0) return 0;
    const above = floors.findIndex((floor) => value >= floor);
    return above === -1 ? 1 : 5 - above;
  };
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
