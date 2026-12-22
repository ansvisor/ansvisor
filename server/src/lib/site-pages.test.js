import http from 'node:http';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publicOnlyLookup } from './safe-fetch.js';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { fakeDb } = await import('./catalog/__fixtures__/fake-db.js');
const {
  MAX_SITEMAP_URLS,
  fetchDirect,
  fetchSitemap,
  looksBlocked,
  normalizePageUrl,
  parseHead,
  parseSitemap,
  robotsSitemaps,
  selectPages,
  sitemapPages,
  sitemapRows,
} = await import('./site-pages.js');

describe('normalizePageUrl', () => {
  it('keeps pages of the site and its subdomains in one form', () => {
    expect(normalizePageUrl('http://www.example.com/blog/post/?utm=x#top', 'example.com')).toBe(
      'https://example.com/blog/post',
    );
    expect(normalizePageUrl('/pricing', 'example.com')).toBe('https://example.com/pricing');
    expect(normalizePageUrl('https://docs.example.com/', 'www.example.com')).toBe(
      'https://docs.example.com',
    );
  });

  it('drops other hosts, files and transactional or legal paths', () => {
    expect(normalizePageUrl('https://notexample.com/a', 'example.com')).toBeNull();
    expect(normalizePageUrl('https://example.com/guide.pdf', 'example.com')).toBeNull();
    expect(normalizePageUrl('https://example.com/checkout', 'example.com')).toBeNull();
    expect(normalizePageUrl('mailto:hi@example.com', 'example.com')).toBeNull();
  });
});

describe('sitemaps', () => {
  it('reads page entries and child sitemaps', () => {
    const xml = `<?xml version="1.0"?>
      <sitemapindex><sitemap><loc>https://example.com/post-sitemap.xml</loc></sitemap></sitemapindex>
      <urlset>
        <url><loc>https://example.com/a?x=1&amp;y=2</loc><lastmod>2026-09-01</lastmod></url>
        <url><loc><![CDATA[https://example.com/b]]></loc></url>
      </urlset>`;
    expect(parseSitemap(xml)).toEqual({
      sitemaps: ['https://example.com/post-sitemap.xml'],
      urls: [
        { loc: 'https://example.com/a?x=1&y=2', lastmod: '2026-09-01' },
        { loc: 'https://example.com/b', lastmod: null },
      ],
    });
  });

  it('finds the sitemaps robots.txt declares', () => {
    expect(
      robotsSitemaps(
        'User-agent: *\nDisallow:\nSitemap: https://example.com/s.xml\nsitemap: https://example.com/t.xml.gz',
      ),
    ).toEqual(['https://example.com/s.xml', 'https://example.com/t.xml.gz']);
  });
});

describe('parseHead', () => {
  it('reads the title, description and first heading', () => {
    const html = `<html><head><title> Best AI tools &amp; more </title>
      <meta content="Compare the tools." name="description"></head>
      <body><h1 class="x">AI <span>tools</span></h1><h1>second</h1></body></html>`;
    expect(parseHead(html)).toEqual({
      title: 'Best AI tools & more',
      description: 'Compare the tools.',
      h1: 'AI tools',
    });
  });

  it('falls back to og:description and leaves missing fields null', () => {
    expect(parseHead(`<meta property='og:description' content='From OG'>`)).toEqual({
      title: null,
      description: 'From OG',
      h1: null,
    });
  });
});

describe('looksBlocked', () => {
  it('sends bot walls to the proxy and lets real misses stand', () => {
    expect(looksBlocked(403, '')).toBe(true);
    expect(looksBlocked(200, '<title>Just a moment...</title>')).toBe(true);
    expect(looksBlocked(404, '<h1>Not found</h1>')).toBe(false);
  });
});

describe('selectPages', () => {
  it('merges sources and ranks citations, then traffic, then sitemap order', () => {
    const pages = selectPages(
      {
        sitemap: [
          { loc: 'https://example.com/old', lastmod: '2025-01-01' },
          { loc: 'https://example.com/blog', lastmod: null },
          { loc: 'https://example.com/cited', lastmod: null },
        ],
        ga: [
          ['/blog/', 40],
          ['/checkout', 900],
        ],
        citations: [{ url: 'https://www.example.com/cited', cur_citations: 3 }],
      },
      'example.com',
    );
    expect(pages.map((p) => [p.url, p.sources])).toEqual([
      ['https://example.com/cited', ['citation', 'sitemap']],
      ['https://example.com/blog', ['ga', 'sitemap']],
      ['https://example.com/old', ['sitemap']],
    ]);
    expect(pages[1].ga_sessions).toBe(40);
    expect(pages[2].lastmod).toBe('2025-01-01T00:00:00.000Z');
  });

  it('keeps at most the limit', () => {
    const sitemap = Array.from({ length: 5 }, (_, i) => ({ loc: `https://example.com/p${i}` }));
    expect(selectPages({ sitemap, ga: [], citations: [] }, 'example.com', 2)).toHaveLength(2);
  });
});

describe('sitemapRows', () => {
  it('keeps each page of the site once, in canonical form, with its lastmod', () => {
    expect(
      sitemapRows(
        [
          { loc: 'https://www.example.com/shoes/', lastmod: '2026-11-02' },
          { loc: 'https://example.com/shoes', lastmod: null },
          { loc: 'https://example.com/cart', lastmod: null },
          { loc: 'https://other.example/x', lastmod: null },
          { loc: 'https://example.com/bags', lastmod: 'not a date' },
        ],
        'example.com',
      ),
    ).toEqual([
      { url: 'https://example.com/shoes', lastmod: '2026-11-02T00:00:00.000Z' },
      { url: 'https://example.com/bags', lastmod: null },
    ]);
  });

  it('keeps at most 5,000', () => {
    const many = Array.from({ length: MAX_SITEMAP_URLS + 10 }, (_, i) => ({
      loc: `https://example.com/p/${i}`,
      lastmod: null,
    }));
    expect(sitemapRows(many, 'example.com')).toHaveLength(MAX_SITEMAP_URLS);
  });
});

