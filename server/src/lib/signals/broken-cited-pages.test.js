import { describe, expect, it } from 'vitest';
import { brokenFromSiteReads, pagePath, suggestRedirect } from './broken-cited-pages.js';

describe('pagePath', () => {
  it('keeps the page a URL names, like normalize_page_path', () => {
    expect(pagePath('https://acme.example/Guides/Caf%C3%A9/?ref=x#top')).toBe('/Guides/Café');
    expect(pagePath('https://acme.example')).toBe('/');
    expect(pagePath('/blog/')).toBe('/blog');
    expect(pagePath('https://acme.example/bad%E0')).toBe('/bad%E0');
  });
});

describe('suggestRedirect', () => {
  const live = [
    { path: '/guides/espresso-machines-for-beginners', weight: 4 },
    { path: '/guides', weight: 0 },
    { path: '/blog', weight: 9 },
  ];

  it('picks a page whose path shares at least half its words, plurals aside', () => {
    expect(suggestRedirect('/guides/espresso-machine-for-beginner', live)).toEqual({
      target: '/guides/espresso-machines-for-beginners',
      reason: 'similar',
    });
  });

  it('prefers the most visited, then the shortest, of equally similar pages', () => {
    const pages = [
      { path: '/shop/red-shoes', weight: 1 },
      { path: '/shop/red-shoe', weight: 5 },
    ];
    expect(suggestRedirect('/shop/red-shoes-sale', pages).target).toBe('/shop/red-shoe');
  });

  it('falls back to the closest parent page, then the home page', () => {
    expect(suggestRedirect('/guides/x/old-thing', live)).toEqual({
      target: '/guides',
      reason: 'parent',
    });
    expect(suggestRedirect('/nothing-alike', live)).toEqual({ target: '/', reason: 'home' });
    expect(suggestRedirect('/', live)).toBeNull();
  });
});

describe('brokenFromSiteReads', () => {
  it('keeps only cited pages that answered 404 or 410, most cited first', () => {
    const pages = [
      { url: 'https://acme.example/a', fetch_status: 404, ai_citations: 1 },
      { url: 'https://acme.example/b', fetch_status: 410, ai_citations: 6 },
      { url: 'https://acme.example/c', fetch_status: 200, ai_citations: 9 },
      { url: 'https://acme.example/d', fetch_status: 0, ai_citations: 9 },
      { url: 'https://acme.example/e', fetch_status: null, ai_citations: 9 },
    ];
    expect(brokenFromSiteReads(pages, []).map((r) => [r.page, r.status, r.citations])).toEqual([
      ['/b', 410, 6],
      ['/a', 404, 1],
    ]);
  });

  it('never suggests a page that is itself gone, and finds nothing without broken pages', () => {
    const pages = [
      { url: 'https://acme.example/blue-widget', fetch_status: 404, ai_citations: 2 },
      { url: 'https://acme.example/blue-widgets', fetch_status: 404, ai_citations: 1 },
    ];
    // The sitemap still lists the second one, but it is gone too.
    const live = [{ url: 'https://acme.example/blue-widgets' }];
    expect(brokenFromSiteReads(pages, live).map((r) => r.target)).toEqual(['/', '/']);
    expect(brokenFromSiteReads([], live)).toEqual([]);
  });
});
