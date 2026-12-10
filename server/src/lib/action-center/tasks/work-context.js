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
 * For a search action (AC queue 5): the prompts its Search Console queries
 * match, or, for a fan-out, the prompts whose latest answers ran its
 * searches and the competitor those answers name most; each prompt read
 * back as the brand's own, with its Target URL.
 *
 * For a country or platform action (AC queue 6): the prompts behind its gap
 * or drop, from the brand's daily presence per prompt (insights_prompt_daily):
 * those AI names it for in the best region or on the best platform and not
 * in the action's, or last week and not this week; then those it isn't
 * named for there. Each read back as the brand's own, with its Target URL.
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
    // The search actions (AC queue 5): their queries' prompts' pages.
    'align_search_and_ai_content',
    'capture_fanout_opportunities',
    'convert_search_demand',
    'improve_low_ctr_pages',
    'protect_organic_on_ai_pages',
    'recover_search_performance',
    // The country and platform actions (AC queue 6).
    'expand_country_visibility',
    'expand_platform_visibility',
    'protect_platform_visibility',
    'recover_platform_visibility',
  ]),
);
/** The kinds whose tasks name the competitor a source's answers name (AC queue 4). */
export const SOURCE_RIVAL_KINDS = Object.freeze(new Set(['earn_third_party_presence']));
/** The newest answers read to find it, as competitor-evidence.js reads a competitor's. */
export const SOURCE_ANSWERS_READ = 100;
/** The kinds whose prompts are those whose answers ran their searches (AC queue 5). */
export const FANOUT_PROMPT_KINDS = Object.freeze(new Set(['capture_fanout_opportunities']));
/** The newest answers read for them: only some engines run searches. */
export const FANOUT_ANSWERS_READ = 200;
/**
 * The kinds whose prompts are those behind a country or platform gap or drop
 * (AC queue 6): the column of insights_prompt_daily the signal's place is
 * in, the payload fields naming it and the best one, and whether a citation
 * counts as being there (the platform gap counts both, record.js).
 */
export const PLACE_PROMPT_KINDS = Object.freeze({
  expand_country_visibility: {
    kinds: ['country_gap'],
    column: 'region',
    place: 'region',
    best: 'bestRegion',
  },
  expand_platform_visibility: {
    kinds: ['platform_gap'],
    column: 'model_used',
    place: 'platform',
    best: 'bestPlatform',
    cited: true,
  },
  protect_platform_visibility: {
    kinds: ['platform_slipping'],
    column: 'platform',
    place: 'platform',
  },
  recover_platform_visibility: { kinds: ['platform_drop'], column: 'platform', place: 'platform' },
});
/** The daily rows read for them: one place, or two, over two weeks. */
export const PLACE_ROWS_READ = 5000;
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
  const rows = (value) => (Array.isArray(value) ? value : []);
  const ids = rows(signals).flatMap((signal) => [
    ...rows(signal?.payload?.positions).map((row) => row?.promptId),
    // A Search Console query's matched prompt (AC queue 5).
    ...rows(signal?.payload?.targets).map((row) => row?.promptId),
  ]);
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
  return topCompetitor(db, brandId, (data ?? []).filter(cites));
}

/**
 * The competitor named in the most of these answers, by its name in the
 * brand's own list: `{ name, answers, read }` (answers naming it, of those
 * given), or null with none.
 */
