import * as cheerio from 'cheerio';
import supabaseAdmin from '../../config/supabase.js';
import { onBrandDomain } from '../audit/host.js';
import { brandSite } from '../catalog/category-pages.js';
import { settlePool } from '../concurrency.js';
import { logger } from '../logger.js';
import { FaqsError } from './page-list.js';
import { readPage } from './page.js';
import { answered } from './render.js';
import { itemRows, setRows } from './store.js';
import { pageRows } from './suggest-run.js';

/**
 * Whether a FAQ is on its live page yet, and what the page earned after
 * (Content › FAQs, #3867). Ansvisor never publishes: the person does, on
 * their own site, so the live page is read once a day until the FAQ is seen
 * there, or when they ask. No model is asked.
 */

/** Days each side of the publish day the results count. */
export const RESULT_DAYS = 30;
const DAY_MS = 86_400_000;
/** A page is read at most this often by the sweep. */
const EVERY_MS = 20 * 3_600_000;
/** A FAQ not published this long after it was sent is no longer looked for on its own. */
const GIVE_UP_MS = 120 * DAY_MS;
const SWEEP_LIMIT = 100;
/** Pages one "Check" reads. */
export const MAX_CHECKS = 5;
/** Questions seen on the page that make it published: a store may approve only some. */
const SEEN = 2;

const flat = (text) =>
  String(text ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Whether the page shows these questions: two of them, or the only one. */
export function showsFaq(html, questions) {
  if (!questions.length) return false;
  const $ = cheerio.load(String(html ?? ''));
  $('script, style, template, noscript').remove();
  // Words of neighbouring elements would run together.
  $('*').append(' ');
  const text = flat($.root().text());
  const seen = questions.filter((q) => text.includes(flat(q))).length;
  return seen >= Math.min(SEEN, questions.length);
}

/** The questions to look for: this set's, without those the FAQ already published has. */
async function newQuestions(set, db) {
  const { data, error } = await db
    .from('faq_sets')
    .select('id')
    .eq('page_id', set.page_id)
    .eq('status', 'published')
    .maybeSingle();
  if (error) throw new Error(`faq_sets read: ${error.message}`);
  const items = await itemRows([set.id, ...(data ? [data.id] : [])], { db });
  const old = new Set(items.filter((i) => i.set_id !== set.id).map((i) => i.question));
  const sent = Array.isArray(set.external?.sent)
    ? set.external.sent
    : answered(items.filter((i) => i.set_id === set.id));
  return sent.map((i) => i.question).filter((q) => !old.has(q));
}

/** One set looked for on its live page; whether it is published now. */
async function checkSet(set, page, { db, read, siteOf }) {
  const now = new Date().toISOString();
  // Marked first: a page that can't be read waits for tomorrow like the others.
  const { error } = await db.from('faq_sets').update({ live_checked_at: now }).eq('id', set.id);
  if (error) throw new Error(`faq_sets update: ${error.message}`);
  const questions = await newQuestions(set, db);
  if (!questions.length) return false;
  const site = await siteOf(set.brand_id);
  const { html } = await read(page.url, { allowUrl: (url) => onBrandDomain(url.toString(), site) });
  if (!showsFaq(html, questions)) return false;
  const { data, error: failed } = await db.rpc('publish_faq_set', { p_set_id: set.id });
  if (failed) throw new Error(`publish_faq_set: ${failed.message}`);
  return data === true;
}

const siteReader = (db) => {
  const sites = new Map();
  return (brandId) => {
    if (!sites.has(brandId)) sites.set(brandId, brandSite(db, brandId));
    return sites.get(brandId);
  };
};

/** The live pages of these sets read now, for a person who says they published. */
export async function checkLive(brandId, ids, { db = supabaseAdmin, read = readPage } = {}) {
  const sets = await setRows(brandId, { ids, statuses: ['ready', 'sent'], db });
  const siteOf = siteReader(db);
  const outcomes = await settlePool(sets, 3, (set) =>
    checkSet({ ...set, brand_id: brandId }, set.faq_pages, { db, read, siteOf }),
  );
  return {
    published: outcomes.filter((o) => o.status === 'fulfilled' && o.value).length,
    unread: outcomes.filter((o) => o.status === 'rejected').length,
  };
}

/** The hourly sweep: sets sent or downloaded, each looked for once a day. */
export async function sweepLivePages({
  db = supabaseAdmin,
  read = readPage,
  now = Date.now(),
} = {}) {
  const since = new Date(now - GIVE_UP_MS).toISOString();
  const { data, error } = await db
    .from('faq_sets')
    .select('id, brand_id, page_id, status, external')
    .in('status', ['ready', 'sent'])
    .or(`sent_at.gte.${since},downloaded_at.gte.${since}`)
    .or(`live_checked_at.is.null,live_checked_at.lt.${new Date(now - EVERY_MS).toISOString()}`)
    .order('live_checked_at', { ascending: true, nullsFirst: true })
    .limit(SWEEP_LIMIT);
  if (error) throw new Error(`faq_sets read: ${error.message}`);
  if (!data?.length) return 0;
  const pages = await pageRows(
    data.map((s) => s.page_id),
    db,
  );
  const siteOf = siteReader(db);
  const outcomes = await settlePool(data, 3, (set) =>
    checkSet(set, pages.get(set.page_id), { db, read, siteOf }),
  );
  for (const o of outcomes) {
    if (o.status === 'rejected')
      logger.debug?.({ code: o.reason?.code }, '[faqs] page not checked');
  }
  return outcomes.filter((o) => o.status === 'fulfilled' && o.value).length;
}

const dayOf = (time) => new Date(time).toISOString().slice(0, 10);
const plus = (day, days) => dayOf(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS);
const n = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * A number for the page with what it was before: null without data for the
 * days after, `prev` null without data for all the days before.
 */
const metric = (value, { from, to, since, until }) => {
  if (!since || since > plus(from, RESULT_DAYS + 1) || (until && until < to)) return null;
  return { cur: n(value?.cur), prev: since <= from ? n(value?.prev) : null };
};

/**
 * What a published page earned in the 30 days after its FAQ was seen live,
 * against the 30 before; `results` null until those days have passed, with
 * the day they come (`readyOn`).
 */
export async function pageResults(brandId, setId, { db = supabaseAdmin, now = Date.now() } = {}) {
  const [set] = await setRows(brandId, { ids: [setId], statuses: ['published'], db });
  if (!set) throw new FaqsError(404, 'not_found', 'Not found.');
  const day = dayOf(set.published_at);
  const readyOn = plus(day, RESULT_DAYS + 1);
  const base = { publishedAt: set.published_at, days: RESULT_DAYS, readyOn };
  if (dayOf(now) < readyOn) return { ...base, results: null };
  const { data, error } = await db.rpc('faq_page_results', {
    p_brand_id: brandId,
    p_page: set.faq_pages.url,
    p_day: day,
    p_days: RESULT_DAYS,
  });
  if (error) throw new Error(`faq_page_results: ${error.message}`);
  const window = { from: plus(day, -RESULT_DAYS), to: plus(day, RESULT_DAYS) };
  const tracked = { ...window, since: data.trackedSince };
  return {
    ...base,
    results: {
      citations: metric(data.citations, tracked),
      prompts: metric(data.prompts, tracked),
      aiVisits: metric(data.aiVisits, { ...window, since: data.visitsSince }),
      // Search Console's days come in late: no number until the last one is in.
      googleClicks: metric(data.gscClicks, {
        ...window,
        since: data.gscSince,
        until: data.gscUntil,
      }),
    },
  };
}
