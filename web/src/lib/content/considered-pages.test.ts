import { describe, expect, it } from 'vitest';
import type { ConsideredPage } from '@/types';
import { pageHref, pagesSetAside } from './considered-pages';

const page = (url: string, chosen?: boolean): ConsideredPage => ({
  url,
  title: null,
  aiCitations: 0,
  gaSessions: 0,
  lastmod: null,
  reason: null,
  ...(chosen ? { chosen } : {}),
});

describe('pagesSetAside (#2394)', () => {
  const pages = [page('https://a.example/'), page('https://b.example/', true)];

  it('keeps the pages a Create, Expand or Refresh set aside', () => {
    expect(pagesSetAside('create', { consideredPages: pages }).map((p) => p.url)).toEqual([
      'https://a.example/',
    ]);
    expect(pagesSetAside('refresh', { consideredPages: pages })).toHaveLength(1);
  });

  it('has none for older rows, other decisions or a malformed field', () => {
    expect(pagesSetAside('create', {})).toEqual([]);
    expect(pagesSetAside('defend', { consideredPages: pages })).toEqual([]);
    expect(pagesSetAside(null, { consideredPages: pages })).toEqual([]);
    expect(
      pagesSetAside('create', { consideredPages: 'x' as unknown as ConsideredPage[] }),
    ).toEqual([]);
  });
});

describe('pageHref', () => {
  it('links http(s) only', () => {
    expect(pageHref('https://example.com/a b')).toBe('https://example.com/a%20b');
    expect(pageHref('http://example.com/')).toBe('http://example.com/');
    expect(pageHref('javascript:alert(1)')).toBeNull();
    expect(pageHref('data:text/html,x')).toBeNull();
    expect(pageHref('/relative')).toBeNull();
  });
});
