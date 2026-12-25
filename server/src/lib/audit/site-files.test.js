import { describe, expect, it, vi } from 'vitest';
import { SITEMAPS, createSiteFiles, readSitemap } from './site-files.js';

/**
 * A site's robots.txt, llms.txt and sitemap, read once per audit run: the
 * pages of a bulk or auto-audit run share them (Google's date check reads
 * the sitemap's lastmod).
 */

const ORIGIN = 'https://www.acme.example';
const xml = (urls, sitemaps = []) =>
  `<?xml version="1.0"?>${sitemaps.length ? '<sitemapindex>' : '<urlset>'}${sitemaps
    .map((loc) => `<sitemap><loc>${loc}</loc></sitemap>`)
    .join('')}${urls
    .map(
      ([loc, lastmod]) =>
        `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`,
    )
    .join('')}${sitemaps.length ? '</sitemapindex>' : '</urlset>'}`;

/** A site whose files are `files` by address; anything else is a 404. */
function siteOf(files) {
  return vi.fn(async (url) => {
    if (!(url in files)) {
      throw Object.assign(new Error('404'), { code: 'http_error', status: 404 });
    }
    return { url, status: 200, html: files[url] };
  });
}

describe('createSiteFiles', () => {
  it('reads each site’s robots.txt, llms.txt and sitemap once for all the pages of a run', async () => {
    const fetchTextImpl = vi.fn(async (url) =>
      url.endsWith('/robots.txt') ? 'User-agent: *' : null,
    );
    const fetchImpl = siteOf({
      [`${ORIGIN}/sitemap.xml`]: xml([
        [`${ORIGIN}/pricing`, '2026-03-05'],
        [`${ORIGIN}/blog/`, null],
      ]),
    });
    const files = createSiteFiles({ fetchTextImpl, fetchImpl });
    const pages = ['https://acme.example/pricing/', `${ORIGIN}/blog`, `${ORIGIN}/about`];
    const read = await Promise.all(
      pages.map(async (page) => {
        const robots = await files.robotsTxt(ORIGIN);
        await files.llmsTxt(ORIGIN);
        return files.sitemapEntry(ORIGIN, robots, page);
      }),
    );
    expect(read).toEqual([
      { listed: true, lastmod: '2026-03-05' },
      { listed: true, lastmod: null },
      { listed: false },
    ]);
    expect(fetchTextImpl.mock.calls.map(([url]) => url)).toEqual([
      `${ORIGIN}/robots.txt`,
      `${ORIGIN}/llms.txt`,
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // Another run reads them again.
    const next = createSiteFiles({ fetchTextImpl, fetchImpl });
    await next.robotsTxt(ORIGIN);
    expect(fetchTextImpl).toHaveBeenCalledTimes(3);
  });

  it('says null when no sitemap could be read', async () => {
    const files = createSiteFiles({ fetchTextImpl: async () => null, fetchImpl: siteOf({}) });
    expect(await files.sitemapEntry(ORIGIN, null, `${ORIGIN}/pricing`)).toBeNull();
  });
});

describe('readSitemap', () => {
  it('follows robots.txt’s sitemaps on the site’s own host and an index’s children, within its limits', async () => {
    const fetchImpl = siteOf({
      [`${ORIGIN}/index.xml`]: xml(
        [],
        [`${ORIGIN}/posts.xml`, 'https://cdn.other.example/x.xml', `${ORIGIN}/big.xml.gz`],
      ),
      [`${ORIGIN}/posts.xml`]: xml([[`${ORIGIN}/blog/a`, '2026-01-01']]),
    });
    const robots = `Sitemap: ${ORIGIN}/index.xml\nSitemap: https://elsewhere.example/sitemap.xml`;
    const sitemap = await readSitemap(ORIGIN, robots, { fetchImpl });
    expect(sitemap.read).toBe(true);
    expect([...sitemap.lastmod]).toEqual([['acme.example/blog/a', '2026-01-01']]);
    // Another host's and a gzipped file aren't read.
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      `${ORIGIN}/index.xml`,
      `${ORIGIN}/posts.xml`,
    ]);
  });

  it('stops at its file limit', async () => {
    const children = Array.from({ length: 30 }, (_, i) => `${ORIGIN}/s${i}.xml`);
    const files = { [`${ORIGIN}/sitemap.xml`]: xml([], children) };
    for (const child of children) files[child] = xml([[`${child}.html`, null]]);
    const fetchImpl = siteOf(files);
    await readSitemap(ORIGIN, null, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(SITEMAPS.maxFiles);
  });

  it('says how the read went: whole, in part, none on the site, or no telling', async () => {
    const state = (files, robots = null) =>
      createSiteFiles({ fetchImpl: siteOf(files) }).sitemapState(ORIGIN, robots);
    const page = xml([[`${ORIGIN}/a`, null]]);
    expect(await state({ [`${ORIGIN}/sitemap.xml`]: page })).toBe('read');
    expect(await state({})).toBe('missing');
    const index = xml([], [`${ORIGIN}/a.xml`, `${ORIGIN}/b.xml`]);
    // One child is a 404: a page not in the other may be in it.
    expect(await state({ [`${ORIGIN}/sitemap.xml`]: index, [`${ORIGIN}/a.xml`]: page })).toBe(
      'partial',
    );
    expect(await state({}, `Sitemap: ${ORIGIN}/sitemap.xml.gz`)).toBe('unknown');
    const refused = vi.fn(async () => {
      throw Object.assign(new Error('403'), { code: 'http_error', status: 403 });
    });
    expect(await createSiteFiles({ fetchImpl: refused }).sitemapState(ORIGIN, null)).toBe(
      'unknown',
    );
  });
});
