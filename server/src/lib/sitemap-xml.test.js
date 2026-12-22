import { describe, expect, it } from 'vitest';
import { decode, parseSitemap, robotsSitemaps } from './sitemap-xml.js';

describe('decode', () => {
  it('reads entities, numeric references and CDATA as text', () => {
    expect(decode('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&#39; f&#039;s&nbsp;g')).toBe(
      "a & b <c> \"d\" 'e' f's g",
    );
    expect(decode('caf&#233; &#x2F;x&#X2f;')).toBe('café /x/');
    expect(decode('<![CDATA[https://example.com/?a=1&b=2]]>')).toBe('https://example.com/?a=1&b=2');
  });

  it('collapses runs of space and trims', () => {
    expect(decode('\r\n  https://example.com/a \t\r\n b  ')).toBe('https://example.com/a b');
    expect(decode('')).toBe('');
  });

  it('decodes each reference once', () => {
    expect(decode('&amp;lt; &amp;amp; &amp;#39;')).toBe('&lt; &amp; &#39;');
    expect(decode('<![CDATA[a&amp;b]]>')).toBe('a&amp;b');
  });

  it('keeps a reference past the last Unicode code point as written, without throwing', () => {
    expect(decode('a &#1114112; b &#x110000; c &#99999999999999999999;')).toBe(
      'a &#1114112; b &#x110000; c &#99999999999999999999;',
    );
    expect(decode('&#1114111;')).toBe(String.fromCodePoint(0x10ffff));
  });

  it('leaves an unknown or unfinished entity alone', () => {
    expect(decode('&copy; &amp &#; AT&T')).toBe('&copy; &amp &#; AT&T');
  });
});

describe('parseSitemap', () => {
  it('reads the pages of a urlset, with lastmod when present', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url>
  <url>
    <loc>
      https://example.com/a?x=1&amp;y=2
    </loc>
  </url>
  <url><loc><![CDATA[https://example.com/it's]]></loc></url>
</urlset>`;
    expect(parseSitemap(xml)).toEqual({
      sitemaps: [],
      urls: [
        { loc: 'https://example.com/', lastmod: '2026-12-01' },
        { loc: 'https://example.com/a?x=1&y=2', lastmod: null },
        { loc: "https://example.com/it's", lastmod: null },
      ],
    });
  });

  it('reads the child sitemaps of a sitemapindex', () => {
    const xml = `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://example.com/posts.xml</loc><lastmod>2026-12-01</lastmod></sitemap>
  <sitemap><loc>https://example.com/pages.xml</loc></sitemap>
</sitemapindex>`;
    expect(parseSitemap(xml)).toEqual({
      sitemaps: ['https://example.com/posts.xml', 'https://example.com/pages.xml'],
      urls: [],
    });
  });

  it('reads namespaced, upper-case and attributed tags, and Windows line endings', () => {
    const xml =
      '<sm:urlset xmlns:sm="http://www.sitemaps.org/schemas/sitemap/0.9">\r\n' +
      '<sm:url id="1">\r\n<sm:loc>https://example.com/a</sm:loc>\r\n</sm:url>\r\n' +
      '<URL><LOC>https://example.com/b</LOC><LastMod>2026-01-02</LastMod></URL>\r\n' +
      '<url><loc >https://example.com/c</loc></url>\r\n' +
      '</sm:urlset>\r\n';
    expect(parseSitemap(xml).urls).toEqual([
      { loc: 'https://example.com/a', lastmod: null },
      { loc: 'https://example.com/b', lastmod: '2026-01-02' },
      { loc: 'https://example.com/c', lastmod: null },
    ]);
  });

  it('reads a prefix with digits, as Python ElementTree writes it', () => {
    const xml =
      '<ns0:sitemapindex xmlns:ns0="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      '<ns0:sitemap><ns0:loc>https://example.com/s1.xml</ns0:loc></ns0:sitemap>' +
      '</ns0:sitemapindex>';
    expect(parseSitemap(xml).sitemaps).toEqual(['https://example.com/s1.xml']);
  });

  it('skips an entry with no loc and ignores image and video locations', () => {
    const xml = `<urlset>
  <url><lastmod>2026-12-01</lastmod></url>
  <url><loc>   </loc></url>
  <url>
    <loc>https://example.com/p</loc>
    <image:image><image:loc>https://example.com/p.jpg</image:loc></image:image>
    <video:video><video:content_loc>https://example.com/p.mp4</video:content_loc></video:video>
  </url>
</urlset>`;
    expect(parseSitemap(xml).urls).toEqual([{ loc: 'https://example.com/p', lastmod: null }]);
  });

  it('returns nothing for an empty or broken document, without throwing', () => {
    const none = { sitemaps: [], urls: [] };
    expect(parseSitemap('')).toEqual(none);
    expect(parseSitemap(undefined)).toEqual(none);
    expect(parseSitemap('<html><body>Not found</body></html>')).toEqual(none);
    expect(parseSitemap('<urlset><url><loc>https://example.com/')).toEqual(none);
  });

  it('keeps the entry when its loc holds an out-of-range reference', () => {
    expect(
      parseSitemap('<urlset><url><loc>https://example.com/&#99999999;</loc></url></urlset>').urls,
    ).toEqual([{ loc: 'https://example.com/&#99999999;', lastmod: null }]);
  });
});

describe('robotsSitemaps', () => {
  it('reads every Sitemap line, in any case and spacing', () => {
    const robots = [
      'User-agent: *',
      'Disallow: /admin',
      'Sitemap: https://example.com/sitemap.xml',
      '  sitemap:https://example.com/news.xml',
      'SITEMAP:\thttps://example.com/images.xml   ',
      '',
    ].join('\r\n');
    expect(robotsSitemaps(robots)).toEqual([
      'https://example.com/sitemap.xml',
      'https://example.com/news.xml',
      'https://example.com/images.xml',
    ]);
  });

  it('skips comments and keeps only the URL before a trailing comment', () => {
    const robots = [
      '# Sitemap: https://example.com/old.xml',
      'Sitemap: https://example.com/a.xml # main sitemap',
      'Disallow: /sitemap: not a record',
    ].join('\n');
    expect(robotsSitemaps(robots)).toEqual(['https://example.com/a.xml']);
  });

  it('returns nothing for an empty robots.txt or one without Sitemap lines', () => {
    expect(robotsSitemaps('')).toEqual([]);
    expect(robotsSitemaps(undefined)).toEqual([]);
    expect(robotsSitemaps('User-agent: *\nDisallow:\nSitemap:\n')).toEqual([]);
  });
});
