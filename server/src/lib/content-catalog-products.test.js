import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const {
  catalogCards,
  catalogPrompt,
  diversify,
  namesProductType,
  hasProductBlock,
  isStore,
  missingProductBlock,
  categoryTile,
  pickCatalogProducts,
  productBlockElement,
  resolveCatalogBlock,
  scoreCandidates,
  withFreshProductBlock,
  withProductBlock,
  withoutPrices,
  withoutProductPrices,
} = await import('./content-catalog-products.js');
const { renderPage, catalogBody } = await import('./content-writer.js');
const { topicWords } = await import('./shopping-path.js');

const variant = (extra = {}) => ({
  id: 'v',
  url: null,
  price: 80,
  sale_price: null,
  currency: 'USD',
  availability: 'in stock',
  issues: [],
  ...extra,
});
const product = (id, title, extra = {}) => ({
  id,
  title,
  url: `https://shop.example/p/${id}`,
  product_type: '',
  description: '',
  image: `https://cdn.example/${id}.jpg`,
  variants: [variant()],
  ...extra,
});

const CATALOG = [
  product('a', 'Classic Linen Shirt', { product_type: 'Apparel > Shirts' }),
  product('b', 'Slim Linen Trousers', { product_type: 'Apparel > Trousers' }),
  product('c', 'Leather Belt', { product_type: 'Accessories' }),
  product('d', 'Linen Summer Shirt', { product_type: 'Apparel > Shirts' }),
];

const TOPIC = topicWords({
  title: 'How to wear a linen shirt in summer',
  brief: { keywords: ['linen shirt'] },
});

describe('which products match the topic', () => {
  it('scores by title, product type and description, best first, ties by title', () => {
    const ranked = scoreCandidates(CATALOG, TOPIC);
    expect(ranked.map((s) => s.product.id)).toEqual(['d', 'a', 'b']);
    // Equal scores: by title, then id.
    const tie = scoreCandidates(
      [product('2', 'Linen shirt B'), product('1', 'Linen shirt A')],
      TOPIC,
    );
    expect(tie.map((s) => s.product.id)).toEqual(['1', '2']);
    // The belt names nothing of the topic: never taken.
    expect(ranked.some((s) => s.product.id === 'c')).toBe(false);
    // The same catalog, the same list, whatever its order.
    const again = scoreCandidates([...CATALOG].reverse(), TOPIC);
    expect(again.map((s) => s.product.id)).toEqual(['d', 'a', 'b']);
  });

  it('takes a product of a topic category one point more', () => {
    const [low] = scoreCandidates(
      [{ ...CATALOG[2], title: 'Linen belt', inCategory: true }],
      TOPIC,
      1,
    );
    const [plain] = scoreCandidates([{ ...CATALOG[2], title: 'Linen belt' }], TOPIC, 1);
    expect(low.score).toBe(plain.score + 1);
  });

  it('keeps 8 at most, those that sell, with a link; the preferred first', () => {
    const many = Array.from({ length: 12 }, (_, i) => product(`p${i}`, `Linen shirt ${i}`));
    expect(catalogCards(many.map((p) => ({ product: p }))).length).toBe(8);
    const cards = catalogCards(
      [
        {
          product: product('x', 'Sold out shirt', {
            variants: [variant({ availability: 'out of stock' })],
          }),
        },
        { product: product('y', 'No link shirt', { url: null }) },
        { product: product('z', 'Linen shirt z') },
        { product: product('w', 'Linen shirt w') },
      ],
      { prefer: ['w'] },
    );
    expect(cards.map((c) => [c.key, c.id])).toEqual([
      ['P1', 'w'],
      ['P2', 'z'],
    ]);
  });
});

