/**
 * Sentiment by brand on Ansvisor staff's Sentiment page: staff find a brand
 * and turn its sentiment analysis off or on (brands.sentiment_enabled,
 * 00622). Off, tracking saves its answers neutral with no model call and the
 * app hides sentiment for it; the other brands keep theirs. The actions are
 * in lib/actions/staff-brand-sentiment.ts.
 */

/** The most brands a search lists. */
export const BRAND_SEARCH_LIMIT = 10;

/** The fewest letters a search needs: one letter would match half the brands. */
export const MIN_BRAND_QUERY = 2;

/** The most brands with sentiment off the page lists. */
export const SENTIMENT_OFF_LIMIT = 200;

/** A brand as the page lists it. */
export interface StaffSentimentBrand {
  id: string;
  name: string;
  /** Its workspace's name; null when it has none. */
  organizationName: string | null;
  sentimentEnabled: boolean;
}

export type BrandSentimentResult = { ok: true } | { ok: false; reason: 'invalid' | 'not_found' };

/**
 * The ilike pattern for a search, its own % and _ taken literally; null when
 * the query is too short to search.
 */
export function brandSearchPattern(query: unknown): string | null {
  if (typeof query !== 'string') return null;
  const text = query.trim().slice(0, 100);
  if (text.length < MIN_BRAND_QUERY) return null;
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
