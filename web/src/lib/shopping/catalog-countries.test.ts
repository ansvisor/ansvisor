import { describe, expect, it } from 'vitest';
import type { CatalogCounts } from '@/lib/catalog';
import { catalogCountries } from './catalog-countries';
import type { CatalogProductRow } from './products';

const product = (
  id: string,
  source: string,
  countries: string[] | null,
  currency = 'USD',
): CatalogProductRow => ({
  id,
  title: `Boot ${id}`,
  url: null,
  productType: null,
  brand: null,
  description: null,
  image: null,
  category: null,
  price: 79,
  currency,
  inStock: true,
  hasGtin: true,
  source,
  offers: [{ countries, currency, price: 79 }],
});
const source = (id: string, kind: string, countriesRead?: boolean) => ({
  id,
  kind,
  lastCounts: { ...(countriesRead ? { countriesRead } : {}) } as CatalogCounts,
});

describe('catalogCountries', () => {
  it('says a product of a feed read for countries misses one', () => {
    const read = catalogCountries(
      [product('a', 'src_f1', null), product('b', 'src_f1', ['US'])],
      [source('f-1', 'feed_url', true)],
    );
    expect(read).toMatchObject({ checked: 2, ok: 1, missing: { products: 1 } });
  });

  it("doesn't, when the feed hasn't been read for them yet", () => {
    const read = catalogCountries(
      [product('a', 'src_f1', null)],
      [source('f-1', 'feed_url'), source('f-2', 'upload')],
    );
    expect(read).toMatchObject({ checked: 0, unread: 1, missing: { products: 0 } });
  });

  it("never checks a store's or Merchant Center's products", () => {
    const read = catalogCountries(
      [product('a', 'src_s1', null), product('b', 'src_m1', null, 'EUR')],
      [source('s-1', 'shopify', true), source('m-1', 'merchant_center')],
    );
    expect(read).toMatchObject({ checked: 0, unread: 0, notGiven: 2 });
  });

  it('still checks what an earlier read kept when the last one failed', () => {
    const read = catalogCountries(
      [product('a', 'src_f1', ['UK'])],
      [{ id: 'f-1', kind: 'feed_url', lastCounts: null }],
    );
    expect(read.invalid.codes[0]).toMatchObject({ code: 'UK', meant: 'GB' });
  });
});