describe('sitemapPages', () => {
  it("gives the brand's sitemap pages site_pages doesn't have, unread", async () => {
    const fake = fakeDb();
    fake.rows('site_pages').push({ id: '1', brand_id: 'b1', url: 'https://example.com/a' });
    fake
      .rows('site_sitemap_urls')
      .push(
        { id: 's1', brand_id: 'b1', url: 'https://example.com/a', lastmod: null },
        { id: 's2', brand_id: 'b1', url: 'https://example.com/b', lastmod: '2026-11-02T00:00:00Z' },
        { id: 's3', brand_id: 'b2', url: 'https://other.example/c', lastmod: null },
      );
    expect(await sitemapPages('b1', { db: fake.db })).toEqual([
      {
        url: 'https://example.com/b',
        title: null,
        h1: null,
        description: null,
        lastmod: '2026-11-02T00:00:00Z',
        ai_citations: 0,
        ga_sessions: 0,
      },
    ]);
  });
});

describe('fetchDirect and fetchSitemap', () => {
  const SITEMAP = '<urlset><url><loc>https://site.test/a</loc></url></urlset>';
  let server;
  let port;
  const routes = {
    '/page': (res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>A page</title>');
    },
    '/robots.txt': (res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('Sitemap: https://site.test/sitemap.xml');
    },
    '/sitemap.xml': (res) => {
      res.writeHead(200, { 'content-type': 'application/xml' });
      res.end(SITEMAP);
    },
    '/sitemap.xml.gz': (res) => {
      res.writeHead(200, { 'content-type': 'application/x-gzip' });
      res.end(zlib.gzipSync(SITEMAP));
    },
    // Served opened already: the .gz name, but Content-Encoding: gzip.
    '/opened.xml.gz': (res) => {
      res.writeHead(200, { 'content-type': 'application/xml', 'content-encoding': 'gzip' });
      res.end(zlib.gzipSync(SITEMAP));
    },
    '/walled': (res) => {
      res.writeHead(403, { 'content-type': 'text/html' });
      res.end('Just a moment...');
    },
    '/to-metadata': (res) => {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    },
    // This server itself, by an address that isn't public: it answers, so
    // only the address check keeps it from being read.
    '/to-self': (res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${port}/sitemap.xml` });
      res.end();
    },
    '/to-localhost': (res) => {
      res.writeHead(302, { location: `http://localhost:${port}/sitemap.xml` });
      res.end();
    },
  };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const route = routes[req.url];
      if (route) return route(res);
      res.writeHead(404);
      return res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = String(server.address().port);
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  // site.test is the local server; any other name goes through the real check.
  const lookup = (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    const all = typeof options === 'object' && options.all;
    if (hostname !== 'site.test') return publicOnlyLookup(hostname, options, callback);
    return all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);
  };
  const local = () => ({ lookup, ports: ['', '80', '443', port] });
  const at = (path) => `http://site.test:${port}${path}`;

  it('reads a page, robots.txt and a sitemap of a public site', async () => {
    await expect(fetchDirect(at('/page'), local())).resolves.toEqual({
      ok: true,
      status: 200,
      body: '<title>A page</title>',
    });
    await expect(fetchDirect(at('/robots.txt'), { ...local(), kind: 'robots' })).resolves.toEqual({
      ok: true,
      status: 200,
      body: 'Sitemap: https://site.test/sitemap.xml',
    });
    await expect(fetchSitemap(at('/sitemap.xml'), local())).resolves.toBe(SITEMAP);
  });

  it('opens a gzipped sitemap, and one its server already opened', async () => {
    await expect(fetchSitemap(at('/sitemap.xml.gz'), local())).resolves.toBe(SITEMAP);
    await expect(fetchSitemap(at('/opened.xml.gz'), local())).resolves.toBe(SITEMAP);
  });

  it('never reads a private address, named or written as an IP', async () => {
    // The server answers on these, on a port the read allows: only the
    // address check refuses them.
    const ports = ['', '80', '443', port];
    for (const url of [
      `http://127.0.0.1:${port}/robots.txt`,
      `http://localhost:${port}/robots.txt`,
    ]) {
      await expect(fetchDirect(url, { ports, kind: 'robots' }), url).resolves.toEqual({
        ok: false,
        status: 0,
        body: '',
      });
    }
    await expect(
      fetchSitemap(`http://127.0.0.1:${port}/sitemap.xml`, { ports }),
    ).resolves.toBeNull();
    for (const url of ['http://10.1.2.3/sitemap.xml', 'http://169.254.169.254/', 'http://[::1]/']) {
      await expect(fetchDirect(url), url).resolves.toEqual({ ok: false, status: 0, body: '' });
    }
  });

  it('checks every redirect: one to a private address is not followed', async () => {
    for (const path of ['/to-self', '/to-localhost', '/to-metadata']) {
      await expect(fetchSitemap(at(path), local()), path).resolves.toBeNull();
    }
  });

  it('keeps an error answer’s status, so a bot wall still goes to the proxy', async () => {
    const walled = await fetchDirect(at('/walled'), local());
    expect(walled).toEqual({ ok: false, status: 403, body: '' });
    expect(looksBlocked(walled.status, walled.body)).toBe(true);
    await expect(fetchDirect(at('/missing'), local())).resolves.toMatchObject({ status: 404 });
  });

  it('gives no sitemap for an address that is not one', async () => {
    await expect(fetchSitemap('not a url')).resolves.toBeNull();
  });
});
