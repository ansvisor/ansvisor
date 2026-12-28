import { describe, expect, it, vi } from 'vitest';
import { PageFetchError } from '../safe-fetch.js';
import { READ, readSite } from './read.js';

/** A site in memory, answered as safe-fetch answers: allowUrl asked for the address and each redirect. */
function siteFetch(pages, { redirects = {}, refuse = {} } = {}) {
  return vi.fn(async (address, opts = {}) => {
    let url = new URL(address);
    for (;;) {
      if (opts.allowUrl && !opts.allowUrl(url)) throw new PageFetchError('not_allowed', 'no');
      const next = redirects[url.href];
      if (!next) break;
      url = new URL(next);
    }
    if (refuse[url.href]) throw refuse[url.href];
    const html = pages[url.href];
    if (html === undefined) throw new PageFetchError('http_error', 'gone', { status: 404 });
    return { url: url.href, status: 200, html, headers: {} };
  });
}

const words = 'Fresh coffee roasted every week and sent to your door in days. '.repeat(8);
const nav =
  '<nav><a href="/">Home</a><a href="/services">Services</a><a href="/about">About us</a><a href="/contact">Contact</a><a href="/blog">Blog</a><a href="/help">Help</a></nav>';
const page = (body) =>
  `<html lang="en"><head><title>Studio</title></head><body>${nav}<main><h1>Studio</h1><p>${words}</p>${body}</main></body></html>`;
const next = '<a href="/sign-up">Get started</a>';
const HOME = 'https://studio.example/';
const SITE = {
  'https://studio.example/robots.txt': 'User-agent: *\nAllow: /',
  'https://studio.example/sitemap.xml': `<urlset><url><loc>${HOME}</loc></url></urlset>`,
  [HOME]: page(next),
  'https://studio.example/services': page(next),
  'https://studio.example/contact': page(next),
  'https://studio.example/about': page(next),
};
const read = (pages, opts) => readSite('studio.example', { fetchImpl: siteFetch(pages, opts) });
const codes = (answer) => answer.result.fixes.map((f) => f.code);

