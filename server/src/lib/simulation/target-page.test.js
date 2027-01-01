import { beforeEach, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const categoryPages = vi.hoisted(() => vi.fn());
vi.mock('../catalog/category-pages.js', async (original) => ({
  ...(await original()),
  categoryPages,
}));
const { pageAddress, readTargetPage } = await import('./target-page.js');

const readSite = vi.fn();
const tables = () => ({
  brand_domains: [{ brand_id: 'b1', domain: 'acme.example' }],
  catalog_products: [
    {
      id: 'p1',
      brand_id: 'b1',
      title: 'Pine Winter Boot',
      url: 'https://www.acme.example/pine-boot',
    },
    { id: 'p2', brand_id: 'b1', title: 'No page', url: null },
    { id: 'p3', brand_id: 'other', title: 'Secret', url: 'https://other.example/secret' },
  ],
  catalog_categories: [
    { id: 'c1', brand_id: 'b1', name: 'Shoes > Winter Boots' },
    { id: 'c2', brand_id: 'other', name: 'Shoes > Winter Boots' },
  ],
  site_pages: [
    {
      brand_id: 'b1',
      url: 'https://acme.example/care/',
      title: 'Boot care | Acme',
      h1: null,
      description: 'How to clean boots.',
    },
  ],
});
const read = (pick) => readTargetPage('b1', pick, { db: memoryDb(tables()), readSite });
const why = (pick) =>
  read(pick).then(
    () => null,
    (err) => [err.code, err.status],
  );

beforeEach(() => {
  vi.resetAllMocks();
  readSite.mockResolvedValue({ title: 'Winter boots | Acme', h1: 'Winter boots', headings: [] });
  categoryPages.mockResolvedValue([
    {
      name: 'Shoes > Winter Boots',
      page: { url: 'https://acme.example/c/winter-boots', title: null },
    },
  ]);
});

it('reads an address as typed, and takes nothing that is none', () => {
  expect(pageAddress(' acme.example/a ')).toBe('https://acme.example/a');
  expect(pageAddress('http://acme.example/a?utm_source=x&id=3#top')).toBe(
    'http://acme.example/a?id=3',
  );
  for (const bad of [
    '',
    'boots',
    'two words.com',
    'javascript:alert(1)',
    'ftp://a.example',
    'https://u:p@a.example',
  ])
    expect(pageAddress(bad), bad).toBeNull();
});

it('takes a page of the brand’s own site only', async () => {
  expect(await read({ url: 'www.acme.example/c/winter-boots' })).toEqual({
    url: 'https://www.acme.example/c/winter-boots',
    title: 'Winter boots',
    kind: 'category',
    about: 'Winter boots | Acme — Winter boots',
    read: true,
  });
  expect(await why({ url: 'https://other.example/a' })).toEqual(['other_site', 400]);
  expect(await why({ url: 'https://acme.example.evil.example/a' })).toEqual(['other_site', 400]);
  expect(await why({ url: 'boots' })).toEqual(['bad_address', 400]);
});

it('reads nothing the site’s list or the catalog has already', async () => {
  expect(await read({ path: '/care' })).toMatchObject({
    url: 'https://acme.example/care',
    title: 'Boot care',
    kind: 'page',
  });
  expect(readSite).not.toHaveBeenCalled();
  expect(await read({ url: 'https://www.acme.example/pine-boot/' })).toMatchObject({
    title: 'Pine Winter Boot',
    kind: 'product',
  });
});

it('goes by the address of a page that can’t be read, and says so', async () => {
  readSite.mockResolvedValue(null);
  expect(await read({ url: 'acme.example/hiking-boots.html' })).toMatchObject({
    title: 'hiking boots',
    about: '',
    read: false,
  });
});

it('finds a picked category’s and product’s page, the brand’s own alone', async () => {
  expect(await read({ categoryId: 'c1' })).toMatchObject({
    url: 'https://acme.example/c/winter-boots',
    title: 'Winter Boots',
    kind: 'category',
  });
  expect(await read({ productId: 'p1' })).toMatchObject({
    title: 'Pine Winter Boot',
    kind: 'product',
  });
  for (const pick of [
    { categoryId: 'c2' },
    { productId: 'p2' },
    { productId: 'p3' },
    { productId: 'gone' },
  ])
    expect(await why(pick)).toEqual(['no_page', 400]);
  categoryPages.mockResolvedValue([{ name: 'Shoes > Winter Boots', page: null }]);
  expect(await why({ categoryId: 'c1' })).toEqual(['no_page', 400]);
});

it('finds what is stored of an address, with "www." or without', async () => {
  expect(await read({ url: 'www.acme.example/care' })).toMatchObject({
    title: 'Boot care',
    about: expect.stringContaining('How to clean boots.'),
    read: true,
  });
  expect(await read({ url: 'acme.example/pine-boot/' })).toMatchObject({
    kind: 'product',
    title: 'Pine Winter Boot',
  });
  expect(readSite).toHaveBeenCalledOnce();
});
