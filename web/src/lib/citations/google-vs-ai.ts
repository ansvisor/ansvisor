import { citedTitle } from '@/lib/citations/normalize';
import { pagePathKey } from '@/lib/page-path-key';

/**
 * Citations › Google vs AI (#3481): each of the brand's pages with its Google
 * figures from Search Console and its citations in tracked AI answers over the
 * same 28 days, and a label saying which side it is strong on. The pages come
 * from citation_google_vs_ai (00686); the matching and the rule are here,
 * where they are tested. Pure.
 */

/** Google's first page: an average position at or above it ranks there. */
export const GOOGLE_STRONG_POSITION = 10;
/** Clicks over the 28 days for a page to count as winning on Google. */
export const GOOGLE_STRONG_MIN_CLICKS = 10;
/** Citations over the 28 days for a page to count as cited by AI. */
export const AI_STRONG_MIN_CITATIONS = 1;

/** One page's Search Console figures, as citation_google_vs_ai returns them. */
export interface GoogleVsAiGoogleRow {
  /** lower(normalize_page_path(page)): gsc_page_stats.page_key. */
  key: string;
  page: string;
  clicks: number;
  impressions: number;
  /** Impression-weighted average position; null without impressions. */
  position: number | null;
}

/** One cited address on the brand's own domains. */
export interface GoogleVsAiCitedRow {
  url: string;
  title: string | null;
  citations: number;
  /** Answers citing it. */
  answers: number;
  /** Platforms whose answers cited it. */
  platforms: number;
}

/** Which side a page is strong on. */
export type GoogleVsAiLabel = 'both' | 'googleOnly' | 'aiOnly' | 'neither';

export interface GoogleVsAiPage {
  /** The page as both sides key it: lower(normalize_page_path(url)). */
  key: string;
  /** The address to show and open: Search Console's, else the most cited. */
  url: string;
  title: string | null;
  /** Null when Search Console has no impressions for the page. */
  google: { clicks: number; impressions: number; position: number | null } | null;
  ai: { citations: number; answers: number; platforms: number };
  label: GoogleVsAiLabel;
}

/** Ranks on Google's first page and brings clicks. */
export function strongOnGoogle(google: GoogleVsAiPage['google']): boolean {
  return (
    google !== null &&
    google.position !== null &&
    google.position <= GOOGLE_STRONG_POSITION &&
    google.clicks >= GOOGLE_STRONG_MIN_CLICKS
  );
}

/** Cited by tracked AI answers. */
export function strongOnAi(ai: GoogleVsAiPage['ai']): boolean {
  return ai.citations >= AI_STRONG_MIN_CITATIONS;
}

export function labelOf(page: Pick<GoogleVsAiPage, 'google' | 'ai'>): GoogleVsAiLabel {
  const google = strongOnGoogle(page.google);
  const ai = strongOnAi(page.ai);
  if (google && ai) return 'both';
  if (google) return 'googleOnly';
  if (ai) return 'aiOnly';
  return 'neither';
}

/**
 * The two sides as one list of pages. A cited address is keyed as Search
 * Console's pages are (pagePathKey = lower(normalize_page_path)), so
 * `/guide/`, `/Guide?utm_source=x` and `https://www.site.com/guide#top` are
 * one page; addresses of one page add up their citations and answers, and the
 * page keeps the most platforms any of them had (answers aren't stored per
 * platform).
 */
export function mergeGoogleVsAi(
  google: readonly GoogleVsAiGoogleRow[],
  cited: readonly GoogleVsAiCitedRow[],
): GoogleVsAiPage[] {
  const pages = new Map<string, GoogleVsAiPage>();
  for (const row of google) {
    const key = row.key || pagePathKey(row.page);
    const known = pages.get(key);
    if (known?.google) {
      // Two keys Postgres kept apart that read as one here: add them up.
      const impressions = known.google.impressions + row.impressions;
      known.google = {
        clicks: known.google.clicks + row.clicks,
        impressions,
        position:
          impressions > 0
            ? Math.round(
                (((known.google.position ?? 0) * known.google.impressions +
                  (row.position ?? 0) * row.impressions) /
                  impressions) *
                  10,
              ) / 10
            : null,
      };
      continue;
    }
    pages.set(key, {
      key,
      url: row.page,
      title: null,
      google: { clicks: row.clicks, impressions: row.impressions, position: row.position },
      ai: { citations: 0, answers: 0, platforms: 0 },
      label: 'neither',
    });
  }

  const mostCited = new Map<string, number>();
  for (const row of cited) {
    const key = pagePathKey(row.url);
    let page = pages.get(key);
    if (!page) {
      page = {
        key,
        url: row.url,
        title: null,
        google: null,
        ai: { citations: 0, answers: 0, platforms: 0 },
        label: 'neither',
      };
      pages.set(key, page);
    }
    page.ai = {
      citations: page.ai.citations + row.citations,
      answers: page.ai.answers + row.answers,
      platforms: Math.max(page.ai.platforms, row.platforms),
    };
    if (row.citations > (mostCited.get(key) ?? -1)) {
      mostCited.set(key, row.citations);
      const title = citedTitle(row.url, row.title).trim();
      if (title) page.title = title;
      if (!page.google) page.url = row.url;
    }
  }

  for (const page of pages.values()) page.label = labelOf(page);
  return [...pages.values()];
}

const LABEL_ORDER: Record<GoogleVsAiLabel, number> = {
  googleOnly: 0,
  aiOnly: 1,
  both: 2,
  neither: 3,
};

/**
 * The default order: Google only first, the most Google clicks first (the
 * pages to improve first); then AI only, the most cited first; then strong on
 * both, the most clicks first.
 */
export function compareGoogleVsAi(a: GoogleVsAiPage, b: GoogleVsAiPage): number {
  const byLabel = LABEL_ORDER[a.label] - LABEL_ORDER[b.label];
  if (byLabel !== 0) return byLabel;
  const clicks = (b.google?.clicks ?? 0) - (a.google?.clicks ?? 0);
  const citations = b.ai.citations - a.ai.citations;
  const first = a.label === 'aiOnly' ? citations : clicks;
  const second = a.label === 'aiOnly' ? clicks : citations;
  return first || second || a.key.localeCompare(b.key);
}

export interface GoogleVsAiTotals {
  /** Pages listed: strong on at least one side. */
  pages: number;
  googleOnly: number;
  aiOnly: number;
  both: number;
  /** Pages weak on both, counted and not listed. */
  neither: number;
  /** Google clicks of the Google-only pages over the 28 days. */
  googleOnlyClicks: number;
}

export function googleVsAiTotals(pages: readonly GoogleVsAiPage[]): GoogleVsAiTotals {
  const totals: GoogleVsAiTotals = {
    pages: 0,
    googleOnly: 0,
    aiOnly: 0,
    both: 0,
    neither: 0,
    googleOnlyClicks: 0,
  };
  for (const page of pages) {
    totals[page.label] += 1;
    if (page.label !== 'neither') totals.pages += 1;
    if (page.label === 'googleOnly') totals.googleOnlyClicks += page.google?.clicks ?? 0;
  }
  return totals;
}
