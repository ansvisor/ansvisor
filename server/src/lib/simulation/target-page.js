import supabaseAdmin from '../../config/supabase.js';
import { onBrandDomain } from '../audit/host.js';
import { brandSite, categoryPages, categorySlug, leafName } from '../catalog/category-pages.js';
import { readPage, summaryText } from '../ga-suggestions.js';

/**
 * The page a simulation starts from: an address on the brand's own site, or a
 * category or product of its catalog. What it is, what it is called and what
 * it says it is about: from the catalog and the site's page list where they
 * have it, else from the page itself, read once. Nothing is stored.
 *
 * The caller has checked that the person may work on the brand; every id is
 * read by brand, so another brand's finds nothing.
 */

/** What the page says about itself, at most this long. */
export const MAX_ABOUT = 600;
/** A topic's name, at most this long: the page's name becomes one. */
export const MAX_TITLE = 60;
export const PAGE_KINDS = ['product', 'category', 'page'];

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: target page ${what} failed: ${error.message}`);
  return data;
};
const refuse = (code, message) => Object.assign(new Error(message), { code, status: 400 });
const noPage = () =>
  refuse('no_page', 'The address of this page is not known. Give the address itself.');

/** An address as typed, "www." and "https://" left out or not; null for none. */
export function pageAddress(typed) {
  const text = String(typed ?? '').trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null;
    if (url.username || url.password) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|gclid$|fbclid$|srsltid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

/** The ways one address is stored: with and without "www." and the slash at its end. */
const spellings = (url) => {
  const bare = url.replace(/\/$/, '').replace(/^(https?:\/\/)www\./i, '$1');
  const www = bare.replace('://', '://www.');
  return [bare, `${bare}/`, www, `${www}/`];
};

/** The last word of an address, as a name: "/c/winter-boots" → "winter boots". */
function nameFromAddress(url) {
  const { hostname, pathname } = new URL(url);
  const last = pathname.split('/').filter(Boolean).at(-1);
  if (!last) return hostname;
  let text = last;
  try {
    text = decodeURIComponent(last);
  } catch {
    // A broken escape stays as it is.
  }
  return text
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
}

/** A page's title without the site's name after it: "Winter Boots | Acme" → "Winter Boots". */
const withoutSite = (title) => String(title ?? '').split(/\s+[|·–—-]\s+/)[0];

const shorten = (text, most) => {
  const whole = String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (whole.length <= most) return whole;
  const cut = whole.slice(0, most);
  return cut.slice(0, cut.lastIndexOf(' ') > most / 2 ? cut.lastIndexOf(' ') : most).trim();
};

/** The address the person gave or picked, with what the catalog calls it. */
async function addressOf(db, brandId, pick) {
  if (pick.categoryId) {
    const row = must(
      await db
        .from('catalog_categories')
        .select('name')
        .eq('brand_id', brandId)
        .eq('id', pick.categoryId)
        .maybeSingle(),
      'category read',
    );
    const found = row && (await categoryPages(brandId, { db })).find((c) => c.name === row.name);
    if (!found?.page) throw noPage();
    return { url: found.page.url, kind: 'category', name: leafName(row.name) };
  }
  if (pick.productId) {
    const row = must(
      await db
        .from('catalog_products')
        .select('title, url')
        .eq('brand_id', brandId)
        .eq('id', pick.productId)
        .maybeSingle(),
      'product read',
    );
    if (!row?.url) throw noPage();
    return { url: row.url, kind: 'product', name: row.title };
  }
  const site = await brandSite(db, brandId);
  let typed = pick.url;
  // A page picked from the site's list comes as its path.
  if (pick.path) {
    if (!site.length) throw noPage();
    typed = new URL(pick.path, /^https?:/i.test(site[0]) ? site[0] : `https://${site[0]}`).href;
  }
  const url = pageAddress(typed);
  if (!url) throw refuse('bad_address', 'This is not the address of a page.');
  if (!onBrandDomain(url, site)) {
    throw refuse('other_site', 'This page is not on the brand’s own site.');
  }
  const product = must(
    await db
      .from('catalog_products')
      .select('title')
      .eq('brand_id', brandId)
      .in('url', spellings(url)),
    'product read',
  )[0];
  if (product) return { url, kind: 'product', name: product.title };
  return { url, kind: categorySlug(url) ? 'category' : 'page', name: null };
}

/**
 * @param {string} brandId
 * @param {{ url?: string, path?: string, categoryId?: string, productId?: string }} pick - one of them
 * @returns {Promise<{ url: string, title: string, kind: 'product'|'category'|'page',
 *   about: string, read: boolean }>} `read` false when only its address is known
 * @throws 400 `bad_address`, `other_site`, or `no_page` for a catalog item without an address
 */
export async function readTargetPage(
  brandId,
  pick,
  { db = supabaseAdmin, readSite = readPage } = {},
) {
  const { url, kind, name } = await addressOf(db, brandId, pick);
  const listed = must(
    await db
      .from('site_pages')
      .select('title, h1, description')
      .eq('brand_id', brandId)
      .in('url', spellings(url)),
    'page read',
  );
  // One address can be listed in two spellings: the one that says something.
  const known = listed.find((p) => p.title || p.h1 || p.description) ?? null;
  const summary = known ?? (await readSite(url));
  const title = name || summary?.h1 || withoutSite(summary?.title) || nameFromAddress(url);
  return {
    url,
    title: shorten(title, MAX_TITLE),
    kind,
    about: shorten(summaryText({ headings: [], ...summary }), MAX_ABOUT),
    read: Boolean(summary || name),
  };
}
