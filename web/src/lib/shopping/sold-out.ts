/**
 * Sold-out products AI answers still recommend (#4233), as
 * shopping_sold_out_products (00787) finds them. The rule lives there, once:
 * every live variant sold out, pre-orders and backorders counted as in
 * stock. The nightly signals pass (server/src/lib/signals/library/detect.js)
 * reads it too.
 */

/** The days of answers read, whatever the page's range. */
export const SOLD_OUT_DAYS = 7;

/** A source is read every day: stock older than this says its date. */
const STOCK_FRESH_MS = 48 * 60 * 60 * 1000;

export interface InStockAlternative {
  title: string;
  url: string;
}

export interface SoldOutProduct {
  productId: string;
  title: string;
  /** The product's page; null when the catalog has none. */
  url: string | null;
  /** AI answers of the last SOLD_OUT_DAYS that showed it. */
  answers: number;
  platforms: string[];
  /** The prompts it was shown for most, at most two, of `promptCount`. */
  prompts: string[];
  promptCount: number;
  /** Products of the same category in stock, at most three. */
  alternatives: InStockAlternative[];
  /** When its stock was last read; null when unknown. */
  stockAsOf: string | null;
}

export interface SoldOutProducts {
  /** Catalog products an answer showed. */
  shown: number;
  /** Sold-out ones; `products` holds at most 100 of them. */
  total: number;
  products: SoldOutProduct[];
}

const count = (value: unknown) => Math.max(0, Number(value) || 0);
const texts = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v) : [];
const httpUrl = (value: unknown) =>
  typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null;

/** The function's jsonb, checked. */
export function toSoldOutProducts(data: unknown): SoldOutProducts {
  const read = (data ?? {}) as { shown?: unknown; total?: unknown; products?: unknown };
  const rows = Array.isArray(read.products) ? (read.products as Record<string, unknown>[]) : [];
  return {
    shown: count(read.shown),
    total: count(read.total),
    products: rows.map((row) => {
      const prompts = texts(row.prompts);
      const alternatives = Array.isArray(row.alternatives)
        ? (row.alternatives as Record<string, unknown>[])
        : [];
      return {
        productId: String(row.product_id),
        title: String(row.title ?? ''),
        url: httpUrl(row.url),
        answers: count(row.answers),
        platforms: texts(row.platforms),
        prompts,
        promptCount: Math.max(prompts.length, count(row.prompt_count)),
        alternatives: alternatives.flatMap((a) => {
          const url = httpUrl(a.url);
          return url ? [{ title: String(a.title ?? ''), url }] : [];
        }),
        stockAsOf: typeof row.stock_as_of === 'string' ? row.stock_as_of : null,
      };
    }),
  };
}

/** The day the stock was read, when that is too long ago to go unsaid. */
export function staleStockDate(row: SoldOutProduct, now: number): Date | null {
  const at = row.stockAsOf ? new Date(row.stockAsOf) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  return now - at.getTime() > STOCK_FRESH_MS ? at : null;
}
