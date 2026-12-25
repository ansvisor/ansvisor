import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, OTHER_BRAND, brewline, faqDb } from './__fixtures__/faq-db.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { ensurePages, forgetInventories, listPages, nameFromUrl, ownPageUrl, pageTypeOf, urlKey } =
  await import('./page-list.js');

beforeEach(() => forgetInventories());

describe('addresses', () => {
  it('knows one page however it is written', () => {
    expect(urlKey('https://www.Brewline.example/one/?utm_source=x')).toBe('brewline.example/one');
    expect(urlKey('https://brewline.example/index.php?id=5')).not.toBe(
      urlKey('https://brewline.example/index.php?id=6'),
    );
  });

  it('reads what kind of page an address is', () => {
    expect(pageTypeOf('https://brewline.example/products/one')).toBe('product');
    expect(pageTypeOf('https://brewline.example/collections/espresso')).toBe('category');
    expect(pageTypeOf('https://brewline.example/services/repair')).toBe('service');
    expect(pageTypeOf('https://brewline.example/tr/hizmetlerimiz/bakım')).toBe('service');
    expect(pageTypeOf('https://brewline.example/blog/products/one')).toBeNull();
    expect(pageTypeOf('https://brewline.example/')).toBeNull();
  });

  it('names a page nothing read', () => {
    expect(nameFromUrl('https://brewline.example/services/machine-repair.html')).toBe(
      'Machine repair',
    );
  });

  it('refuses an address of another site', () => {
    expect(ownPageUrl('brewline.example/one', ['brewline.example'])).toBe(
      'https://brewline.example/one',
    );
    expect(() => ownPageUrl('https://other.example/one', ['brewline.example'])).toThrow(/isn’t on/);
    expect(() => ownPageUrl('javascript:alert(1)', ['brewline.example'])).toThrow();
  });
});

describe('listPages', () => {
  it('gives the category pages read, then the catalog, and finds by name and kind', async () => {
    const { db } = faqDb(brewline());
    const all = await listPages(BRAND, { db });
    expect(all.rows.map((r) => [r.name, r.type])).toEqual([
      ['Espresso machines', 'category'],
      ['Brewline Duo', 'product'],
      ['Brewline One', 'product'],
    ]);
    expect(all.total).toBe(3);
    expect((await listPages(BRAND, { db, type: 'category' })).rows).toHaveLength(1);
    const found = await listPages(BRAND, { db, search: 'duo' });
    expect(found.rows.map((r) => r.name)).toEqual(['Brewline Duo']);
  });

  it('puts an added page first, once', async () => {
    const { db } = faqDb(brewline());
    await ensurePages(BRAND, [{ url: 'https://brewline.example/products/one' }], {
      db,
      added: true,
    });
    const { rows } = await listPages(BRAND, { db });
    expect(rows.map((r) => r.name)).toEqual(['Brewline One', 'Espresso machines', 'Brewline Duo']);
    expect(rows[0].id).toBeTruthy();
  });

  it('shows no other brand’s pages', async () => {
    const { db } = faqDb(brewline());
    expect((await listPages(OTHER_BRAND, { db })).rows).toEqual([]);
  });
});

describe('ensurePages', () => {
  it('makes a row once, linked to its product', async () => {
    const { db, rows } = faqDb(brewline());
    const url = 'https://brewline.example/products/one';
    const [made] = await ensurePages(BRAND, [{ url }], { db });
    const [again] = await ensurePages(BRAND, [{ url: `${url}/?ref=mail` }], { db });
    expect(again.id).toBe(made.id);
    expect(made).toMatchObject({ product_id: 'p1', page_type: 'product', name: 'Brewline One' });
    expect(rows('faq_pages')).toHaveLength(1);
  });

  it('refuses the run when a page is on another site', async () => {
    const { db, rows } = faqDb(brewline());
    await expect(
      ensurePages(BRAND, [{ url: 'https://other.example/products/one' }], { db }),
    ).rejects.toMatchObject({ code: 'other_site', status: 400 });
    expect(rows('faq_pages')).toHaveLength(0);
  });
});
