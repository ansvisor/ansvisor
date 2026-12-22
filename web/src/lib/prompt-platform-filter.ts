/**
 * Tracked Prompts › the platform filter: one platform's prompts, with their
 * figures (Visibility, Mentions, Citations, Positions and the Performance
 * places) from that platform's answers only.
 *
 * The figures come from the sums the table's own reads keep per prompt and
 * platform (prompt_summaries_compute, prompt_position_summaries_json), so a
 * platform's numbers are the same reading as the pooled ones, over fewer
 * answers. No model is asked and nothing new is fetched from an engine.
 *
 * Pure on purpose: the server action reads the sums
 * (getPromptPlatformFigures), the page and the server's table page turn them
 * into the columns with these.
 */

import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import { ENGINE_NAMES } from '@/config/platform-labels';
import { POSITION_PLATFORMS } from '@/lib/prompt-positions';
import {
  buildPositionCell,
  type PlatformPositionRow,
  type PromptPositionCell,
} from '@/lib/prompt-position-summary';
import {
  previousScoresFromSummaries,
  visibilityFigures,
  visibilityRowsFromSummaries,
  withPreviousScores,
  type PromptSummaryRow,
} from '@/lib/prompt-summaries';

/**
 * The platforms the filter offers, in its order: ChatGPT, Gemini and Google
 * AI Overviews first, then the order the Positions dots list them in. The
 * two Copilots (Bing AI Mode, Microsoft Copilot) are apart. The API-model
 * platforms are left out: a prompt never tracks one by name.
 */
export const PLATFORM_FILTER_IDS: readonly string[] = [
  'chatgpt-web',
  'gemini-web',
  'google-aio',
  ...POSITION_PLATFORMS.map((p) => p.id as string).filter(
    (id) => !['chatgpt-web', 'gemini-web', 'google-aio', 'claude'].includes(id),
  ),
];

/** The platform from a link (`?platform=chatgpt-web`); null (All) for none or an unknown one. */
export function platformFilterOf(value: string | null | undefined): string | null {
  return value && PLATFORM_FILTER_IDS.includes(value) ? value : null;
}

/** A platform's name in the filter: the one every screen gives it. */
export function platformFilterLabel(id: string): string {
  return ENGINE_NAMES[id] ?? id;
}

export interface PlatformOption {
  id: string;
  label: string;
  /** The prompts tracking it, out of the rows counted. */
  count: number;
}

/** How many of the prompts track each platform. */
export function countPlatforms(
  prompts: readonly { platforms: readonly string[] }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of prompts) {
    for (const id of new Set(p.platforms)) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/**
 * The platforms the brand's plan includes, as the Positions column read
 * them (its dots list the included platforms each prompt tracks). Empty
 * when the column wasn't read.
 */
export function includedPlatformsOf(
  positions: Record<string, Pick<PromptPositionCell, 'dots'> | undefined>,
): string[] {
  const ids = new Set<string>();
  for (const cell of Object.values(positions)) for (const dot of cell?.dots ?? []) ids.add(dot.id);
  return [...ids];
}

/**
 * The filter's options: the platforms the plan includes (`allowed`) that at
 * least one prompt tracks, in PLATFORM_FILTER_IDS' order, each with its
 * count. The platform picked stays listed with 0, so it can be seen and
 * changed when the other filters leave it no prompts.
 */
export function platformOptions(
  counts: Record<string, number>,
  allowed: readonly string[],
  picked: string | null = null,
): PlatformOption[] {
  return PLATFORM_FILTER_IDS.filter(
    (id) => (allowed.includes(id) && (counts[id] ?? 0) > 0) || id === picked,
  ).map((id) => ({ id, label: platformFilterLabel(id), count: counts[id] ?? 0 }));
}

/** The prompts tracking the platform picked; all of them with none picked. */
export function platformPrompts<T extends { platforms: readonly string[] }>(
  prompts: T[],
  platform: string | null,
): T[] {
  return platform ? prompts.filter((p) => p.platforms.includes(platform)) : prompts;
}

/**
 * Each prompt and platform's sums over the table's window, as
 * getPromptPlatformFigures reads them. JSON, so it crosses the route.
 */
export interface PlatformFigureRows {
  /** The engines the brand's plan includes, as the Positions dots list them. */
  included: { id: string; label: string }[];
  /**
   * The Visibility, Mentions and Citations sums per prompt and platform.
   * Null with a location picked: they aren't kept per platform and location,
   * so those columns read — rather than show every platform's figures.
   */
  visibility: PromptSummaryRow[] | null;
  /** The Positions sums per prompt id: the window and the period just before it. */
  current: Record<string, PlatformPositionRow[]>;
  previous: Record<string, PlatformPositionRow[]>;
}

/** The table's figures for one platform. */
export interface PlatformFigures {
  visibility: Record<string, PromptVisibilitySummary>;
  positions: Record<string, PromptPositionCell>;
}

/**
 * The columns' figures from one platform's answers: the same reading as the
 * pooled ones (visibilityFigures, buildPositionCell), over that platform's
 * rows only, for the prompts tracking it or answered on it in the window.
 */
export function platformFigures(
  rows: PlatformFigureRows,
  platform: string,
  prompts: readonly { id: string; platforms: readonly string[] }[],
): PlatformFigures {
  const visibility: Record<string, PromptVisibilitySummary> = {};
  if (rows.visibility) {
    const own = rows.visibility.filter((r) => r.platform === platform);
    for (const row of visibilityRowsFromSummaries(own)) {
      visibility[row.prompt_id] = visibilityFigures(row);
    }
    withPreviousScores(visibility, previousScoresFromSummaries(own));
  }

  const positions: Record<string, PromptPositionCell> = {};
  const included = rows.included.filter((p) => p.id === platform);
  for (const prompt of prompts) {
    const current = (rows.current[prompt.id] ?? []).filter((r) => r.platform === platform);
    if (!prompt.platforms.includes(platform) && current.length === 0) continue;
    const previous = (rows.previous[prompt.id] ?? []).filter((r) => r.platform === platform);
    positions[prompt.id] = buildPositionCell(current, previous, included);
  }
  return { visibility, positions };
}
