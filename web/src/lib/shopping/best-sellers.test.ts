import { describe, expect, it } from 'vitest';
import { onOwnSite, pathOnSite, salesSourceConnected, toBestSellers } from './best-sellers';

const product = (over: Record<string, unknown> = {}) => ({
  product_id: 'p1',
  title: 'Aria E2',
  url: 'https://shop.example/aria',
  image: 'https://shop.example/aria.jpg',
  units: '412',
  revenue: '618000.5',
  currency: 'TRY',
  stock: 'in_stock',
  categories: ['Mutfak > Espresso Makineleri'],
  ...over,
});
const prompt = (text: string, answered = true, source_data: unknown = null) => ({
  text,
  answered,
  source_data,
});
const read = (products: unknown[], prompts: unknown[] = []) =>
  toBestSellers({ source: 'store', best: 50, sold_out: 2, unmatched: 3, products, prompts });

describe('toBestSellers', () => {
  it('reads the counts and a product', () => {
    expect(read([product()])).toEqual({
      source: 'store',
      best: 50,
      soldOut: 2,
      unmatched: 3,
      products: [
        {
          productId: 'p1',
          title: 'Aria E2',
          url: 'https://shop.example/aria',
          image: 'https://shop.example/aria.jpg',
          units: 412,
          revenue: 618000.5,
          currency: 'TRY',
          stock: 'in_stock',
          asked: 0,
          waiting: 0,
        },
      ],
    });
  });

  it('never shows revenue the source did not give as 0, nor an address that is no page', () => {
    const [none, zero] = read([
      product({ revenue: null, url: 'javascript:alert(1)', stock: null }),
      product({ revenue: 0 }),
    ]).products;
    expect(none).toMatchObject({ revenue: null, url: null, stock: null });
    expect(zero.revenue).toBeNull();
  });

  it('counts the prompts asked about its category, whatever the word’s ending', () => {
    const [row] = read(
      [product()],
      [
        prompt('en iyi espresso makinesi hangisi'),
        prompt('ev için espresso makineleri'),
        prompt('kahve değirmeni önerisi'),
        prompt('espresso fincanı'),
      ],
    ).products;
    expect(row).toMatchObject({ asked: 2, waiting: 0 });
  });

  it('counts a prompt that names it, or was suggested from it or its category', () => {
    const [row] = read(
      [product()],
      [
        prompt('is the Aria E2 any good'),
        prompt('a gift for a barista', true, { kind: 'catalog_product', product_ids: ['p1'] }),
        prompt('coffee at home', true, {
          kind: 'catalog_category',
          category: 'Mutfak > Espresso Makineleri',
        }),
        prompt('another', true, { kind: 'catalog_product', product_ids: ['p2'] }),
      ],
    ).products;
    expect(row.asked).toBe(3);
  });

  it('keeps a prompt not answered yet apart from one that was asked', () => {
    const [row] = read([product()], [prompt('best espresso makinesi', false)]).products;
    expect(row).toMatchObject({ asked: 0, waiting: 1 });
  });

  it('ties no prompt to a product without a category by an empty name', () => {
    const [row] = read([product({ categories: [] })], [prompt('best coffee')]).products;
    expect(row).toMatchObject({ asked: 0, waiting: 0 });
  });

  it('is empty for nothing', () => {
    expect(toBestSellers(null)).toEqual({
      source: null,
      best: 0,
      soldOut: 0,
      unmatched: 0,
      products: [],
    });
  });
});

describe('salesSourceConnected', () => {
  const ga = (over = {}) => ({
    ga: { configured: true, connected: false, mapped: false, lastDataAt: null, ...over },
  });
  it('is a source whose orders are read, or Analytics', () => {
    expect(salesSourceConnected({ catalog: [{ kind: 'feed_url' }], google: ga() })).toBe(false);
    expect(salesSourceConnected({ catalog: [{ kind: 'woocommerce' }], google: ga() })).toBe(true);
    expect(
      salesSourceConnected({ catalog: [], google: ga({ connected: true, mapped: true }) }),
    ).toBe(true);
    expect(salesSourceConnected({ catalog: [], google: null })).toBe(true);
  });
});

describe('the product’s page', () => {
  it('is the brand’s own only on its sites', () => {
    expect(onOwnSite('https://www.shop.example/a', ['shop.example'])).toBe(true);
    expect(onOwnSite('https://store.shop.example/a', ['https://shop.example/'])).toBe(true);
    expect(onOwnSite('https://myshop.example/a', ['shop.example'])).toBe(false);
    expect(onOwnSite(null, ['shop.example'])).toBe(false);
  });
  it('has a path on the primary site alone', () => {
    expect(pathOnSite('https://www.shop.example/a?x=1', 'shop.example')).toBe('/a');
    expect(pathOnSite('https://market.example/a', 'shop.example')).toBeNull();
    expect(pathOnSite('https://shop.example/a', undefined)).toBeNull();
  });
});
