import { describe, expect, it } from 'vitest';
import { isStoreSite, looksLikeStorePage } from './stores';

/**
 * Stores among the cited sites (Outreach list): a store's, a marketplace's or
 * a company's own site, known from the role the source signals read (00579)
 * or, without one, from its cited pages' addresses and titles.
 */

const page = (url: string, title = '') => ({ url, title });

describe('looksLikeStorePage', () => {
  it("reads a product, listing or category page's address as a store's", () => {
    for (const url of [
      'https://shop.example/products/ridge-28',
      'https://shop.example/tr/urun/kosu-ayakkabisi-123',
      'https://shop.example/produkt/wanderschuh',
      'https://market.example/Some-Name/dp/B0ABCDEF12',
      'https://market.example/itm/1234567890',
      'https://market.example/ip/some-item/123456',
      'https://market.example/listing/987654/handmade-mug',
      'https://market.example/erkek-spor-ayakkabi-p-123456789',
      'https://market.example/ayakkabi-p-HBCV00000ABCDE',
      'https://shop.example/collections/hiking-boots',
      'https://shop.example/product-category/jackets/',
      'https://shop.example/kategori/bebek-arabasi',
      'https://shop.example/shop',
    ]) {
      expect(looksLikeStorePage(page(url)), url).toBe(true);
    }
  });

  it("doesn't read a post, an article or a blog's own section as a store's", () => {
    for (const url of [
      'https://letters.example/p/why-we-switched',
      'https://blog.example/category/news',
      'https://blog.example/blog/collections/our-favourite-tools',
      'https://news.example/2026/10/best-running-shoes',
      'https://saas.example/products',
      'https://guides.example/how-to-choose-a-stroller',
      'not a url',
    ]) {
      expect(looksLikeStorePage(page(url)), url).toBe(false);
    }
  });

  it('reads a title only a store writes, in any case and with or without accents', () => {
    for (const title of [
      'Erkek Mont Modelleri ve Fiyatları | Example',
      'ERKEK MONT MODELLERİ VE FİYATLARI',
      'Koşu Ayakkabısı Satın Al - Example',
      'Running shoes – Free shipping',
      'Wanderschuhe online kaufen | Example',
      'Chaussures de randonnée – Livraison gratuite',
      'Zapatillas – Envío gratis',
      'Buty do biegania – Kup online',
      'ランニングシューズ 送料無料 公式通販',
      '러닝화 무료배송',
      'أحذية الجري – تسوق الآن',
      '跑鞋 包邮',
    ]) {
      expect(looksLikeStorePage(page('https://site.example/x', title)), title).toBe(true);
    }
  });

  it('leaves a guide, a review or a news title that only mentions buying or prices', () => {
    for (const title of [
      'Laptop satın alma rehberi',
      'Altın fiyatları bugün ne kadar?',
      'The best laptops to buy in 2026',
      'Laptop kaufen: der Ratgeber',
      'Qué portátil comprar este año',
    ]) {
      expect(looksLikeStorePage(page('https://site.example/x', title)), title).toBe(false);
    }
  });
});

describe('isStoreSite', () => {
  const storePages = [
    page('https://shop.example/urun/a'),
    page('https://shop.example/b', 'Bot Modelleri ve Fiyatları'),
  ];
  const articles = [
    page('https://site.example/how-to-pick', 'How to pick boots'),
    page('https://site.example/boots-guide', 'A boots guide'),
  ];

  it('follows the role the source signals read when it has one', () => {
    expect(isStoreSite({ category: 'other', role: 'commerce', pages: articles })).toBe(true);
    for (const role of ['publication', 'community', 'social', 'review', 'reference']) {
      expect(isStoreSite({ category: 'other', role, pages: storePages }), role).toBe(false);
    }
  });

  it('reads the pages without a role, or with an unknown one: at least half must read so', () => {
    for (const role of [undefined, null, 'unknown']) {
      expect(isStoreSite({ category: 'other', role, pages: storePages })).toBe(true);
    }
    expect(isStoreSite({ category: 'other', pages: [storePages[0], articles[0]] })).toBe(true);
    expect(isStoreSite({ category: 'other', pages: [storePages[0], ...articles] })).toBe(false);
    expect(isStoreSite({ category: 'other', pages: articles })).toBe(false);
    expect(isStoreSite({ category: 'other', pages: [] })).toBe(false);
  });

  it('reads a company on the Corporate list as any other site: its pages decide', () => {
    expect(isStoreSite({ category: 'corporate', pages: storePages })).toBe(true);
    expect(isStoreSite({ category: 'corporate', pages: articles })).toBe(false);
  });

  it('never calls a site the domain lists know a store', () => {
    for (const category of [
      'forum',
      'social',
      'review',
      'institutional',
      'news',
      'editorial',
    ] as const) {
      expect(isStoreSite({ category, role: 'commerce', pages: storePages }), category).toBe(false);
    }
  });
});