describe('readSite', () => {
  it('levels the home page and up to three key pages', async () => {
    const answer = await read(SITE);
    expect(answer.status).toBe('done');
    expect(answer.result).toMatchObject({ level: 4, of: 4, fixes: [], more: 0 });
    expect(answer.result.levels.at(-1)).toEqual({ key: 'buyable', status: 'na' });
    expect(answer.result.pages).toEqual(['/', '/services', '/contact', '/about']);
  });

  it('holds the level for a key page, and names it', async () => {
    const answer = await read({
      ...SITE,
      'https://studio.example/contact': page(
        `${next}<form><input name="a"><input name="b"></form>`,
      ),
    });
    expect(answer.result.level).toBe(3);
    expect(answer.result.fixes[0]).toMatchObject({
      code: 'fields_many',
      holds: true,
      page: '/contact',
    });
  });

  it('gives three fixes, the ones that hold a level first, and counts the rest', async () => {
    const { 'https://studio.example/sitemap.xml': _none, ...pages } = SITE;
    const answer = await read({
      ...pages,
      [HOME]: page('<form><input name="a"></form>').replace(nav, '<a href="/x"></a>'),
    });
    expect(answer.result.level).toBe(1);
    expect(answer.result.fixes).toHaveLength(READ.fixes);
    expect(answer.result.fixes.every((f) => f.holds)).toBe(true);
    expect(answer.result.more).toBeGreaterThan(0);
  });

  it('lists every check of the levels that apply, the failing ones with their fix', async () => {
    const { result } = await read({
      ...SITE,
      'https://studio.example/contact': page(
        `${next}<form><input name="a"><input name="b"></form>`,
      ),
    });
    expect(result.checks).toHaveLength(13);
    expect(result.checks[0]).toEqual({ key: 'robots', level: 'reachable', status: 'pass' });
    expect(result.checks.find((c) => c.key === 'form-fields')).toMatchObject({
      level: 'usable',
      status: 'fail',
      code: 'fields_many',
      page: '/contact',
    });
    const plain = await read(SITE);
    expect(plain.result.checks.find((c) => c.key === 'form-fields')).toEqual({
      key: 'form-fields',
      level: 'usable',
      status: 'na',
      code: 'fields_none',
    });
    // It sells nothing: that level doesn't apply, so none of its checks do.
    expect(result.checks.some((c) => c.level === 'buyable')).toBe(false);
  });

  it('fails a home page that is empty without JavaScript', async () => {
    const answer = await read({
      ...SITE,
      [HOME]: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>',
    });
    expect(codes(answer).concat()).not.toContain('text_hidden');
    expect(answer.result.level).toBeLessThan(3);
    expect(answer.result.levels[2].status).toBe('open');
  });

  it('reads a full home page in Japanese, Chinese or Thai as full: their words have no spaces', async () => {
    const texts = {
      ja: '当社は東京の小さな焙煎所で、毎朝新鮮な豆を焼いてお届けしています。産地ごとに味が違うため、初めての方には中煎りの豆をおすすめします。',
      zh: '我们是一家位于上海的小型烘焙坊，每天早晨新鲜烘焙咖啡豆并送到您家。不同产地的味道各不相同，因此我们建议初次尝试的客人选择中度烘焙的豆子。',
      th: 'เราเป็นโรงคั่วกาแฟเล็กๆในกรุงเทพฯและคั่วเมล็ดกาแฟสดใหม่ทุกเช้าแล้วส่งถึงบ้านคุณรสชาติของแต่ละแหล่งปลูกไม่เหมือนกันเราจึงแนะนำเมล็ดคั่วกลางสำหรับผู้เริ่มต้น',
    };
    for (const [lang, text] of Object.entries(texts)) {
      const home = page(`${next}<script src="/app.js"></script>`)
        .replace('lang="en"', `lang="${lang}"`)
        .replace(words, text.repeat(4));
      const answer = await read({ ...SITE, [HOME]: home });
      expect(answer.result).toMatchObject({ level: 4, of: 4, fixes: [] });
    }
  });

  it('reads nothing more once robots.txt keeps AnsvisorBot out', async () => {
    const fetchImpl = siteFetch({
      ...SITE,
      'https://studio.example/robots.txt': 'User-agent: *\nDisallow: /',
    });
    expect(await readSite('studio.example', { fetchImpl })).toEqual({
      status: 'failed',
      result: { reason: 'robots' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('names the assistants robots.txt keeps out', async () => {
    const answer = await read({
      ...SITE,
      'https://studio.example/robots.txt': 'User-agent: ChatGPT-User\nDisallow: /',
    });
    expect(answer.result.level).toBe(0);
    expect(answer.result.fixes[0]).toMatchObject({
      code: 'robots_blocked',
      params: { bots: 'ChatGPT-User' },
    });
  });

  it('names another site a redirect leads to, and never reads it', async () => {
    const fetchImpl = siteFetch(
      { ...SITE, 'https://victim.example/': page(next) },
      { redirects: { [HOME]: 'https://www.victim.example/' } },
    );
    expect(await readSite('studio.example', { fetchImpl })).toEqual({
      status: 'failed',
      result: { reason: 'moved', to: 'victim.example' },
    });
  });

  it.each([
    [new PageFetchError('blocked', 'x'), 'refused'],
    [new PageFetchError('http_error', 'x', { status: 403 }), 'turned_away'],
    [new PageFetchError('http_error', 'x', { status: 500 }), 'error_page'],
    [new PageFetchError('timeout', 'x'), 'timeout'],
    [new PageFetchError('not_html', 'x'), 'not_a_page'],
    [new Error('odd'), 'unreachable'],
  ])('words a failure: %s', async (err, reason) => {
    const answer = await read(SITE, { refuse: { [HOME]: err } });
    expect(answer).toEqual({ status: 'failed', result: { reason } });
  });

  it('takes a challenge page served with a 200 as turned away', async () => {
    const answer = await read({
      ...SITE,
      [HOME]: '<html><title>Just a moment...</title><body>Checking your browser</body></html>',
    });
    expect(answer.result.reason).toBe('turned_away');
  });

  it('stays under its cap of requests on a site made of links and sitemaps', async () => {
    const index = `<sitemapindex>${Array.from({ length: 40 }, (_, i) => `<sitemap><loc>https://studio.example/s${i}.xml</loc></sitemap>`).join('')}</sitemapindex>`;
    const fetchImpl = siteFetch({ ...SITE, 'https://studio.example/sitemap.xml': index });
    const answer = await readSite('studio.example', { fetchImpl });
    expect(answer.status).toBe('done');
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(READ.maxRequests);
    for (const [, opts] of fetchImpl.mock.calls) {
      expect(opts.signal).toBeInstanceOf(AbortSignal);
      expect(opts.maxRedirects).toBe(READ.maxRedirects);
    }
  });

  it('cuts short what the site wrote itself', async () => {
    const answer = await read({
      ...SITE,
      [HOME]: page(`<div class="btn" onclick="x()">Get started</div>`),
    });
    expect(JSON.stringify(answer.result).length).toBeLessThan(3000);
  });

  it('refuses a private address with the real fetch', async () => {
    expect(await readSite('localhost')).toEqual({
      status: 'failed',
      result: { reason: 'refused' },
    });
  });
});