async function topCompetitor(db, brandId, answers) {
  const counts = new Map();
  for (const answer of answers) {
    const named = new Set(
      (Array.isArray(answer.competitor_mentions) ? answer.competitor_mentions : [])
        .filter((m) => (m?.mention_count ?? 0) > 0 && m?.competitor_id)
        .map((m) => String(m.competitor_id)),
    );
    for (const id of named) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const [top] = [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  if (!top) return null;

  const { data: rows, error } = await db
    .from('competitors')
    .select('id, name')
    .eq('brand_id', brandId)
    .eq('id', top[0])
    .limit(1);
  if (error) throw new Error(`competitors read: ${error.message}`);
  const name = typeof rows?.[0]?.name === 'string' ? rows[0].name.trim() : '';
  return name ? { name, answers: top[1], read: answers.length } : null;
}

/** A search as an answer's `search_queries` or an action's target keeps it, compared. */
const searchKey = (value) =>
  (typeof value === 'string' ? value : (value?.query ?? value?.id ?? value?.label ?? ''))
    .toString()
    .trim()
    .toLowerCase();

/**
 * A fan-out action's prompts and competitor: of the brand's latest answers
 * that don't name it, in the window its signal measured, those that ran one
 * of its searches. `{ ids, rival }`: the prompts behind them, those that ran
 * the most first; and the competitor named most where its first search ran.
 */
async function fanoutAnswers(db, brandId, payload, now) {
  const searches = (Array.isArray(payload?.targets) ? payload.targets : [])
    .map(searchKey)
    .filter(Boolean);
  if (!searches.length) return { ids: [], rival: null };
  const wanted = new Set(searches);
  const since = new Date(now.getTime() - detection.windowDays * DAY_MS).toISOString();
  const { data, error } = await db
    .from('prompt_results')
    .select('prompt_id, competitor_mentions, search_queries')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .eq('mention_count', 0)
    .not('search_queries', 'is', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(FANOUT_ANSWERS_READ);
  if (error) throw new Error(`prompt_results read: ${error.message}`);

  const ran = (answer) =>
    new Set((Array.isArray(answer.search_queries) ? answer.search_queries : []).map(searchKey));
  const counts = new Map();
  const first = [];
  for (const answer of data ?? []) {
    const queries = ran(answer);
    const hits = [...queries].filter((query) => wanted.has(query)).length;
    if (!hits) continue;
    if (typeof answer.prompt_id === 'string' && UUID.test(answer.prompt_id)) {
      counts.set(answer.prompt_id, (counts.get(answer.prompt_id) ?? 0) + hits);
    }
    if (queries.has(searches[0])) first.push(answer);
  }
  const ids = [...counts]
    .sort(([, x], [, y]) => y - x)
    .map(([id]) => id)
    .slice(0, MAX_WORK_PROMPTS);
  return { ids, rival: await topCompetitor(db, brandId, first) };
}

/** A day `n` days before `now`, as insights_prompt_daily keeps it. */
const dayBefore = (now, n) => new Date(now.getTime() - n * DAY_MS).toISOString().slice(0, 10);

/**
 * The prompts behind a country or platform action's gap or drop, those it
 * lost first: named in the best place and not the action's (a gap), or last
 * week and not this week (a drop); then those it isn't named for there this
 * week. The brand's own daily rows, newest first.
 */
async function placePromptIds(db, brandId, kind, signals, now) {
  const spec = PLACE_PROMPT_KINDS[kind];
  const signal = (Array.isArray(signals) ? signals : []).find((s) => spec.kinds.includes(s?.kind));
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const place = text(signal?.payload?.[spec.place]);
  if (!place) return [];
  const best = spec.best ? text(signal.payload[spec.best]) || null : null;
  const curFrom = dayBefore(now, detection.windowDays - 1);
  const { data, error } = await db
    .from('insights_prompt_daily')
    .select(`prompt_id, day, has_mention, has_citation, ${spec.column}`)
    .eq('brand_id', brandId)
    .in(spec.column, best ? [place, best] : [place])
    .gte('day', best ? curFrom : dayBefore(now, 2 * detection.windowDays - 1))
    .order('day', { ascending: false })
    .limit(PLACE_ROWS_READ);
  if (error) throw new Error(`insights_prompt_daily read: ${error.message}`);

  const prompts = new Map();
  for (const row of data ?? []) {
    if (typeof row.prompt_id !== 'string' || !UUID.test(row.prompt_id)) continue;
    const seen = Boolean(row.has_mention || (spec.cited && row.has_citation));
    const entry = prompts.get(row.prompt_id) ?? { ran: false, now: false, lost: false };
    const current = typeof row.day === 'string' && row.day >= curFrom;
    if (row[spec.column] === place) {
      if (current) {
        entry.ran = true;
        entry.now ||= seen;
      } else if (!best) entry.lost ||= seen;
    } else if (current) entry.lost ||= seen;
    prompts.set(row.prompt_id, entry);
  }
  const missing = [...prompts].filter(([, e]) => e.ran && !e.now);
  return [...missing.filter(([, e]) => e.lost), ...missing.filter(([, e]) => !e.lost)]
    .map(([id]) => id)
    .slice(0, MAX_WORK_PROMPTS);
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
 *   sourceRival: {name: string, answers: number, read: number}|null,
 *   fanoutRival: {name: string, answers: number, read: number}|null }>}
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
  // A fan-out action's prompts and competitor, from the answers that ran its searches.
  const fanout = FANOUT_PROMPT_KINDS.has(kind)
    ? await fanoutAnswers(db, brandId, payload, now)
    : null;
  if (!ids.length && fanout) ids = fanout.ids;
  // A country or platform action's prompts, behind its gap or drop (AC queue 6).
  if (!ids.length && Object.hasOwn(PLACE_PROMPT_KINDS, kind)) {
    ids = await placePromptIds(db, brandId, kind, signals, now);
  }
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
    // A fan-out action's competitor, named where its first search ran (AC queue 5).
    fanoutRival: fanout?.rival ?? null,
  };
}
