import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * buildAuditContext runs the live AI-bot access test (SA-008) beside the
 * robots.txt and llms.txt reads, and a test that fails leaves the audit to
 * robots.txt alone.
 */

// What the test answers: a result, or an error it fails with.
let probeAnswer;
const probeCalls = [];
vi.mock('./bot-access.js', () => ({
  probeBotAccess: async (url, opts) => {
    // Googlebot asked too, for Google's AI Overviews eligibility checks.
    expect(opts).toEqual({ googlebot: true });
    probeCalls.push(url);
    if (probeAnswer instanceof Error) throw probeAnswer;
    return probeAnswer;
  },
}));
let html = '<h1>Pricing</h1>';
vi.mock('./fetcher.js', () => ({
  fetchViaScrapeDo: async () => ({ ok: true, status: 200, html }),
  fetchText: async (url) => (url.endsWith('/robots.txt') ? 'User-agent: GPTBot\nAllow: /' : null),
}));

// The canonical tag's target, read with the free reader (AC plan P-11).
const readPage = vi.hoisted(() => vi.fn());
vi.mock('../safe-fetch.js', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchPage: (...args) => readPage(...args),
}));

const { buildAuditContext } = await import('./context.js');
const { aiBotAccess, canonical } = await import('./signals/trust.js');

const tested = {
  tested: true,
  control: 200,
  bots: [{ key: 'perplexitybot', name: 'PerplexityBot', http: 403, live: 'blocked' }],
};

beforeEach(() => {
  probeCalls.length = 0;
  probeAnswer = null;
  html = '<h1>Pricing</h1>';
  readPage.mockReset();
});

describe('buildAuditContext', () => {
  it('asks the page itself as the AI bots and hands the answers to the bot check', async () => {
    probeAnswer = tested;
    const ctx = await buildAuditContext('acme.com/pricing');
    expect(probeCalls).toEqual(['https://acme.com/pricing']);
    expect(ctx.botAccess).toEqual(tested);
    expect(ctx.rawPage).toBeNull();
    // Refused only in the live test: a warning, the real crawler may get in.
    expect(aiBotAccess.evaluate(ctx)).toMatchObject({
      status: 'warn',
      evidence: { wafBlockedBots: ['perplexitybot'] },
    });
  });

  it('keeps the HTML the first bot let in got for the no-JS check, apart from the answers (SA-009)', async () => {
    const page = { html: '<h1>Pricing</h1>', from: 'gptbot' };
    probeAnswer = { ...tested, page };
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(ctx.rawPage).toEqual(page);
    expect(ctx.botAccess).toEqual(tested);
    // The rendered page stays the one the audit reads.
    expect(ctx.html).toBe('<h1>Pricing</h1>');
  });

  it('reads where the canonical tag points, and keeps it as the check’s evidence, its score as before', async () => {
    html = '<link rel="canonical" href="/plans"><h1>Pricing</h1>';
    // The page ends where it was asked for; its tag's target asks not to be indexed.
    readPage.mockImplementation(async (url) =>
      url === 'https://acme.com/pricing'
        ? { url, status: 200, html: '<h1>Pricing</h1>' }
        : {
            url: 'https://acme.com/plans',
            status: 200,
            html: '<meta name="robots" content="noindex">',
          },
    );
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(readPage).toHaveBeenCalledWith('https://acme.com/plans', expect.any(Object));
    expect(ctx.canonicalTarget).toEqual({ state: 'noindex', target: 'https://acme.com/plans' });
    expect(canonical.evaluate(ctx)).toEqual({
      status: 'pass',
      score: 1,
      evidence: {
        canonical: '/plans',
        target: { state: 'noindex', target: 'https://acme.com/plans' },
      },
    });

    // Its own address: nothing read for it (the site's sitemap is, for Google's date check).
    readPage.mockClear();
    html = '<link rel="canonical" href="https://acme.com/pricing/">';
    expect((await buildAuditContext('https://acme.com/pricing')).canonicalTarget).toMatchObject({
      state: 'self',
    });
    expect(readPage.mock.calls.map(([url]) => url)).toEqual(['https://acme.com/sitemap.xml']);
  });

  it('audits the page at its canonical address when the site redirects to it (www), and tests that one', async () => {
    probeAnswer = tested;
    html = '<link rel="canonical" href="https://www.acme.com/pricing"><h1>Pricing</h1>';
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(ctx.url).toBe('https://www.acme.com/pricing');
    expect(ctx.origin).toBe('https://www.acme.com');
    // The bot test asks the page, not the redirect.
    expect(probeCalls).toEqual(['https://www.acme.com/pricing']);
    expect(ctx.canonicalTarget).toMatchObject({ state: 'self' });
  });

  it('keeps the address asked for when its canonical tag names another page', async () => {
    html = '<link rel="canonical" href="https://www.acme.com/plans"><h1>Pricing</h1>';
    readPage.mockResolvedValue({
      url: 'https://www.acme.com/plans',
      status: 200,
      html: '<h1>x</h1>',
    });
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(ctx.url).toBe('https://acme.com/pricing');
  });

  it('asks as Googlebot too, keeps its answer apart, and looks the page up in the sitemap', async () => {
    const googlebot = { http: 200, answer: 'ok', html: '<h1>Pricing</h1>', robotsTag: [] };
    probeAnswer = { ...tested, googlebot };
    readPage.mockImplementation(async (url) =>
      url === 'https://acme.com/sitemap.xml'
        ? {
            url,
            status: 200,
            html: '<urlset><url><loc>https://acme.com/pricing</loc><lastmod>2026-03-05</lastmod></url></urlset>',
          }
        : { url, status: 200, html: '' },
    );
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(ctx.googlebot).toEqual(googlebot);
    expect(ctx.botAccess).toEqual(tested);
    expect(ctx.sitemapEntry).toEqual({ listed: true, lastmod: '2026-03-05' });
    expect(ctx.sitemapState).toBe('read');
  });

  it('reads each site’s files once for the pages of one run', async () => {
    const { createSiteFiles } = await import('./site-files.js');
    const fetchTextImpl = vi.fn(async () => null);
    const siteFiles = createSiteFiles({ fetchTextImpl, fetchImpl: readPage });
    await buildAuditContext('https://acme.com/pricing', { siteFiles });
    await buildAuditContext('https://acme.com/about', { siteFiles });
    expect(fetchTextImpl.mock.calls.map(([url]) => url)).toEqual([
      'https://acme.com/robots.txt',
      'https://acme.com/llms.txt',
    ]);
    expect(readPage.mock.calls.filter(([url]) => url.endsWith('/sitemap.xml'))).toHaveLength(1);
  });

  it('leaves the check to robots.txt when the test fails', async () => {
    probeAnswer = new Error('boom');
    const ctx = await buildAuditContext('https://acme.com/pricing');
    expect(ctx.botAccess).toBeNull();
    expect(ctx.rawPage).toBeNull();
    expect(aiBotAccess.evaluate(ctx)).toMatchObject({ status: 'pass' });
    expect(aiBotAccess.evaluate(ctx).evidence).not.toHaveProperty('liveTest');
  });
});
