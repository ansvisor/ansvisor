/**
 * Thank-you pages (00616): a brand lists parts of addresses with a goal in
 * Settings › Brands › Tracking, and a visitor the snippet follows (an AI
 * visitor, with conversions on) who reaches a page whose path and query
 * string contain one converts, with no code on the site.
 *
 * As a journey's pageview is stored (routes/traffic.js), its address is
 * compared with the brand's pages, read with the admin client for the brand
 * its tracking code names and remembered a minute (RULES_TTL_MS), so a busy
 * site's pageviews cost no read each. A match is written by
 * record_thank_you_conversion, which reads the page again and keeps the
 * rules: once per visitor per page a day, and never after the site's own
 * call, form or Shopify order, or (00619) its analytics event or embedded
 * form, of the same kind (orders and bookings, or forms, 00761). One of
 * those that comes after removes the page's conversions of its kind
 * (dropThankYouPages). A test from the Settings card's Test link that
 * reaches a page notes a test conversion of its goal instead, and stores nothing.
 *
 * Best effort: a read or a write that fails (a server deployed before 00616
 * is applied) is logged, and the pageview stays stored as before.
 */

import supabaseAdmin from '../config/supabase.js';
import logger from './logger.js';

/** How long a brand's pages are remembered. */
export const RULES_TTL_MS = 60_000;
/** Brands remembered at most; the one read longest ago goes first. */
export const MAX_REMEMBERED_BRANDS = 10_000;
/** Pages a brand has at most (00616's trigger). */
export const MAX_PAGES = 20;
/**
 * The site's own counts, which win over a thank-you page's: its calls, the
 * forms the snippet caught, Shopify's pixel, and (00619) the page's own
 * analytics events and embedded forms.
 */
export const SITE_COUNTED_ORIGINS = ['call', 'form', 'shopify', 'analytics', 'embed'];

/** A part of an address, decoded where it can be (as url_decode_safe). */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The part of a page's address a thank-you page is compared with: its path
 * as the journeys' page keys have it (decoded, lowercased, without a
 * trailing slash; 00286's page_key), then its query string, decoded and
 * lowercased. Never the host. Null when it isn't an http(s) address.
 */
export function pageTarget(raw) {
  if (typeof raw !== 'string') return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const path = decoded(url.pathname).replace(/\/+$/, '') || '/';
  return `${path}${url.search ? decoded(url.search) : ''}`.toLowerCase();
}

/** The brand's pages whose key (00616's match_key) the target contains. */
export function matchingPages(pages, target) {
  if (!target) return [];
  return pages.filter((page) => page.key && target.includes(page.key));
}

/** brand id → { at, pages }, the one read longest ago first. */
const remembered = new Map();

function remember(brandId, entry) {
  remembered.delete(brandId);
  if (remembered.size >= MAX_REMEMBERED_BRANDS) {
    remembered.delete(remembered.keys().next().value);
  }
  remembered.set(brandId, entry);
}

/**
 * The brand's thank-you pages, { id, goal, key }, as remembered for
 * RULES_TTL_MS, or read now with `fresh` (a test, so a page just saved is
 * tested at once). A read that fails reads as none, remembered as well, so
 * a database without 00616 costs one read a minute per brand.
 *
 * @param {string} brandId
 * @param {{ fresh?: boolean, now?: number }} [options]
 */
export async function thankYouPagesOf(brandId, { fresh = false, now = Date.now() } = {}) {
  const hit = remembered.get(brandId);
  if (!fresh && hit && now - hit.at < RULES_TTL_MS) return hit.pages;
  let pages = [];
  try {
    const { data, error } = await supabaseAdmin
      .from('brand_thank_you_pages')
      .select('id, goal, match_key')
      .eq('brand_id', brandId)
      .limit(MAX_PAGES);
    if (error) throw new Error(error.message);
    pages = (Array.isArray(data) ? data : [])
      .filter((row) => typeof row?.match_key === 'string' && row.match_key !== '')
      .map((row) => ({ id: row.id, goal: row.goal, key: row.match_key }));
  } catch (err) {
    logger.warn({ err }, 'thank-you pages read failed; none matched');
  }
  remember(brandId, { at: now, pages });
  return pages;
}

/**
 * A stored pageview (a row of routes/traffic.js's storeEvent) on one or more
 * of the brand's thank-you pages: each one's conversion, as
 * record_thank_you_conversion decides. Its address as the browser sent it
 * (`rawUrl`), so a query string counts though it is never stored.
 */
export async function countThankYouPages(brandId, row, rawUrl) {
  const target = pageTarget(rawUrl);
  if (!target) return;
  const pages = matchingPages(await thankYouPagesOf(brandId), target);
  for (const page of pages) {
    try {
      const { error } = await supabaseAdmin.rpc('record_thank_you_conversion', {
        p_brand_id: brandId,
        p_rule_id: page.id,
        p_target: target,
        p_visitor_id: row.visitor_id,
        p_url: row.url,
        p_first_source: row.first_source,
        p_first_url: row.first_url,
        p_first_at: row.first_at,
      });
      if (error) throw new Error(error.message);
    } catch (err) {
      logger.warn({ err }, 'thank-you page conversion failed');
    }
  }
}

/**
 * A stored call, form, Shopify order, analytics event or embedded form (a
 * conversion row of storeEvent): the visitor's thank-you page conversions
 * of its kind from the 30 minutes before go (drop_thank_you_conversions),
 * so the site's own count wins.
 */
export async function dropThankYouPages(brandId, row) {
  if (row?.kind !== 'conversion' || !SITE_COUNTED_ORIGINS.includes(row.origin)) return;
  try {
    const { error } = await supabaseAdmin.rpc('drop_thank_you_conversions', {
      p_brand_id: brandId,
      p_visitor_id: row.visitor_id,
      p_goal: row.goal,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn({ err }, 'thank-you page conversions not dropped for a site conversion');
  }
}

/**
 * A test (conversion-tag-status.js's testEvent) as the brand's thank-you
 * pages make it: a test pageview on one of them is a test conversion of its
 * goal, from the page's path; with several, the one that names the page the
 * most closely (the longest). Anything else stays as it was.
 *
 * @param {string} brandId
 * @param {{ kind: 'page'|'conversion', goal: string|null, path: string } | null} test
 * @param {unknown} rawUrl
 */
export async function thankYouTest(brandId, test, rawUrl) {
  if (test?.kind !== 'page') return test;
  const target = pageTarget(rawUrl);
  if (!target) return test;
  const pages = matchingPages(await thankYouPagesOf(brandId, { fresh: true }), target);
  if (pages.length === 0) return test;
  const page = pages.reduce((best, next) => (next.key.length > best.key.length ? next : best));
  return { kind: 'conversion', goal: page.goal, path: test.path };
}

// Test hook — what is read depends on what is remembered.
export function clearThankYouPages() {
  remembered.clear();
}
