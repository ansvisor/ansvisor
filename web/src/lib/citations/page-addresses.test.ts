import { describe, expect, it } from 'vitest';
import { mergePageAddresses, untaggedAddress } from './page-addresses';

const row = (url: string, citations: number, models: string[], title: string | null = null) => ({
  url,
  domain: 'shop.example',
  title,
  total_citations: citations,
  results_citing: citations,
  models,
  total_urls: 9,
});

describe('untaggedAddress', () => {
  it.each([
    ['https://shop.example/a?utm_source=chatgpt.com', 'https://shop.example/a'],
    ['https://shop.example/a?utm_source=x&id=2&utm_medium=y', 'https://shop.example/a?id=2'],
    ['https://shop.example/a?id=2&utm_source=x#sizes', 'https://shop.example/a?id=2#sizes'],
    ['https://shop.example/a#:~:text=free%20returns', 'https://shop.example/a'],
    ['https://shop.example/a/?id=2', 'https://shop.example/a/?id=2'],
  ])('%s', (url, expected) => {
    expect(untaggedAddress(url)).toBe(expected);
  });
});

describe('mergePageAddresses', () => {
  it('adds up the addresses of one page and ranks it by the sum', () => {
    const merged = mergePageAddresses([
      row('https://shop.example/top', 9, ['gemini-web'], 'Top'),
      row('https://www.shop.example/guide?utm_source=chatgpt.com', 6, ['gpt-5'], null),
      row('http://shop.example/guide/', 5, ['gemini-web', 'gpt-5'], 'Guide'),
    ]);
    expect(merged.map((page) => [page.url, page.total_citations, page.results_citing])).toEqual([
      ['https://www.shop.example/guide', 11, 11],
      ['https://shop.example/top', 9, 9],
    ]);
    expect(merged[0].title).toBe('Guide');
    expect(merged[0].models).toEqual(['gpt-5', 'gemini-web']);
  });

  it('keeps pages whose other query or path differs apart, and the rows as given', () => {
    const rows = [
      row('https://shop.example/p?id=1&utm_source=chatgpt.com', 2, []),
      row('https://shop.example/p?id=2', 2, []),
      row('https://shop.example/P', 1, []),
    ];
    expect(mergePageAddresses(rows)).toHaveLength(3);
    expect(rows[0].url).toBe('https://shop.example/p?id=1&utm_source=chatgpt.com');
  });
});
