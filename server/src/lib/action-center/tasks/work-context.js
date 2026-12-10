/**
 * What an action's tasks can name beyond its payload (AC maturity plan,
 * PR 2), read once as the action opens:
 *
 *  - its prompts' texts: a topic action keeps its topics' prompts by id
 *    (`promptIds`, work-scope.js), so its tasks named the topic alone. Read
 *    back as the brand's own, in the payload's order;
 *  - the brand's kind of site, when something says it (statedSiteTypeOf):
 *    a task's proof step and a new page's folder follow it, and none is the
 *    neutral wording;
 *  - the brand's pages (site_pages), only when the work writes a new page
 *    (writesNewPage): the new page's folder and the closest page are read
 *    from them (new-page.js).
 *
 * For a page action of some kinds (AC queue 1b, 12-10), what its signals
 * don't keep about its pages:
 *
 *  - F01: the Site Audit checks its pages fail, from their latest audits
 *    (its signals keep only each page's score);
 *  - F04: the prompts mapped to its pages (prompt_target_urls), the
 *    questions a page with a content gap should answer;
 *  - F10: the pages to link to its first page from, its own pages on the
 *    same subject (site_pages, matched on words: no link graph is kept).
 *
 * For a competitor action (AC queue 3, 12-10): the prompts its signals
 * name where the competitor leads, read back as the brand's own, and each
 * one's Target URL (prompt_target_urls), the brand's page for that prompt.
 *
 * For a third-party source action where a competitor is named and the brand
 * isn't (AC queue 4): which competitor the latest answers citing the site
 * name most, from the brand's own answers to the prompts its signal names.
 *
 * Reads only the brand's own rows; no AI call and no fetch. Throws on a
 * failed read: the caller plans the tasks without it rather than not at all.
 */

import { resolve } from '../../../config/action-engine.js';
import supabaseAdmin from '../../../config/supabase.js';
import { describeSignal } from '../../audit/rubric.js';
import { selectInChunks } from '../../chunked-in.js';
import { statedSiteTypeOf } from '../../content-page-types.js';
import { candidatePages } from '../../page-matching.js';
import { extractHostname } from '../../response-parser.js';
import { writesNewPage } from './new-page.js';
import { pageFacts } from './page-facts.js';
import { RIVAL_SOURCE_KINDS } from './source-facts.js';

/** Prompts read, as work-scope.js keeps them (MAX_SCOPE_PROMPTS). */
export const MAX_WORK_PROMPTS = 50;
/** Pages read: the inventory keeps up to 500 a brand (site_pages). */
export const MAX_WORK_PAGES = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The kinds whose tasks name their pages' failing Site Audit checks (F01). */
export const AUDIT_CHECK_KINDS = Object.freeze(new Set(['fix_low_scores']));
/** The kinds whose tasks name the prompts mapped to their pages (F04). */
export const MAPPED_PROMPT_KINDS = Object.freeze(new Set(['fix_content_gaps']));
/** The kinds whose tasks name the pages to link from (F10). */
export const LINK_FROM_KINDS = Object.freeze(new Set(['fix_internal_connectivity']));
/** The kinds whose tasks name the brand's page for their prompt (AC queue 3). */
export const TARGET_PAGE_KINDS = Object.freeze(
  new Set([
    'close_citation_gap',
    'close_competitor_gap',
    'compete_on_high_value_prompts',
    'recover_after_competitor_gains',
    'respond_to_competitor_momentum',
  ]),
);
/** The kinds whose tasks name the competitor a source's answers name (AC queue 4). */
export const SOURCE_RIVAL_KINDS = Object.freeze(new Set(['earn_third_party_presence']));
/** The newest answers read to find it, as competitor-evidence.js reads a competitor's. */
export const SOURCE_ANSWERS_READ = 100;
const DAY_MS = 86_400_000;
/** The window the source signals measure (signals/library/detect.js). */
const { detection } = resolve();
/** Pages a task suggests linking from. */
export const MAX_LINK_FROM = 3;
/** A page action's pages read: as many as its tasks could name. */
const MAX_WORK_TARGETS = 20;

