import type { ContentOpportunity } from '@/types';
import { opportunityPageType } from './asset-types';
import { refreshYears } from './current-year';
import type { DraftMethod, PageImportError, PageType } from './drafts';
import { opportunityStart } from './opportunity-start';
import { pagePath } from './overlap';
import { detectPageType, type SiteType } from './page-types';
import { startPageType } from './start';

/** The draft Write this starts for an opportunity, as Start would open it. */
export interface WriteThisStart {
  method: DraftMethod;
  title: string;
  pageType: PageType;
  /** The page it works on, for an opportunity on an existing page; null for a new page. */
  page: { url: string; title: string | null } | null;
}

/**
 * Write this (customer priorities item 9): the draft New content's Start
 * opens for an opportunity, without its steps. A new page takes the brief's
 * suggested title, else the opportunity's, and the page type the
 * opportunity names, else the one its title reads as. An opportunity on an
 * existing page (optimize, expand, refresh, consolidate or defend) works on
 * that page: its title, and the type its address or title shows, else the
 * opportunity's.
 */
export function writeThisStart(
  opportunity: Pick<ContentOpportunity, 'id' | 'title' | 'decision' | 'sourceData' | 'brief'>,
  siteType: SiteType,
  /** A page of the brand's to expand instead of the new page (similarPages), picked in the dialog. */
  expand: WriteThisPage | null = null,
): WriteThisStart {
  const newPage = writeThisNewPage(opportunity, siteType);
  const page = opportunityStart(opportunity).page ?? expand;
  if (!page) return newPage;
  const { pageType } = newPage;
  return {
    method: 'optimize',
    title: page.title || pagePath(page.url),
    pageType: detectPageType({ url: page.url, title: page.title }, siteType) ?? pageType,
    page,
  };
}

/**
 * The new page Write this writes for an opportunity: the brief's suggested
 * title, else the opportunity's, and the page type the opportunity names,
 * else the one its title reads as. Also what it writes when the existing
 * page it works on can't be read (startWriteThis).
 */
export function writeThisNewPage(
  opportunity: Pick<ContentOpportunity, 'title' | 'sourceData' | 'brief'>,
  siteType: SiteType,
): WriteThisStart {
  const suggested = opportunity.brief?.suggestedTitle?.trim();
  const title = suggested || refreshYears(opportunity.title);
  const pageType =
    opportunityPageType(opportunity.sourceData?.assets?.[0]?.type, siteType) ??
    startPageType({ title }, siteType).pageType;
  return { method: 'create', title, pageType, page: null };
}

/** Why a page couldn't be read, in the words a toast gives it. */
export type PageUnreadReason =
  | 'blocked'
  | 'timeout'
  | 'missing'
  | 'offSite'
  | 'notPage'
  | 'tooLarge'
  | 'other';

/** A page read's failure as the reason a person is told. */
export function pageUnreadReason(error: PageImportError, status?: number): PageUnreadReason {
  if (error === 'timeout') return 'timeout';
  if (error === 'off_site') return 'offSite';
  if (error === 'not_html') return 'notPage';
  if (error === 'too_large') return 'tooLarge';
  if (error === 'http_error' && (status === 404 || status === 410)) return 'missing';
  if (error === 'http_error' && [401, 403, 429, 503].includes(status ?? 0)) return 'blocked';
  return 'other';
}

export type WriteThisPage = { url: string; title: string | null };

/** The most similar pages Write this offers to expand. */
export const MAX_SIMILAR_PAGES = 3;

/**
 * The brand's pages like a new page's topic: the ones the opportunity
 * weighed and set aside (#2394), with the model's reason, best first. Write
 * this offers to expand one instead; the opportunity stays as it is (item
 * 10). None for an opportunity on an existing page.
 */
export function similarPages(
  opportunity: Pick<ContentOpportunity, 'id' | 'decision' | 'sourceData'>,
): (WriteThisPage & { reason: string | null })[] {
  if (opportunityStart(opportunity).page) return [];
  const seen = new Set<string>();
  return (opportunity.sourceData?.consideredPages ?? [])
    .filter((p) => p?.url && !seen.has(p.url) && seen.add(p.url))
    .slice(0, MAX_SIMILAR_PAGES)
    .map((p) => ({ url: p.url, title: p.title || null, reason: p.reason ?? null }));
}

/** How many prompts the brief is built from, when the opportunity says. */
export function writeThisPrompts(
  opportunity: Pick<ContentOpportunity, 'clusterId' | 'sourceData'>,
): number | null {
  if (opportunity.sourceData?.fromAction) return null;
  if (!opportunity.clusterId) return 1;
  return opportunity.sourceData?.prompts?.length || null;
}
