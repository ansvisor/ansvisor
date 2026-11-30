/**
 * A sitemap's XML, and the sitemaps a robots.txt declares, read as plain
 * text: no database, no requests. Shared by the page inventory
 * (site-pages.js) and Site Audit's sitemap read (audit/site-files.js).
 */

/** An XML text's entities and CDATA as text, its runs of space as one. */
export const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

const tag = (block, name) => {
  const m = block.match(new RegExp(`<(?:[a-z]+:)?${name}>([\\s\\S]*?)</(?:[a-z]+:)?${name}>`, 'i'));
  return m ? decode(m[1]) : null;
};

/** Page entries and child sitemaps of one sitemap (or sitemap index) document. */
export function parseSitemap(xml) {
  const blocks = (name) =>
    [
      ...String(xml).matchAll(
        new RegExp(`<(?:[a-z]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[a-z]+:)?${name}>`, 'gi'),
      ),
    ].map((m) => m[1]);
  return {
    sitemaps: blocks('sitemap')
      .map((b) => tag(b, 'loc'))
      .filter(Boolean),
    urls: blocks('url')
      .map((b) => ({ loc: tag(b, 'loc'), lastmod: tag(b, 'lastmod') }))
      .filter((u) => u.loc),
  };
}

/** Sitemap URLs a robots.txt declares. */
export function robotsSitemaps(robots) {
  return [...String(robots).matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
}
