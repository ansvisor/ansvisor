/**
 * The Content page's monthly usage card (CONTENT-001): new opportunities and
 * briefs are two counters from the plan, renewing together with the
 * subscription. The figures come from GET /api/content/usage; this only
 * decides how they read.
 */

import type { NoPlanMark } from '@/lib/billing/no-plan';

export interface UsageCounter extends NoPlanMark {
  used: number;
  /** -1 means unlimited. */
  limit: number;
  remaining: number;
}

export interface ContentUsage extends NoPlanMark {
  plan: string;
  planName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  opportunities: UsageCounter & {
    /** Most one "+ New" request may ask for: Starter 3, Growth 5. */
    perRequest: number;
    /** What Content › FAQs used of it, and for how many pages (#3867). */
    faqs?: { used: number; pages: number };
    /** Pages whose FAQ is written for one of it; absent while the API is older than the app. */
    faqPagesPerContent?: number;
  };
  briefs: UsageCounter;
}

/**
 * Pages whose FAQ is written for one of the month's content allowance, as
 * server/src/config/faqs.js has it (content-estimate.test.ts compares the two).
 * For what a content pack covers; the usage read brings its own.
 */
export const FAQ_PAGES_PER_CONTENT = 3;

/**
 * How many one "+ New" request may ask for (CONTENT-003): the plan's
 * per-request cap, never more than is left of the month.
 */
export function onDemandMax(usage: ContentUsage | null): number {
  if (!usage) return 0;
  const { perRequest, remaining, limit } = usage.opportunities;
  return limit === -1 ? perRequest : Math.max(0, Math.min(perRequest, remaining));
}

/** What writing the FAQs of `count` more pages uses of the month's content allowance. */
export function faqContentUse(
  { faqs, faqPagesPerContent }: ContentUsage['opportunities'],
  count: number,
) {
  if (!faqPagesPerContent) return 0;
  return Math.ceil(((faqs?.pages ?? 0) + count) / faqPagesPerContent) - (faqs?.used ?? 0);
}

export type UsageTone = 'normal' | 'warning' | 'exhausted' | 'unlimited';

/** Warning from 80% of the limit, exhausted at 100%. */
export const USAGE_WARNING_RATIO = 0.8;

export function usageTone(counter: UsageCounter): UsageTone {
  if (counter.limit === -1) return 'unlimited';
  if (counter.limit <= 0 || counter.used >= counter.limit) return 'exhausted';
  return counter.used / counter.limit >= USAGE_WARNING_RATIO ? 'warning' : 'normal';
}

/**
 * A counter's tone on the usage card. Without an active plan (`noPlan`) its
 * limit reads 0, yet nothing was used up: 'noPlan', never 'exhausted'.
 */
export function counterTone(counter: UsageCounter, noPlan = false): UsageTone | 'noPlan' {
  return noPlan ? 'noPlan' : usageTone(counter);
}

/** Bar width, 0–100. */
export function usagePercent(counter: UsageCounter): number {
  if (counter.limit <= 0) return counter.limit === -1 ? 0 : 100;
  return Math.min(100, Math.round((counter.used / counter.limit) * 100));
}

/** The card is only worth showing when the plan limits at least one counter. */
export function hasContentQuota(usage: ContentUsage | null): usage is ContentUsage {
  return !!usage && (usage.opportunities.limit !== -1 || usage.briefs.limit !== -1);
}
