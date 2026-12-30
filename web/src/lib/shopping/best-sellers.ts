import { categoryWords } from '@/lib/shopping/categories';
import { googleSourceStatus } from '@/lib/traffic-sources';

/**
 * "Best sellers AI never shows" (#4262), a view of the Products table: of
 * the catalog's products that sold most, those no AI answer showed on a
 * product card, as shopping_best_sellers (00806) finds them, each with the
 * prompts that ask about it. Its period is its own: the last
 * BEST_SELLER_DAYS days on every platform and in every region, whatever the
 * page's filters, since "never shown" on one platform or in one week would
 * say less than it seems to.
 */

/** The days of sales and answers read, whatever the page's range. */
export const BEST_SELLER_DAYS = 30;
/** The best-selling products looked at. */
export const BEST_SELLERS = 50;

/** Where the units come from: one source, never two added up (00806 says which wins). */
export type SalesSource = 'store' | 'analytics' | 'marketplace';

export interface BestSeller {
  productId: string;
  title: string;
  /** The product's page; null when the catalog has none. */
  url: string | null;
  image: string | null;
  units: number;
  /** Null when the source gives none: never 0. */
  revenue: number | null;
  currency: string | null;
  /** Null when the catalog doesn't say, or for a pre-order. */
  stock: 'in_stock' | 'low' | null;
  /** Prompts about its category, or itself, that were asked in these days. */
  asked: number;
  /** Such prompts with no answer in these days yet. */
  waiting: number;
}

export interface BestSellers {
  /** Null when no source has a sale in these days. */
  source: SalesSource | null;
  /** The best sellers looked at: BEST_SELLERS, or fewer when fewer sold. */
  best: number;
  /** Those never shown that are sold out in every variant: not in `products`. */
  soldOut: number;
  /** Sold products the catalog doesn't have. */
  unmatched: number;
  products: BestSeller[];
}

interface AskedPrompt {
  words: string[];
  answered: boolean;
  category: string | null;
  productIds: string[];
}

const SOURCES: readonly SalesSource[] = ['store', 'analytics', 'marketplace'];
const count = (value: unknown) => Math.max(0, Number(value) || 0);
const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const list = (value: unknown) =>
  Array.isArray(value) ? (value as Record<string, unknown>[]) : ([] as Record<string, unknown>[]);
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v) : [];
const httpUrl = (value: unknown) =>
  typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null;

/** Letters two forms of a word share at least, and as a part of the longer one. */
const SHARED_LETTERS = 5;
const SHARED_PART = 0.6;

/**
 * Whether two words are one in another form: the same, or the same opening
 * for most of the longer one ("makinesi" and "makineleri"). Languages with
 * long endings, such as Turkish, would else read as never asked.
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
  return shared >= SHARED_LETTERS && shared >= SHARED_PART * Math.max(a.length, b.length);
}

const hasWords = (prompt: readonly string[], words: readonly string[]) =>
  words.length > 0 && words.every((word) => prompt.some((other) => sameWord(word, other)));

/**
 * The function's jsonb, checked, each product with the prompts that ask
 * about it. No prompt is tied to a product when it's typed, so one counts
 * when it was suggested from the product or its category (prompts.source_data,
 * 00525), or has every word of its category's last level or of its title.
 */
export function toBestSellers(data: unknown): BestSellers {
  const read = (data ?? {}) as Record<string, unknown>;
  const prompts: AskedPrompt[] = list(read.prompts).map((row) => {
    const from = (row.source_data ?? {}) as Record<string, unknown>;
    return {
      words: categoryWords(text(row.text) ?? ''),
      answered: row.answered === true,
      category: text(from.category),
      productIds: strings(from.product_ids),
    };
  });
  return {
    source: SOURCES.find((source) => source === read.source) ?? null,
    best: count(read.best),
    soldOut: count(read.sold_out),
    unmatched: count(read.unmatched),
    products: list(read.products).map((row) => {
      const productId = String(row.product_id);
      const title = String(row.title ?? '');
      const categories = strings(row.categories);
      const names = [title, ...categories.map((name) => name.split('>').at(-1)!)].map(
        categoryWords,
      );
      const about = prompts.filter(
        (prompt) =>
          prompt.productIds.includes(productId) ||
          (prompt.category !== null && categories.includes(prompt.category)) ||
          names.some((words) => hasWords(prompt.words, words)),
      );
      const revenue = Number(row.revenue);
      const asked = about.filter((prompt) => prompt.answered).length;
      return {
        productId,
        title,
        url: httpUrl(row.url),
        image: httpUrl(row.image),
        units: count(row.units),
        revenue: revenue > 0 ? revenue : null,
        currency: text(row.currency),
        stock: row.stock === 'in_stock' || row.stock === 'low' ? row.stock : null,
        asked,
        waiting: about.length - asked,
      };
    }),
  };
}

/** The catalog sources whose orders are read (the connectors' syncOrders). */
const ORDER_KINDS = new Set(['woocommerce', 'trendyol', 'hepsiburada', 'n11']);

/**
 * Whether the brand has a source of sales connected. True when Google's
 * state couldn't be read: the view doesn't ask to connect what may be.
 */
export function salesSourceConnected(sources: {
  catalog: readonly { kind: string }[] | null;
  google: { ga: Parameters<typeof googleSourceStatus>[0] } | null;
}): boolean {
  if (sources.catalog?.some((source) => ORDER_KINDS.has(source.kind))) return true;
  if (!sources.google) return true;
  return ['connected', 'syncing'].includes(googleSourceStatus(sources.google.ga));
}

const hostOf = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[/?#].*$/, '');

/** Whether the page is on one of the brand's sites: a marketplace's listing isn't. */
export function onOwnSite(url: string | null, domains: readonly string[]): url is string {
  if (!url) return false;
  const host = hostOf(url);
  return domains.map(hostOf).some((own) => own && (host === own || host.endsWith(`.${own}`)));
}

/** The page's path on the brand's primary site, or null when it's elsewhere. */
export function pathOnSite(url: string | null, domain: string | undefined): string | null {
  if (!url || !domain || hostOf(url) !== hostOf(domain)) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}
