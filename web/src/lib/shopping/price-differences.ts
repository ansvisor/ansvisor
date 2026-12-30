/**
 * Prices in AI answers that differ from the catalog (#4232), as
 * shopping_price_differences (00798) finds them. The rule lives there, once:
 * the brand's own cards to its own site, in their country's currency, over 1%
 * from every price the catalog has there, a card answered before the price
 * last changed skipped. The nightly
 * signals pass (server/src/lib/signals/library/detect.js) reads it too.
 */

/** The days read, by date (UTC) with today's, whatever the page's range: an older price says little about today's. */
export const PRICE_DIFFERENCE_DAYS = 7;

export interface PriceDifference {
  productId: string;
  title: string;
  /** The product's page; null when the catalog's link isn't an http(s) address. */
  url: string | null;
  answerPrice: number;
  catalogPrice: number;
  /** The catalog price is a sale price. */
  onSale: boolean;
  currency: string;
  platform: string;
  /** The answer that showed it, for its page. */
  resultId: string;
  seenAt: string;
  /** Days of the last PRICE_DIFFERENCE_DAYS an answer showed another price. */
  days: number;
}

export interface PriceDifferences {
  /** Products whose card price could be compared with the catalog's. */
  compared: number;
  /** Products that differ; `products` holds at most 100 of them. */
  total: number;
  products: PriceDifference[];
}

const count = (value: unknown) => Math.max(0, Number(value) || 0);
const httpUrl = (value: unknown) =>
  typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null;

/** The function's jsonb, checked: a row without both prices is left out. */
export function toPriceDifferences(data: unknown): PriceDifferences {
  const read = (data ?? {}) as { compared?: unknown; total?: unknown; products?: unknown };
  const rows = Array.isArray(read.products) ? (read.products as Record<string, unknown>[]) : [];
  const products = rows
    .map((row) => ({
      productId: String(row.product_id),
      title: String(row.title ?? ''),
      url: httpUrl(row.url),
      answerPrice: Number(row.answer_price),
      catalogPrice: Number(row.catalog_price),
      onSale: row.on_sale === true,
      currency: String(row.currency ?? ''),
      platform: String(row.platform ?? ''),
      resultId: String(row.result_id ?? ''),
      seenAt: String(row.seen_at ?? ''),
      days: count(row.days),
    }))
    .filter((row) => row.answerPrice > 0 && row.catalogPrice > 0);
  return { compared: count(read.compared), total: count(read.total), products };
}

/** How far the answer's price is from the catalog's: 0.18 is 18%, either way. */
export function differenceShare(row: PriceDifference): number {
  return Math.abs(row.answerPrice - row.catalogPrice) / row.catalogPrice;
}