describe('cards', () => {
  const cards = catalogCards(CATALOG.slice(0, 2).map((p) => ({ product: p })));

  it('are image-first cards, the whole card a link, with no price', () => {
    const html = productBlockElement(cards);
    const code = Buffer.from(/data-html-block="([^"]+)"/.exec(html)[1], 'base64').toString('utf8');
    expect(code).toContain('<a class="ansvisor-product" href="https://shop.example/p/a"');
    expect(code).toMatch(/<a [^>]*><img src="https:\/\/cdn\.example\/a\.jpg"/);
    expect(code).toContain('Classic Linen Shirt');
    expect(code).not.toMatch(/\$\d|USD|80\.00|<span/);
    expect(hasProductBlock(html)).toBe(true);
  });

  it('are placed after the section the writer names, or in a section of their own before the FAQ', () => {
    const page = {
      title: 'Linen shirts',
      intro: ['Intro.'],
      sections: [
        { heading: 'One', paragraphs: ['a'], bullets: [], numbered: false, table: null },
        { heading: 'Two', paragraphs: ['b'], bullets: [], numbered: false, table: null },
      ],
      faqHeading: 'FAQ',
      faq: [{ question: 'Q?', answer: 'A.' }],
    };
    const after1 = renderPage(page, { productBlock: { cards, after: 1, heading: '' } });
    expect(after1.indexOf('<h2>One</h2>')).toBeLessThan(after1.indexOf('data-html-block'));
    expect(after1.indexOf('data-html-block')).toBeLessThan(after1.indexOf('<h2>Two</h2>'));
    const own = renderPage(page, { productBlock: { cards, after: 0, heading: 'Products' } });
    expect(own.indexOf('<h2>Products</h2>')).toBeGreaterThan(own.indexOf('<h2>Two</h2>'));
    expect(own.indexOf('data-html-block')).toBeLessThan(own.indexOf('<h2>FAQ</h2>'));
    expect(renderPage(page)).not.toContain('data-html-block');
  });
});

describe("only the brand's own products", () => {
  const list = catalogCards(CATALOG.slice(0, 2).map((p) => ({ product: p })));
  it('drops a key that is not in the list, and repeats', () => {
    const block = resolveCatalogBlock(
      { heading: 'Products', after: 2, picks: ['P2', 'P9', 'p1', 'P1', 'abc-uuid'] },
      list,
    );
    expect(block.cards.map((c) => c.id)).toEqual(['b', 'a']);
    expect(block.after).toBe(2);
  });
  it('is null when nothing it picked is listed', () => {
    expect(resolveCatalogBlock({ heading: '', after: 0, picks: ['P7'] }, list)).toBeNull();
    expect(resolveCatalogBlock(undefined, list)).toBeNull();
  });
  it('tells the writer to write no price', () => {
    expect(catalogPrompt(list)).toMatch(/NEVER write a price/);
    expect(catalogPrompt([])).toBe('');
  });
});

describe('prices', () => {
  it('are taken out of what is written about a catalog product', () => {
    expect(withoutPrices('The Classic Linen Shirt ($89.00) is light.')).toBe(
      'The Classic Linen Shirt is light.',
    );
    expect(withoutPrices('Classic Linen Shirt costs $89 and is light.')).toBe(
      'Classic Linen Shirt and is light.',
    );
    expect(withoutPrices('Classic Linen Shirt - 89 TL')).toBe('Classic Linen Shirt');
    expect(withoutPrices('Only €45 each')).toBe('');
  });

  it('only where a product is named', () => {
    const products = [{ title: 'Classic Linen Shirt' }];
    const page = {
      intro: ['The Classic Linen Shirt costs $89.'],
      sections: [
        {
          heading: 'H',
          paragraphs: ['Free shipping over $50.'],
          bullets: ['classic linen shirt: $89'],
          numbered: false,
          table: {
            columns: ['Name', 'Price'],
            rows: [
              ['Classic Linen Shirt', '$89'],
              ['Other', '$10'],
            ],
          },
        },
      ],
      faq: [{ question: 'How much is the Classic Linen Shirt?', answer: 'It is $89.' }],
    };
    const out = withoutProductPrices(page, products);
    expect(out.intro[0]).not.toMatch(/\$/);
    expect(out.sections[0].paragraphs[0]).toBe('Free shipping over $50.');
    expect(out.sections[0].bullets[0]).not.toMatch(/\$/);
    expect(out.sections[0].table.rows).toEqual([
      ['Classic Linen Shirt', ''],
      ['Other', '$10'],
    ]);
    expect(out.faq[0].answer).not.toMatch(/\$/);
    // No catalog: the page as it was.
    expect(withoutProductPrices(page, [])).toBe(page);
  });
});

