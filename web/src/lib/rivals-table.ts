/**
 * "You vs. rivals" on Visibility's Overview (owner's mockup, 21 Dec 2026):
 * every tracked brand, yours among them, on one metric, overall and per AI
 * platform. A plain module: the card and its tests import it.
 */
import type { CompetitorComparisonData } from '@/lib/actions/tracking';
import { mentionShares } from '@/lib/insights-summary';

/** The platforms the table opens with (owner, 21 Dec 2026); the rest follow by name. */
export const FIRST_PLATFORMS = ['ChatGPT', 'Gemini', 'Google AI Overviews'] as const;

export type RivalMetric = 'visibility' | 'shareOfVoice' | 'position' | 'sentiment';

export const RIVAL_METRICS: readonly RivalMetric[] = [
  'visibility',
  'shareOfVoice',
  'position',
  'sentiment',
];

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
  /** Highest first, a brand without a value last. */
  rows: RivalRow[];
}

/**
 * The table for one metric, from the figures the Overview already reads:
 * - visibility: the share of prompts each brand shows up in, overall and per
 *   platform (the leaderboard's and By AI platform's same-denominator rate);
 * - shareOfVoice: each brand's mentions out of every tracked brand's;
 * - position: the position factor (mean of 1/position) of the answers naming it;
 * - sentiment: yours only: rivals' tone isn't measured.
 */
export function rivalTable(
  data: CompetitorComparisonData,
  metric: RivalMetric,
  netSentiment: number | null = null,
): RivalTable {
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
          : metric === 'position'
            ? b.positionFactor
            : b.isOwnBrand
              ? netSentiment
              : null,
    cells: platforms.map((p) => {
      const v = byProvider.get(p)?.[b.name];
      return typeof v === 'number' ? v : null;
    }),
  }));
  rows.sort((a, b) => {
    if (a.all === null || b.all === null) {
      if (a.all !== b.all) return a.all === null ? 1 : -1;
    } else if (a.all !== b.all) {
      return b.all - a.all;
    }
    // A tie puts your brand first.
    return Number(b.isOwnBrand) - Number(a.isOwnBrand);
  });
  return { platforms, rows };
}
