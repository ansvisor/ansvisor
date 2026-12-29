import * as cheerio from 'cheerio';
import { fetchPage } from './safe-fetch.js';
import { brandHost, readHomePage } from './site-type-detect.js';

/**
 * The language a website is in, as its home page declares it: setup starts a
 * new brand's market on it when the address has no country ending (.com). A
 * shop in Türkiye on a .com otherwise started on the United States and
 * English. Read through safe-fetch (public addresses only), and only the
 * declared tag leaves here, never anything of the page.
 */

/** A language tag as pages write it: tr, tr-TR, pt_BR, zh-Hant-TW. */
const TAG = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8}){0,2}$/i;

/** The page's own tag: <html lang>, else its og:locale; null without a readable one. */
export function declaredLanguage(html) {
  const $ = cheerio.load(String(html ?? ''));
  const tags = [$('html').attr('lang'), $('meta[property="og:locale"]').attr('content')];
  const tag = tags.map((t) => String(t ?? '').trim()).find((t) => TAG.test(t));
  return tag ? tag.replace(/_/g, '-') : null;
}

/**
 * @param {string} website what was typed in the website field
 * @returns {Promise<string|null>} the tag, or null when the page can't be read or declares none
 */
export async function siteLanguage(website, { fetcher = fetchPage } = {}) {
  const host = brandHost([{ domain: website, is_primary: true }]);
  if (!host || !host.includes('.')) return null;
  const html = await readHomePage(host, fetcher);
  return html ? declaredLanguage(html) : null;
}