describe('the quality check', () => {
  const html = '<h1>T</h1><h2>One</h2><p>a</p><h2>FAQ</h2><h3>Q?</h3><p>A.</p>';
  const list = catalogCards(CATALOG.slice(0, 2).map((p) => ({ product: p })));
  it('flags a shop page with matching products and no block', () => {
    expect(missingProductBlock(html, list)).toBe(true);
    expect(missingProductBlock(html, [])).toBe(false);
  });
  it('puts the best products before the FAQ', () => {
    const fixed = catalogBody({ html, catalog: list, faqHeading: 'FAQ', path: null });
    expect(hasProductBlock(fixed)).toBe(true);
    expect(fixed.indexOf('data-html-block')).toBeLessThan(fixed.indexOf('<h2>FAQ</h2>'));
    expect(missingProductBlock(fixed, list)).toBe(false);
    expect(withProductBlock(html, list, '')).toMatch(/data-html-block[^>]*><\/div>$/);
  });
  it('leaves a page with a block as it is', () => {
    const once = withProductBlock(html, list, 'FAQ');
    expect(catalogBody({ html: once, catalog: list, faqHeading: 'FAQ', path: null })).toBe(once);
  });
});

describe('a brand that is not a shop', () => {
  it('has no products and an unchanged page', async () => {
    expect(isStore({ site_type: 'b2b' })).toBe(false);
    expect(isStore({ site_type: 'ecommerce' })).toBe(true);
    expect(
      await pickCatalogProducts({
        brand: { site_type: 'b2b' },
        brandId: 'x',
        title: 'Linen shirt',
      }),
    ).toEqual([]);
    const html = '<h1>T</h1><h2>One</h2><p>a</p>';
    expect(catalogBody({ html, catalog: [], faqHeading: '', path: null })).toBe(html);
  });
});

describe('diverse cards', () => {
  const polos = Array.from({ length: 4 }, (_, i) =>
    product(`p${i}`, `Linen polo ${i}`, { product_type: 'Polo' }),
  );
  const coat = product('c1', 'Linen coat', { product_type: 'Coats' });
  const shirt = product('s1', 'Linen shirt', { product_type: 'Shirts' });
  const topic = topicWords({ title: 'Linen capsule wardrobe', brief: {} });

  it('takes 2 of a product type at most, the best of each type first', () => {
    const ranked = scoreCandidates([...polos, coat, shirt], topic);
    const ids = diversify(ranked).map((s) => s.product.id);
    expect(ids).toEqual(['c1', 'p0', 's1', 'p1']);
    expect(diversify(ranked)).toEqual(diversify([...ranked]));
  });

  it('gives no cards for a trust topic that names no product type', () => {
    const trust = topicWords({
      title: 'How to verify authenticity when shopping online',
      brief: {},
    });
    const types = [{ product: polos[0] }, { product: coat }];
    expect(namesProductType(types, trust)).toBe(false);
    expect(namesProductType(types, topicWords({ title: 'Best polo for summer', brief: {} }))).toBe(
      true,
    );
  });

  it('gives no cards for a help, FAQ or policy page', async () => {
    for (const pageType of ['help_faq', 'docs_faq', 'policy']) {
      expect(
        await pickCatalogProducts({
          brand: { site_type: 'ecommerce' },
          brandId: 'x',
          title: 'Linen polo',
          pageType,
        }),
      ).toEqual([]);
    }
  });
});