/** A page's address with and without its trailing slash, as rows may keep it. */
export function addressForms(urls) {
  return [
    ...new Set(
      urls.flatMap((url) => {
        const bare = url.replace(/\/+$/, '');
        return bare ? [bare, `${bare}/`] : [url];
      }),
    ),
  ];
}
const bareOf = (url) => url.replace(/\/+$/, '');

/** The prompt ids the payload keeps, once each, MAX_WORK_PROMPTS at most. */
export function workPromptIds(payload = {}) {
  const ids = Array.isArray(payload.promptIds) ? payload.promptIds : [];
  return [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))].slice(
    0,
    MAX_WORK_PROMPTS,
  );
}

/**
 * The prompt ids a competitor signal's positions name, the widest lead
 * first (competitor-evidence.js). Not yet the brand's: read back as its own.
 */
export function signalPromptIds(signals = []) {
  const ids = (Array.isArray(signals) ? signals : []).flatMap((signal) =>
    (Array.isArray(signal?.payload?.positions) ? signal.payload.positions : []).map(
      (row) => row?.promptId,
    ),
  );
  return [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))].slice(
    0,
    MAX_WORK_PROMPTS,
  );
}

/**
 * Each prompt's Target URL, the first one set, by prompt id. The ids are the
 * brand's own already (read back through its prompt sets).
 */
async function targetUrls(db, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await db
    .from('prompt_target_urls')
    .select('prompt_id, url, created_at')
    .in('prompt_id', ids)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`prompt_target_urls read: ${error.message}`);
  const urls = new Map();
  for (const row of data ?? []) {
    const url = typeof row.url === 'string' ? row.url.trim() : '';
    if (/^https?:\/\//i.test(url) && !urls.has(row.prompt_id)) urls.set(row.prompt_id, url);
  }
  return urls;
}

/**
 * The competitor named most in the answers citing a source where a
 * competitor is named and the brand never is: the brand's own answers to
 * the prompts its signal names, the newest first, in the window the signal
 * measured. `{ name, answers, read }` (answers naming it, of those read that
 * cite the site), or null with none.
 */
