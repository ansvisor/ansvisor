/**
 * A sitemap's XML, and the sitemaps a robots.txt declares, read as plain
 * text: no database, no requests. Shared by the page inventory
 * (site-pages.js) and Site Audit's sitemap read (audit/site-files.js).
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** A numeric reference's character; one past the last Unicode code point stays as written. */
const char = (ref, code) => (code <= 0x10ffff ? String.fromCodePoint(code) : ref);

/**
 * An XML text's entities and CDATA as text, its runs of space as one. One pass, so
 * `&amp;lt;` reads as `&lt;` and CDATA keeps its content as written.
 */
export const decode = (s) =>
  s
    .replace(
      /<!\[CDATA\[([\s\S]*?)\]\]>|&(?:#[xX]([\da-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/g,
      (ref, cdata, hex, dec, name) => {
        if (cdata !== undefined) return cdata;
        if (hex) return char(ref, parseInt(hex, 16));
        if (dec) return char(ref, Number(dec));
        return ENTITIES[name];
      },
    )
    .replace(/\s+/g, ' ')
    .trim();

/** An optional namespace prefix, such as `sm:` or the `ns0:` Python's ElementTree writes. */
const PREFIX = '(?:[\\w.-]+:)?';

const tag = (block, name) => {
  const m = block.match(
    new RegExp(`<${PREFIX}${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${PREFIX}${name}>`, 'i'),
  );
  return m ? decode(m[1]) : null;
};

/** Page entries and child sitemaps of one sitemap (or sitemap index) document. */
export function parseSitemap(xml) {
  const blocks = (name) =>
    [
      ...String(xml).matchAll(
        new RegExp(`<${PREFIX}${name}\\b[^>]*>([\\s\\S]*?)</${PREFIX}${name}>`, 'gi'),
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
