import { describe, expect, it, vi } from 'vitest';

vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { openPages } = await import('./pages.js');
const { PageFetchError } = await import('../safe-fetch.js');

const SITE = ['https://www.acme.example'];
const at = (path) => `https://acme.example/${path}`;
const cited = (url, answers = 1) => ({ url, answers });
const LONG = `<main><h1>Boots</h1><p>${'Warm boots for wet days. '.repeat(20)}</p></main>`;
const page = (over = {}) => ({ url: at('boots'), status: 200, html: LONG, ...over });

describe('openPages', () => {
  it('opens each page once, the most cited first', async () => {
    const fetcher = vi.fn(async () => page());
    const found = await openPages([cited(at('a')), cited(at('b'), 2), cited(at('a'), 4)], SITE, {
      fetcher,
    });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([at('a'), at('b')]);
    expect([...found]).toEqual([
      [at('a'), 'read'],
      [at('b'), 'read'],
    ]);
  });

  it("lets a read reach the brand's own site alone, redirects too", async () => {
    const fetcher = vi.fn(async () => page());
    await openPages([cited(at('a'))], SITE, { fetcher });
    const { allowUrl } = fetcher.mock.calls[0][1];
    const allows = (url) => allowUrl(new URL(url));
    expect(allows('https://www.acme.example/x')).toBe(true);
    expect(allows('https://shop.acme.example/x')).toBe(true);
    expect(allows('https://notacme.example/x')).toBe(false);
    expect(allows('https://acme.example.evil.example/x')).toBe(false);
  });

  it('refuses an address off the site before any request, with the real fetch', async () => {
    const found = await openPages([cited('https://other.example/')], SITE);
    expect(found.get('https://other.example/')).toBe('unread');
  });

  it.each([
    ['gone', { status: 404 }],
    ['gone', { status: 410 }],
    ['unread', { status: 403 }],
    ['unread', { status: 503 }],
    ['unread', { html: '<div id="root"></div>' }],
  ])('says %s for %o', async (state, over) => {
    const found = await openPages([cited(at('a'))], SITE, { fetcher: async () => page(over) });
    expect(found.get(at('a'))).toBe(state);
  });

  it('goes on after a page that fails', async () => {
    const fetcher = async (url) => {
      if (url === at('a')) throw new PageFetchError('timeout', 'slow');
      return page();
    };
    const found = await openPages([cited(at('a'), 2), cited(at('b'))], SITE, { fetcher });
    expect(Object.fromEntries(found)).toEqual({ [at('a')]: 'unread', [at('b')]: 'read' });
  });

  it('says nothing of the pages it had no time for', async () => {
    const stop = new AbortController();
    const fetcher = vi.fn(async () => {
      stop.abort();
      throw new PageFetchError('timeout', 'slow');
    });
    const found = await openPages([cited(at('a'))], SITE, { fetcher, signal: stop.signal });
    expect(found.size).toBe(0);
  });

  it('opens 150 pages at most', async () => {
    const fetcher = vi.fn(async () => page());
    await openPages(
      Array.from({ length: 160 }, (_, i) => cited(at(i))),
      SITE,
      { fetcher },
    );
    expect(fetcher).toHaveBeenCalledTimes(150);
  });
});
