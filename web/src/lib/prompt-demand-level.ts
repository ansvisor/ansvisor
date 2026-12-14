import type { DemandLevel } from '@/lib/prompt-demand';

/**
 * A Google keyword the prompt's topic is searched as, with its monthly
 * searches (Google Ads Keyword Planner data); null: too few to count.
 */
export interface DemandKeyword {
  keyword: string;
  searches: number | null;
}

/**
 * A prompt's Demand (owner, 2026-12-14): how much its topic is searched on
 * Google, and nothing else. Search Console doesn't move it.
 */
export interface PromptDemandDetail {
  /**
   * 1 to 5 bars: where its Google searches stand among the brand's active
   * prompts, the most searched fifth 5. 0: none of its keywords has
   * searches to count.
   */
  bars: number;
  /** The word agents and exports use: 4 or 5 bars High, 2 or 3 Medium, else Low. */
  level: DemandLevel;
  /** Its keywords' monthly Google searches added up. */
  total: number;
  /** Its keywords, the most searched first. */
  keywords: DemandKeyword[];
}

/** What a prompt's volume row says about its keywords. */
export interface PromptKeywordVolumes {
  keywords?: readonly string[] | null;
  googleVolumes?: Readonly<Record<string, number>> | null;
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
    const key = keyword.trim().toLowerCase();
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
 * Each prompt's Demand, as Tracked Prompts, the Action Center, the prompt
 * page, Chat and MCP show it: its keywords' monthly Google searches added up,
 * and where that total stands among the brand's active prompts in fifths
 * (demandFifths). Equal totals get the same bars, and a paused prompt is
 * placed among the active ones. A prompt whose keywords aren't in yet has
 * none: the page says there isn't enough data.
 */
export function promptDemandDetails(
  prompts: readonly { id: string; isActive: boolean }[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): Map<string, PromptDemandDetail> {
  const keywordsOf = new Map<string, DemandKeyword[]>();
  for (const p of prompts) {
    const row = volumes.get(p.id);
    if (!row) continue;
    const keywords = demandKeywords(row);
    if (keywords.length > 0) keywordsOf.set(p.id, keywords);
  }
  const barsOf = demandFifths(
    prompts.filter((p) => p.isActive).map((p) => demandTotal(keywordsOf.get(p.id) ?? [])),
  );
  const details = new Map<string, PromptDemandDetail>();
  for (const p of prompts) {
    const keywords = keywordsOf.get(p.id);
    if (!keywords) continue;
    const total = demandTotal(keywords);
    const bars = barsOf(total);
    details.set(p.id, { bars, level: demandLevelOfBars(bars), total, keywords });
  }
  return details;
}

/** Each prompt's Demand as a word, for agents and exports (promptDemandDetails). */
export function promptDemandLevels(
  prompts: readonly { id: string; isActive: boolean }[],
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
