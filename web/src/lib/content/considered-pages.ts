import type {
  ConsideredPage,
  ContentOpportunityDecision,
  ContentOpportunitySourceData,
} from '@/types';

/** The decisions whose card shows the pages weighed and set aside (#2394). */
const SHOWN_FOR: ContentOpportunityDecision[] = ['create', 'expand', 'refresh'];

/**
 * The pages an opportunity weighed and set aside, for its card: the ones the
 * decision acts on are listed above it already. None for a decision that
 * doesn't show them, or a row made before they were recorded.
 */
export function pagesSetAside(
  decision: ContentOpportunityDecision | null | undefined,
  sourceData: ContentOpportunitySourceData,
): ConsideredPage[] {
  if (!decision || !SHOWN_FOR.includes(decision)) return [];
  const pages = Array.isArray(sourceData.consideredPages) ? sourceData.consideredPages : [];
  return pages.filter((p) => p && typeof p.url === 'string' && p.url && !p.chosen);
}

/** A page address safe to link to: http(s) only, anything else is shown as text. */
export function pageHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}