describe('withFreshProductBlock', () => {
  const old = catalogCards(CATALOG.slice(0, 1).map((p) => ({ product: p })));
  const now = catalogCards(CATALOG.slice(1, 2).map((p) => ({ product: p })));
  const code = (html) =>
    [...html.matchAll(/data-html-block="([^"]+)"/g)]
      .map((m) => Buffer.from(m[1], 'base64').toString('utf8'))
      .join('');

  it("puts today's cards in the old cards' place, and drops any other block", () => {
    const page = `<h1>T</h1><p>a</p>${productBlockElement(old)}<p>b</p>${productBlockElement(old)}`;
    const fresh = withFreshProductBlock(page, now);
    expect(fresh.match(/data-html-block/g)).toHaveLength(1);
    expect(code(fresh)).toContain(now[0].title);
    expect(code(fresh)).not.toContain(old[0].title);
    expect(fresh.indexOf('<p>a</p>')).toBeLessThan(fresh.indexOf('data-html-block'));
    expect(fresh.indexOf('data-html-block')).toBeLessThan(fresh.indexOf('<p>b</p>'));
  });

  it('leaves a page without cards, or with no products, as it is', () => {
    expect(withFreshProductBlock('<h1>T</h1><p>a</p>', now)).toBe('<h1>T</h1><p>a</p>');
    const page = `<p>a</p>${productBlockElement(old)}`;
    expect(withFreshProductBlock(page, [])).toBe(page);
  });
});

describe('categoryTile', () => {
  const cards = [{ type: 'Boots' }, { type: 'Boots' }, { type: 'Socks' }];
  it('links the mapped page of the main product type', () => {
    const categories = [
      { name: 'Men > Boots', page: { url: 'https://s.example/boots', title: null } },
      { name: 'Socks', page: null },
    ];
    expect(categoryTile(cards, categories)).toEqual({
      title: 'Boots →',
      name: 'Boots',
      url: 'https://s.example/boots',
    });
  });

  const more = { title: 'Boots →', name: 'Boots', url: 'https://s.example/boots' };
  const five = catalogCards(
    Array.from({ length: 5 }, (_, i) => ({ product: product(`b${i}`, `Hiking boot ${i}`) })),
  ).map((c) => ({ ...c, more }));
  const tile = (html) =>
    /<strong>([^<]+)<\/strong><\/a>/.exec(
      Buffer.from(/data-html-block="([^"]+)"/.exec(html)[1], 'base64').toString('utf8'),
    )?.[1];

  it('asks the writer to word it in the page language', () => {
    expect(catalogPrompt(five)).toContain('page of all its "Boots"');
    expect(catalogPrompt(five)).toContain('catalogProducts.more');
    expect(catalogPrompt(five.map(({ more: _, ...c }) => c))).not.toContain('catalogProducts.more');
  });

  it("reads as the writer's words, else as the category's name", () => {
    const block = resolveCatalogBlock(
      { heading: '', after: 0, picks: ['P1', 'P2'], more: ' Tüm yürüyüş botları → ' },
      five,
    );
    expect(block.more).toBe('Tüm yürüyüş botları');
    expect(tile(productBlockElement(five, block.more))).toBe('Tüm yürüyüş botları →');
    expect(tile(productBlockElement(five))).toBe('Boots →');
    expect(resolveCatalogBlock({ picks: ['P1'], more: '' }, five).more).toBeNull();
    expect(resolveCatalogBlock({ picks: ['P1'], more: 'x'.repeat(61) }, five).more).toBeNull();
  });
  it('is null with no mapped page', () => {
    expect(categoryTile(cards, [{ name: 'Boots', page: null }])).toBeNull();
  });
});
