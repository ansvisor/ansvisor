import type { ConversionGoal } from '@/lib/content/conversions';

/**
 * Thank-you pages (00616), in Settings › Brands › Tracking › Conversions
 * from AI visits: a part of an address and a goal. When a visitor the
 * snippet follows (an AI visitor, with conversions on) reaches a page whose
 * path and query string contain it, the server counts a conversion of the
 * goal (server lib/thank-you-pages.js), with no code on the site, and a page
 * saved counts on the last 30 days' stored pageviews too. The rules the
 * card and its server actions share.
 */

/** Pages a brand has at most (00616's trigger). */
export const THANK_YOU_PAGE_LIMIT = 20;

/** The days the card counts each page's conversions over. */
export const THANK_YOU_COUNT_DAYS = 30;

/** The longest part of an address a page takes. */
export const URL_CONTAINS_MAX = 200;

/** The most a fixed value is, as a conversion's value (server traffic-events.js). */
export const FIXED_VALUE_MAX = 1_000_000_000;

export const THANK_YOU_GOALS: readonly ConversionGoal[] = [
  'signup',
  'demo',
  'order',
  'booking',
  'newsletter',
  'custom',
];

/** The currencies a fixed value is offered in; any three-letter code is kept. */
export const FIXED_VALUE_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'TRY',
  'CAD',
  'AUD',
  'CHF',
  'JPY',
  'INR',
  'BRL',
  'MXN',
  'PLN',
  'SEK',
  'AED',
] as const;

export interface ThankYouPage {
  id: string;
  /** The part of the address as typed ("/thank-you"). */
  urlContains: string;
  goal: ConversionGoal;
  /** A fixed value written on each conversion, with its currency; null without one. */
  value: number | null;
  currency: string | null;
  /** Its conversions in the last THANK_YOU_COUNT_DAYS days. */
  conversions: number;
}

export type ThankYouPageError = 'empty' | 'tooLong' | 'tooBroad' | 'goal' | 'value';

export function isThankYouGoal(value: unknown): value is ConversionGoal {
  return typeof value === 'string' && (THANK_YOU_GOALS as readonly string[]).includes(value);
}

/** A part of an address decoded where it can be, as the database's url_decode_safe. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * How the part is compared (00616's thank_you_page_key): decoded, lowercased,
 * without a #fragment, and without the path's trailing slash, its query
 * string kept.
 */
export function thankYouPageKey(urlContains: string): string {
  const text = decoded(urlContains.trim().split('#')[0]).toLowerCase();
  const query = text.indexOf('?');
  return query >= 0
    ? `${text.slice(0, query).replace(/\/+$/, '')}${text.slice(query)}`
    : text.replace(/\/+$/, '');
}

/**
 * The part of an address as typed, cleaned for saving: trimmed, a whole
 * address pasted kept to its path and query string (never the host), the
 * #fragment dropped. Too broad when nothing but slashes and signs is left
 * ("/" would match every page).
 */
export function cleanUrlContains(raw: string): { value: string } | { error: ThankYouPageError } {
  let text = raw.trim();
  if (!text) return { error: 'empty' };
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      text = decoded(`${url.pathname}${url.search}`);
    } catch {
      // Not a whole address after all: kept as typed.
    }
  }
  text = text.split('#')[0].trim();
  if (text.length > URL_CONTAINS_MAX) return { error: 'tooLong' };
  if (text.length < 2 || !/[\p{L}\p{N}]/u.test(thankYouPageKey(text))) {
    return { error: 'tooBroad' };
  }
  return { value: text };
}

/**
 * A fixed value as typed, with its currency: empty is none (null and null);
 * otherwise an amount from 0 to FIXED_VALUE_MAX, cents at most, in a
 * three-letter currency. Undefined when it isn't one.
 */
export function parseFixedValue(
  value: unknown,
  currency: unknown,
): { value: number | null; currency: string | null } | undefined {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (text === '') return { value: null, currency: null };
  if (!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(text)) return undefined;
  const amount = Number(text.replace(',', '.'));
  if (!Number.isFinite(amount) || amount < 0 || amount > FIXED_VALUE_MAX) return undefined;
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(code)) return undefined;
  return { value: amount, currency: code };
}

/** How a page's part reads in the card: decoded where it can be ("/teşekkürler"). */
export function urlContainsLabel(urlContains: string): string {
  return decoded(urlContains);
}

/** An order page without a fixed value: its conversions carry no amount. */
export function needsAmount(page: Pick<ThankYouPage, 'goal' | 'value'>): boolean {
  return page.goal === 'order' && page.value === null;
}

/** The pages' rows and their counts, as the database gives them. */
export interface ThankYouPageRow {
  id: string;
  url_contains: string;
  goal: string;
  value: number | string | null;
  currency: string | null;
}

export function thankYouPageOf(row: ThankYouPageRow, conversions = 0): ThankYouPage | null {
  if (!isThankYouGoal(row.goal) || typeof row.url_contains !== 'string') return null;
  const value = row.value === null || row.value === undefined ? null : Number(row.value);
  return {
    id: row.id,
    urlContains: row.url_contains,
    goal: row.goal,
    value: value !== null && Number.isFinite(value) ? value : null,
    currency: value !== null ? (row.currency ?? null) : null,
    conversions: Math.max(0, Math.round(conversions)),
  };
}

/** The card's pages from their rows and thank_you_page_counts' rows, in their order. */
export function parseThankYouPages(
  rows: ThankYouPageRow[],
  counts: { rule_id: string; conversions: number | string }[],
): ThankYouPage[] {
  const byPage = new Map(counts.map((c) => [c.rule_id, Number(c.conversions) || 0]));
  return rows.flatMap((row) => {
    const page = thankYouPageOf(row, byPage.get(row.id) ?? 0);
    return page ? [page] : [];
  });
}
