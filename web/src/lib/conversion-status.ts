import type { ConversionGoal } from '@/lib/content/conversions';

/**
 * Whether a brand's conversions work (00615), for the conversions card in
 * Settings › Brands › Tracking: when the server last took an event from its
 * tag with conversions, its latest conversion from an AI visit and the count
 * of the last 30 days, and its latest test from the card's Test link. The
 * snippet's test mode is the server's (tracking-script.js); a test is never
 * stored as a conversion, only on the brand.
 */

/** The address parameter that starts the snippet's test mode. */
export const TEST_PARAM = 'ansvisor_test';

/** How long the card shows a test's conversion. */
export const TEST_SHOWN_MS = 24 * 60 * 60 * 1000;

/** The window the card counts conversions over. */
export const CONVERSION_COUNT_DAYS = 30;

const GOALS: readonly ConversionGoal[] = [
  'signup',
  'demo',
  'order',
  'booking',
  'newsletter',
  'custom',
];

function isGoal(value: unknown): value is ConversionGoal {
  return typeof value === 'string' && (GOALS as readonly string[]).includes(value);
}

export interface ConversionStatus {
  /** When the server last took an event from the tag with conversions; null: never. */
  tagSeenAt: string | null;
  /** The latest conversion from an AI visit, or null. */
  lastConversion: { at: string; goal: ConversionGoal; path: string; source: string } | null;
  /** Conversions from AI visits in the last CONVERSION_COUNT_DAYS days. */
  conversionCount: number;
  /** The latest test conversion, while TEST_SHOWN_MS lasts; null otherwise. */
  test: { at: string; goal: ConversionGoal; path: string } | null;
}

/** The rows the status is read from, as the database gives them. */
export interface ConversionStatusRows {
  brand: {
    conversion_tag_seen_at: string | null;
    conversion_test_at: string | null;
    conversion_test_goal: string | null;
    conversion_test_path: string | null;
  } | null;
  latest: { occurred_at: string; goal: string | null; url: string; first_source: string } | null;
  count: number | null;
}

/** A page's path from its stored address (origin and path), or the address itself. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname || '/';
  } catch {
    return url;
  }
}

/** The card's status from its rows, `now` deciding whether a test still shows. */
export function parseConversionStatus(rows: ConversionStatusRows, now: number): ConversionStatus {
  const { brand, latest } = rows;
  const testAt = brand?.conversion_test_at ?? null;
  const testGoal = brand?.conversion_test_goal;
  return {
    tagSeenAt: brand?.conversion_tag_seen_at ?? null,
    lastConversion:
      latest && isGoal(latest.goal)
        ? {
            at: latest.occurred_at,
            goal: latest.goal,
            path: pathOf(latest.url),
            source: latest.first_source,
          }
        : null,
    conversionCount: Math.max(0, rows.count ?? 0),
    test:
      testAt && isGoal(testGoal) && now - Date.parse(testAt) < TEST_SHOWN_MS
        ? { at: testAt, goal: testGoal, path: brand?.conversion_test_path ?? '/' }
        : null,
  };
}

/**
 * The address the card's Test link opens: the brand's site as its domain
 * was added (a path in it kept), with TEST_PARAM. Null without a domain, or
 * with one that isn't a web address.
 */
export function conversionTestUrl(domain: string | null | undefined): string | null {
  const raw = (domain ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!url.hostname) return null;
    url.hash = '';
    url.searchParams.set(TEST_PARAM, '1');
    return url.toString();
  } catch {
    return null;
  }
}