async function sourceRival(db, brandId, signals, now) {
  const signal = (Array.isArray(signals) ? signals : []).find(
    (s) => RIVAL_SOURCE_KINDS.has(s?.kind) && typeof s.payload?.domain === 'string',
  );
  if (!signal) return null;
  const domain = signal.payload.domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  const examples = Array.isArray(signal.payload.examplePrompts)
    ? signal.payload.examplePrompts
    : [];
  const ids = [
    ...new Set(examples.map((p) => p?.id).filter((id) => typeof id === 'string' && UUID.test(id))),
  ].slice(0, MAX_WORK_PROMPTS);
  if (!domain || !ids.length) return null;

  const since = new Date(now.getTime() - detection.windowDays * DAY_MS).toISOString();
  const { data, error } = await db
    .from('prompt_results')
    .select('competitor_mentions, citations')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .eq('mention_count', 0)
    .in('prompt_id', ids)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(SOURCE_ANSWERS_READ);
  if (error) throw new Error(`prompt_results read: ${error.message}`);
  const cites = (answer) =>
    (Array.isArray(answer.citations) ? answer.citations : []).some((cite) => {
      const host = extractHostname(cite?.url);
      return host === domain || Boolean(host?.endsWith(`.${domain}`));
    });
  const citing = (data ?? []).filter(cites);
  const counts = new Map();
  for (const answer of citing) {
    const named = new Set(
      (Array.isArray(answer.competitor_mentions) ? answer.competitor_mentions : [])
        .filter((m) => (m?.mention_count ?? 0) > 0 && m?.competitor_id)
        .map((m) => String(m.competitor_id)),
    );
    for (const id of named) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const [top] = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  if (!top) return null;

  const { data: rows, error: namesError } = await db
    .from('competitors')
    .select('id, name')
    .eq('brand_id', brandId)
    .eq('id', top[0])
    .limit(1);
  if (namesError) throw new Error(`competitors read: ${namesError.message}`);
  const name = typeof rows?.[0]?.name === 'string' ? rows[0].name.trim() : '';
  return name ? { name, answers: top[1], read: citing.length } : null;
}

/**
 * The prompt ids mapped to these pages (prompt_target_urls), in the pages'
 * order. Not yet the brand's: the prompts read keeps only its own, as a URL
 * may be mapped by another brand's prompt too.
 */
async function mappedPromptIds(db, urls) {
  if (!urls.length) return [];
  const { data, error } = await selectInChunks(addressForms(urls), (chunk) =>
    db.from('prompt_target_urls').select('prompt_id, url').in('url', chunk),
  );
  if (error) throw new Error(`prompt_target_urls read: ${error.message}`);
  const order = new Map(urls.map((url, i) => [bareOf(url), i]));
  const ids = [...(data ?? [])]
    .filter((row) => typeof row.prompt_id === 'string' && UUID.test(row.prompt_id))
    .sort(
      (a, b) => (order.get(bareOf(String(a.url))) ?? 0) - (order.get(bareOf(String(b.url))) ?? 0),
    )
    .map((row) => row.prompt_id);
  return [...new Set(ids)].slice(0, MAX_WORK_PROMPTS);
}

/**
 * The Site Audit checks these pages fail, on each page's latest completed
 * audit of the brand's, as the audit names them: the most pages' first.
 */
async function failingChecks(db, brandId, urls) {
  if (!urls.length) return [];
  const forms = addressForms(urls);
  const reads = await Promise.all(
    ['url', 'final_url'].map((column) =>
      db
        .from('site_audits')
        .select('id, url, final_url, completed_at')
        .eq('brand_id', brandId)
        .eq('status', 'completed')
        .in(column, forms)
        .order('completed_at', { ascending: false })
        .limit(MAX_WORK_TARGETS * 4),
    ),
  );
  for (const { error } of reads) if (error) throw new Error(`site_audits read: ${error.message}`);
  // The latest audit per page, as the nightly detector keys it (final_url, else url).
  const latest = new Map();
  for (const audit of reads
    .flatMap(({ data }) => data ?? [])
    .sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)))) {
    const page = bareOf(String(audit.final_url || audit.url || ''));
    if (page && !latest.has(page)) latest.set(page, audit.id);
  }
  if (latest.size === 0) return [];

  const { data, error } = await db
    .from('audit_signal_results')
    .select('audit_id, signal_key')
    .in('audit_id', [...new Set(latest.values())])
    .eq('status', 'fail');
  if (error) throw new Error(`audit_signal_results read: ${error.message}`);
  const pagesFailing = new Map();
  for (const row of data ?? []) {
    const label = describeSignal(row.signal_key)?.label ?? row.signal_key;
    if (typeof label !== 'string' || !label.trim()) continue;
    const audits = pagesFailing.get(label.trim()) ?? new Set();
    audits.add(row.audit_id);
    pagesFailing.set(label.trim(), audits);
  }
  return [...pagesFailing]
    .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b))
    .map(([label]) => label);
}

/**
 * The brand's pages on the same subject as `url`, to link to it from: the
 * closest by the words of its title, first heading and address
 * (page-matching.js), the page itself and the action's other pages left out.
 */
export function linkFromPages(url, targets, pages) {
  const own = new Set([url, ...targets].map(bareOf));
  const page = pages.find((row) => bareOf(row.url) === bareOf(url));
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    // A path already.
  }
  const words = `${page?.title ?? ''} ${page?.h1 ?? ''} ${path.replace(/[-_/]+/g, ' ')}`;
  const others = pages.filter((row) => !own.has(bareOf(row.url)));
  return candidatePages(words, others, MAX_LINK_FROM).map((row) => row.url);
}

