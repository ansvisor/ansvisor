import { describe, expect, it, vi } from 'vitest';

vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { MAX_TEXT, openPages } = await import('./pages.js');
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
    expect([...found].map(([url, { state }]) => [url, state])).toEqual([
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
    expect(found.get('https://other.example/')).toEqual({ state: 'unread' });
  });

  it.each([
    ['gone', 404],
    ['gone', 410],
    ['unread', 403],
    ['unread', 503],
  ])('says %s for a page that answers %i', async (state, status) => {
    // As the real fetch does: it rejects every answer that isn't a page.
    const fetcher = async () => {
      throw new PageFetchError('http_error', `The page answered ${status}`, { status });
    };
    const found = await openPages([cited(at('a'))], SITE, { fetcher });
    expect(found.get(at('a'))).toEqual({ state });
  });

  it('says unread for a page with nothing to read', async () => {
    const fetcher = async () => page({ html: '<div id="root"></div>' });
    expect(await openPages([cited(at('a'))], SITE, { fetcher })).toEqual(
      new Map([[at('a'), { state: 'unread' }]]),
    );
  });

  it('goes on after a page that fails', async () => {
    const fetcher = async (url) => {
      if (url === at('a')) throw new PageFetchError('timeout', 'slow');
      return page();
    };
    const found = await openPages([cited(at('a'), 2), cited(at('b'))], SITE, { fetcher });
    expect([...found.values()].map((p) => p.state)).toEqual(['unread', 'read']);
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

  it('takes all the page says, its frame and scripts aside, and the price in its data', async () => {
    const html = `<header>Menu</header>${LONG}<div>Free returns<b> for 30 days</b></div>
      <script>secret()</script><footer>Imprint</footer>
      <script type="application/ld+json">{broken</script>
      <script type="application/ld+json">{"@graph":[{"@type":"Product",
        "offers":[{"price":"499.90","priceCurrency":"TRY"}]}]}</script>`;
    const found = await openPages([cited(at('a'))], SITE, { fetcher: async () => page({ html }) });
    const { text, cut, price } = found.get(at('a'));
    expect(text).toContain('Free returns for 30 days');
    expect(text).not.toMatch(/Menu|secret|Imprint|offers/);
    expect({ cut, price }).toEqual({ cut: false, price: '499.9 TRY' });
  });

  it('reads a very long page as far as it goes, and says so', async () => {
    const html = `<main><p>${'Warm boots. '.repeat(6000)}</p></main>`;
    const found = await openPages([cited(at('a'))], SITE, { fetcher: async () => page({ html }) });
    expect(found.get(at('a'))).toMatchObject({ cut: true, price: null });
    expect(found.get(at('a')).text).toHaveLength(MAX_TEXT);
  });
});
