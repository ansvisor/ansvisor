import type { PortfolioBrand } from '@/lib/portfolio';

/**
 * Portfolio › Work (unified work, PR 7): each brand's work on one screen,
 * for an account with two brands or more, as each brand's Actions counts it:
 * Suggested (the Board's own rule), To do, In progress, done this month and
 * who did it, what was measured, and what's stuck.
 */

export const PORTFOLIO_TABS = ['visibility', 'work'] as const;
export type PortfolioTab = (typeof PORTFOLIO_TABS)[number];

/** The tab an address asks for; Visibility for anything else. */
export function portfolioTabOf(value: string | null | undefined): PortfolioTab {
  return value === 'work' ? 'work' : 'visibility';
}

/** Where a Work row opens: the brand's Actions › Summary. */
export const WORK_BRAND_HOME = '/dashboard/action-center/actions?view=summary';

/** One brand's work; counts are null when its figures couldn't be read. */
export interface PortfolioWorkBrand extends Pick<
  PortfolioBrand,
  'id' | 'name' | 'domain' | 'logoUrl' | 'clientGroup' | 'ownerId'
> {
  /** New, no one took it on (the Board's Suggested column). */
  suggested: number | null;
  /** New and taken on: accepted, assigned or sent by a person. */
  toDo: number | null;
  /** In progress or on hold. */
  inProgress: number | null;
  /** Open, with a task waiting for someone's approval. */
  inReview: number | null;
  /** Completed this month. */
  done: number | null;
  /** Of those, done by an agent on its own (an automated ship). */
  byAgents: number | null;
  /** Of those, with a measured result. */
  measured: number | null;
  /** Open, with no change for a month (stale) or past its due date. */
  stuck: number | null;
  failed: boolean;
}

/** The counts one brand's read returns. */
export interface WorkCounts {
  newTotal: number;
  suggested: number;
  inProgress: number;
  inReview: number;
  done: number;
  byAgents: number;
  measured: number;
  stuck: number;
}

/** A brand's row from its counts: To do is New less Suggested. */
export function workRow(
  base: Pick<PortfolioWorkBrand, 'id' | 'name' | 'domain' | 'logoUrl' | 'clientGroup' | 'ownerId'>,
  counts: WorkCounts | null,
): PortfolioWorkBrand {
  if (!counts) {
    return {
      ...base,
      suggested: null,
      toDo: null,
      inProgress: null,
      inReview: null,
      done: null,
      byAgents: null,
      measured: null,
      stuck: null,
      failed: true,
    };
  }
  return {
    ...base,
    suggested: counts.suggested,
    toDo: Math.max(0, counts.newTotal - counts.suggested),
    inProgress: counts.inProgress,
    inReview: counts.inReview,
    done: counts.done,
    byAgents: Math.min(counts.byAgents, counts.done),
    measured: Math.min(counts.measured, counts.done),
    stuck: counts.stuck,
    failed: false,
  };
}

/** An outcome that says something was read, not that it waits for a reading. */
export function isMeasuredOutcome(outcome: string | null | undefined): boolean {
  return Boolean(outcome) && outcome !== 'pending_measurement';
}

export const WORK_SORTS = ['stuck', 'suggested', 'done', 'name'] as const;
export type WorkSort = (typeof WORK_SORTS)[number];

const n = (value: number | null) => value ?? -1;

/** Most first for a count, then by name; a brand that couldn't be read goes last. */
export function sortWork(
  brands: PortfolioWorkBrand[],
  sort: WorkSort,
  locale: string,
): PortfolioWorkBrand[] {
  const byName = (a: PortfolioWorkBrand, b: PortfolioWorkBrand) =>
    a.name.localeCompare(b.name, locale, { sensitivity: 'base' });
  return [...brands].sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    return n(b[sort]) - n(a[sort]) || byName(a, b);
  });
}

export interface WorkSummary {
  done: number;
  byAgents: number;
  suggested: number;
  /** Brands with something Suggested. */
  suggestedBrands: number;
  inReview: number;
  stuck: number;
}

/** The cards' totals over the brands shown; a brand that couldn't be read adds nothing. */
export function summarizeWork(brands: PortfolioWorkBrand[]): WorkSummary {
  const sum = (pick: (b: PortfolioWorkBrand) => number | null) =>
    brands.reduce((total, b) => total + (pick(b) ?? 0), 0);
  return {
    done: sum((b) => b.done),
    byAgents: sum((b) => b.byAgents),
    suggested: sum((b) => b.suggested),
    suggestedBrands: brands.filter((b) => (b.suggested ?? 0) > 0).length,
    inReview: sum((b) => b.inReview),
    stuck: sum((b) => b.stuck),
  };
}
