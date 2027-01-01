import { describe, expect, it, vi } from 'vitest';

vi.mock('../../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
const { openAgentPages } = await import('./open-pages.js');
const { PageFetchError } = await import('../../safe-fetch.js');

const TEXT = `<p>${'Warm boots for wet days. '.repeat(20)}</p>`;

/** The real fetch's manners: every address checked first, redirects too, and only pages come back. */
function web(sites) {
  const asked = [];
  const fetcher = vi.fn(async (address, { allowUrl, raw } = {}) => {
    let url = address;
    for (;;) {
      if (allowUrl && !allowUrl(new URL(url))) throw new PageFetchError('not_allowed', 'no');
      // Only now does a request leave.
      asked.push(url);
      const answer = sites[url];
      if (answer === undefined) throw new PageFetchError('http_error', '404', { status: 404 });
      if (typeof answer === 'number')
        throw new PageFetchError('http_error', String(answer), { status: answer });
      if (answer instanceof Error) throw answer;
      if (answer.to) {
        url = answer.to;
        continue;
      }
      return raw
        ? { url, status: 200, body: Buffer.from(answer) }
        : { url, status: 200, html: answer };
    }
  });
  return { fetcher, asked: () => asked };
}
const openOne = async (url, sites) => {
  const { fetcher, asked } = web(sites);
  return { page: (await openAgentPages([url], { fetcher })).get(url), asked: asked() };
};
const SHOP = 'https://shop.example';

describe('openAgentPages', () => {
  it('asks a site’s robots.txt once, before its pages', async () => {
    const { fetcher, asked } = web({ [`${SHOP}/a`]: TEXT, [`${SHOP}/b`]: TEXT });
    const pages = await openAgentPages([`${SHOP}/a`, `${SHOP}/b`, `${SHOP}/a`], { fetcher });
    expect([...pages.values()].map((p) => p.state)).toEqual(['read', 'read']);
    expect(asked().filter((url) => url === `${SHOP}/robots.txt`)).toHaveLength(1);
    expect(asked()[0]).toBe(`${SHOP}/robots.txt`);
  });

  it.each([
    ['everyone', 'User-agent: *\nDisallow: /a'],
    ['our agent', 'User-agent: AnsvisorBot\nDisallow: /'],
  ])('stays out where robots.txt keeps %s out', async (_who, robots) => {
    const { page, asked } = await openOne(`${SHOP}/a`, {
      [`${SHOP}/robots.txt`]: robots,
      [`${SHOP}/a`]: TEXT,
    });
    expect(page).toEqual({ state: 'closed' });
    expect(asked).toEqual([`${SHOP}/robots.txt`]);
  });

  it('stays out when robots.txt can’t be asked for, and goes in when there is none', async () => {
    const at = (robots) =>
      openOne(`${SHOP}/a`, { [`${SHOP}/robots.txt`]: robots, [`${SHOP}/a`]: TEXT });
    for (const down of [503, 429, new PageFetchError('timeout', 'slow')]) {
      expect((await at(down)).page.state).toBe('closed');
    }
    for (const none of [404, 403]) expect((await at(none)).page.state).toBe('read');
  });

  it('asks the site a page redirects to as well', async () => {
    const other = 'https://www.other.example';
    const sites = { [`${SHOP}/a`]: { to: `${other}/a` }, [`${other}/a`]: TEXT };
    expect((await openOne(`${SHOP}/a`, sites)).page.state).toBe('read');
    const shut = { ...sites, [`${other}/robots.txt`]: 'User-agent: *\nDisallow: /' };
    expect((await openOne(`${SHOP}/a`, shut)).page).toEqual({ state: 'closed' });
  });

  it('follows http to https to www, and gives up on an endless trail', async () => {
    const page = await openOne('http://shop.example/a', {
      'http://shop.example/a': { to: `${SHOP}/a` },
      [`${SHOP}/a`]: { to: 'https://www.shop.example/a' },
      'https://www.shop.example/a': TEXT,
    });
    expect(page.page.state).toBe('read');
    const trail = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [
        `https://s${i}.example/`,
        { to: `https://s${i + 1}.example/` },
      ]),
    );
    expect((await openOne('https://s0.example/', trail)).page.state).toBe('unread');
  });

  it('tells a deleted page from one that can’t be read', async () => {
    expect((await openOne(`${SHOP}/a`, {})).page).toEqual({ state: 'gone' });
    expect((await openOne(`${SHOP}/a`, { [`${SHOP}/a`]: 403 })).page).toEqual({ state: 'unread' });
    const shell = '<div id="root"></div>';
    expect((await openOne(`${SHOP}/a`, { [`${SHOP}/a`]: shell })).page.state).toBe('unread');
  });

  it('notes whether the page shows pictures or a video', async () => {
    const visual = async (html) =>
      (await openOne(`${SHOP}/a`, { [`${SHOP}/a`]: html })).page.visual;
    expect(await visual(TEXT)).toBe(false);
    expect(await visual(`<main>${TEXT}<img><img><img></main>`)).toBe(true);
    expect(await visual(`${TEXT}<iframe src="https://www.youtube.com/embed/x"></iframe>`)).toBe(
      true,
    );
  });

  it('never reaches a private address, with the real fetch', async () => {
    const pages = await openAgentPages(['http://127.0.0.1/admin', 'file:///etc/passwd']);
    expect([...pages.values()].every((p) => p.state !== 'read')).toBe(true);
  });
});
