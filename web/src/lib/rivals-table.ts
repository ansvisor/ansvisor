/**
 * "You vs. rivals" on Visibility's Overview (owner's mockup, 21 Dec 2026):
 * every tracked brand, yours among them, on one metric, overall and per AI
 * platform. A plain module: the card and its tests import it.
 */
import type { CompetitorComparisonData } from '@/lib/actions/tracking';
import { mentionShares } from '@/lib/insights-summary';

/** The platforms the table opens with (owner, 21 Dec 2026); the rest follow by name. */
export const FIRST_PLATFORMS = ['ChatGPT', 'Gemini', 'Google AI Overviews'] as const;

// No Sentiment: rivals' tone isn't measured, so the tab could only show yours (owner, 21 Dec 2026).
export type RivalMetric = 'visibility' | 'shareOfVoice' | 'position';

export const RIVAL_METRICS: readonly RivalMetric[] = ['visibility', 'shareOfVoice', 'position'];

/**
 * A brand's typical place in the answers that name it, as "#1.4" reads: 1 is
 * named first. From the position factor (the mean of 1/position) that every
 * tracked brand has, so rivals and you are measured alike; it is the harmonic
 * mean of the positions, which an odd late mention moves less than the Avg.
 * position card's plain mean (rivals have no plain mean stored).
 */
export function typicalPosition(positionFactor: number | null): number | null {
  return positionFactor === null || positionFactor <= 0 ? null : 1 / positionFactor;
}

/** ChatGPT, Gemini and Google AI Overviews first, in that order; then the rest by name. */
export function orderPlatforms(platforms: readonly string[]): string[] {
  const first = FIRST_PLATFORMS.filter((p) => platforms.includes(p));
  const rest = platforms
    .filter((p) => !(FIRST_PLATFORMS as readonly string[]).includes(p))
    .sort((a, b) => a.localeCompare(b));
  return [...first, ...rest];
}

export interface RivalRow {
  name: string;
  isOwnBrand: boolean;
  competitorId?: string;
  /** The metric over every platform; null when it isn't measured for this brand. */
  all: number | null;
  /** Per platform, in `platforms`' order; empty when the metric has no split. */
  cells: (number | null)[];
}

export interface RivalTable {
  /** The platform columns; none for a metric read only overall. */
  platforms: string[];
  /** Best first (highest; for position, the lowest place), a brand without a value last. */
  rows: RivalRow[];
}

/**
 * The table for one metric, from the figures the Overview already reads:
 * - visibility: the share of prompts each brand shows up in, overall and per
 *   platform (the leaderboard's and By AI platform's same-denominator rate);
 * - shareOfVoice: each brand's mentions out of every tracked brand's;
 * - position: the typical place in the answers naming it (typicalPosition).
 */
export function rivalTable(data: CompetitorComparisonData, metric: RivalMetric): RivalTable {
  const shares = mentionShares(data.brands);
  const platforms =
    metric === 'visibility' ? orderPlatforms(data.providerRows.map((r) => r.provider)) : [];
  const byProvider = new Map(data.providerRows.map((r) => [r.provider, r]));
  const rows: RivalRow[] = data.brands.map((b, i) => ({
    name: b.name,
    isOwnBrand: b.isOwnBrand,
    competitorId: b.competitorId,
    all:
      metric === 'visibility'
        ? b.visibilityRate
        : metric === 'shareOfVoice'
          ? shares[i]
          : typicalPosition(b.positionFactor),
    cells: platforms.map((p) => {
      const v = byProvider.get(p)?.[b.name];
      return typeof v === 'number' ? v : null;
    }),
  }));
  rows.sort((a, b) => {
    if (a.all === null || b.all === null) {
      if (a.all !== b.all) return a.all === null ? 1 : -1;
    } else if (a.all !== b.all) {
      return metric === 'position' ? a.all - b.all : b.all - a.all;
    }
    // A tie puts your brand first.
    return Number(b.isOwnBrand) - Number(a.isOwnBrand);
  });
  return { platforms, rows };
}