/**
 * @param {string} brandId
 * @param {Record<string, unknown>} payload
 * @param {{ db?: object, kind?: string, signals?: object[], now?: Date }} [options]
 *   `kind`: the action's definition id, for what its page tasks name (above);
 *   `signals`: its signals, whose positions name a competitor action's prompts
 *   and whose examples name a source's; `now`: the night the action opens
 * @returns {Promise<{ prompts: {id: string, text: string}[], siteType: string|null,
 *   pages: {url: string, title: string|null, h1: string|null, description: string|null}[],
 *   checks: string[], linkFrom: string[], targetPages: {prompt: string, url: string}[],
 *   sourceRival: {name: string, answers: number, read: number}|null }>}
 */
export async function readWorkContext(
  brandId,
  payload = {},
  { db = supabaseAdmin, kind = null, signals = [], now = new Date() } = {},
) {
  const urls = (pageFacts(payload)?.pages ?? [])
    .filter((url) => /^https?:\/\//i.test(url))
    .slice(0, MAX_WORK_TARGETS);
  let ids = workPromptIds(payload);
  if (!ids.length && MAPPED_PROMPT_KINDS.has(kind)) ids = await mappedPromptIds(db, urls);
  if (!ids.length && TARGET_PAGE_KINDS.has(kind)) ids = signalPromptIds(signals);
  const linking = LINK_FROM_KINDS.has(kind) && urls.length > 0;
  const [promptsRes, brandRes, pagesRes, checks, rival] = await Promise.all([
    ids.length
      ? db
          .from('prompts')
          .select('id, text, prompt_sets!inner(brand_id)')
          .eq('prompt_sets.brand_id', brandId)
          .in('id', ids)
      : { data: [], error: null },
    db
      .from('brands')
      .select('site_type, industry, shopping_mode_enabled')
      .eq('id', brandId)
      .maybeSingle(),
    writesNewPage(payload) || linking
      ? db
          .from('site_pages')
          .select('url, title, h1, description')
          .eq('brand_id', brandId)
          .order('ai_citations', { ascending: false })
          .limit(MAX_WORK_PAGES)
      : { data: [], error: null },
    AUDIT_CHECK_KINDS.has(kind) ? failingChecks(db, brandId, urls) : [],
    SOURCE_RIVAL_KINDS.has(kind) ? sourceRival(db, brandId, signals, now) : null,
  ]);
  if (promptsRes.error) throw new Error(`prompts read: ${promptsRes.error.message}`);
  if (brandRes.error) throw new Error(`brand read: ${brandRes.error.message}`);
  if (pagesRes.error) throw new Error(`site_pages read: ${pagesRes.error.message}`);

  const sitePages = (pagesRes.data ?? []).filter((row) => typeof row.url === 'string');
  const texts = new Map(
    (promptsRes.data ?? [])
      .filter((row) => typeof row.text === 'string' && row.text.trim())
      .map((row) => [row.id, row.text.trim()]),
  );
  const kept = ids.filter((id) => texts.has(id));
  const targets = TARGET_PAGE_KINDS.has(kind) ? await targetUrls(db, kept) : new Map();
  return {
    prompts: kept.map((id) => ({ id, text: texts.get(id) })),
    siteType: statedSiteTypeOf({
      siteType: brandRes.data?.site_type,
      industry: brandRes.data?.industry,
      shoppingModeEnabled: brandRes.data?.shopping_mode_enabled,
    }),
    // Only a new page's tasks read the brand's pages (new-page.js).
    pages: writesNewPage(payload) ? sitePages : [],
    checks,
    linkFrom: linking ? linkFromPages(urls[0], urls, sitePages) : [],
    // A competitor action's prompts' pages, in its prompts' order (AC queue 3).
    targetPages: kept
      .filter((id) => targets.has(id))
      .map((id) => ({ prompt: texts.get(id), url: targets.get(id) })),
    // A source action's competitor, named in its answers (AC queue 4).
    sourceRival: rival,
  };
}
