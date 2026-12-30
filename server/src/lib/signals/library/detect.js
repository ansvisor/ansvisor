/**
 * The V1 library's detectors, run for one brand (#818).
 *
 * Ten families, one per read. Each asks Postgres for a compact summary
 * through an `ae_*` function (00091), hands it to the pure classifiers in
 * classify.js, and turns what they decide into signal candidates the
 * recorder writes like any other.
 *
 * Every family is isolated. A read that fails — a timeout on a large brand,
 * a source that errors — costs that family's signals for the night and
 * nothing else. That is the lesson of #829 and #834, where one call site's
 * timeout threw the whole pass. And a family that failed reports its kinds as
 * unread, so the recorder does not take its silence for recovery and close
 * every open signal of those kinds.
 *
 * Families whose source the brand lacks do not run at all. Search Console
 * detectors for a brand without Search Console would read nothing and cost a
 * round trip; worse, they would report their kinds as read and resolve
 * nothing — which is right — but only by accident.
 */

import { MAX_TARGET_IDS } from '../../target-ids.js';
import supabaseAdmin from '../../../config/supabase.js';
import { logger } from '../../logger.js';
import { resolve } from '../../../config/action-engine.js';
import { resolveBrandSources } from '../../action-center/sources.js';
import * as c from './classify.js';
import { isTransientDbError } from '../../pulse/metrics.js';
import { describeSignal } from '../../audit/rubric.js';
import { canonicalIssue } from '../../audit/canonical.js';
import { TRAFFIC_WINDOW_DAYS } from '../traffic-evidence.js';
import { chooseBridgeLinks } from '../../action-center/bridge-links.js';
import { chooseProductPages } from '../../action-center/product-page-groups.js';
import { pageKey } from '../../audit/history.js';
import { siteTypeOf } from '../../content-page-types.js';
import { ownDomainMatcher } from '../../response-parser.js';
import { citedPageKey } from '../../citations/page-url.js';
import { decayRule, fillDays as fillDecayDays, pageDecay } from '../../citations/decay.js';
import { mergedCompetitorDomains } from '../../competitor-aliases.js';
import { readSourceRules, sourceAllowed } from '../../content-rules.js';
import { readPaidWatch } from '../../ads/paid-watch.js';
import { EARNABLE_ROLES, readSiteRoles } from '../source-roles.js';
import { GONE_STATUSES, brokenFromSiteReads, pagePath } from '../broken-cited-pages.js';

const { library: t } = resolve();
const DAY_MS = 86_400_000;
/** Every page the AI Traffic list has for the bridge links' pairs: site_pages keeps 500. */
const BRIDGE_PAGES_LIMIT = 1000;
/** Days of shopping cards, AI visits and sales the product pages are chosen on. */
const PRODUCT_PAGES_DAYS = 30;
/** Prompts a product page's target names it is asked in, by text (AC queue 2). */
const PRODUCT_ASKED_IN = 3;

const AI = ['ai_results'];
const GSC = ['gsc'];
const GA = ['ga4'];
const AUDIT = ['site_audit'];
const GOOGLE_ADS = ['google_ads'];

/** Midnight UTC `daysAgo` days before today's: whole days, so a pass early in
 *  the morning compares full weeks rather than a few hours of today. */
function utcMidnight(now, daysAgo) {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(today - daysAgo * DAY_MS).toISOString();
}

/**
 * The second before `iso`. ai_traffic_merged keeps Analytics rows through
 * p_to's day (00176), so a window ending at midnight is read up to the
 * second before with p_to_inclusive: an exclusive midnight would put that
 * day's Analytics in both weeks.
 */
function lastSecond(iso) {
  return new Date(Date.parse(iso) - 1000).toISOString();
}

/** The last seven whole days and the seven before, each up to its last second. */
export function weeklyWindows(now) {
  return {
    cur: { from: utcMidnight(now, 7), to: lastSecond(utcMidnight(now, 0)) },
    prev: { from: utcMidnight(now, 14), to: lastSecond(utcMidnight(now, 7)) },
  };
}

function isoDay(now, daysAgo) {
  return new Date(now.getTime() - daysAgo * DAY_MS).toISOString().slice(0, 10);
}

const RPC_RETRIES = 2;
const RPC_RETRY_DELAY_MS = 3_000;

/**
 * One read, retried on a transient timeout.
 *
 * The largest brand's citation read runs in under two seconds alone and timed
 * out under load on the first end-to-end run. A timeout is transient by
 * nature; the pulse has retried its reads since #687, and these did not.
 */
async function rpc(name, params, attempt = 0) {
  const { data, error } = await supabaseAdmin.rpc(name, params);
  if (error) {
    if (attempt < RPC_RETRIES && isTransientDbError(error.message)) {
      await new Promise((resolve) => setTimeout(resolve, RPC_RETRY_DELAY_MS * (attempt + 1)));
      return rpc(name, params, attempt + 1);
    }
    throw new Error(`${name}: ${error.message}`);
  }
  return data;
}

/** Pages through a select, because PostgREST caps a response at 1000 rows
 *  and a silent cap is how a detector ends up judging part of the data. */
async function selectAll(build) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

/** Owned pages whose "cited there now" pages are read, the biggest losses first. */
const DECAY_DETAIL_PAGES = 5;
/** Prompts a stopped page names, the ones it was cited on most first. */
const DECAY_DETAIL_PROMPTS = 5;

/**
 * The brand's own pages that stopped being cited (#3648), by the rule
 * Citations › Decay uses (lib/citations/decay.js), over the last
 * decayLookbackDays of the daily rollups (citation_url_decay, 00667). For the
 * biggest losses, the pages the same prompts and platforms cite since
 * (citation_url_decay_detail, 00668). Only stored citations are read.
 */
async function stoppedOwnedPages(ctx) {
  const dayTo = ctx.now.toISOString().slice(0, 10);
  const dayFrom = new Date(ctx.now.getTime() - (t.decayLookbackDays - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const [read, domainRows] = await Promise.all([
    rpc('citation_url_decay', {
      p_brand_id: ctx.brandId,
      p_day_from: dayFrom,
      p_day_to: dayTo,
      p_min_citations: t.decayMinPeakCitations,
    }),
    selectAll(() =>
      supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', ctx.brandId).order('id'),
    ),
  ]);
  const isOwn = ownDomainMatcher(domainRows.map((row) => row.domain));
  const days = fillDecayDays(dayFrom, dayTo, read?.days ?? []);
  const rule = decayRule(t);
  const stopped = [];
  for (const row of read?.urls ?? []) {
    if (!isOwn(row.url)) continue;
    const cited = new Map(row.days.map((day, i) => [day, Number(row.counts[i] ?? 0)]));
    // At the platforms' own level (00784): one that cites less is no loss.
    const levels = row.levels
      ? new Map(row.days.map((day, i) => [day, Number(row.levels[i] ?? 0)]))
      : cited;
    const decay = pageDecay(days, cited, rule, levels);
    if (decay?.status === 'stopped') {
      stopped.push({
        url: row.url,
        urlIds: row.url_ids ?? [],
        ...decay,
        citedInstead: [],
        prompts: [],
        platforms: [],
      });
    }
  }
  stopped.sort((a, b) => b.peakCitations - a.peakCitations || a.url.localeCompare(b.url));

  for (const page of stopped.slice(0, DECAY_DETAIL_PAGES)) {
    const detail = await rpc('citation_url_decay_detail', {
      p_brand_id: ctx.brandId,
      p_url: page.url,
      p_day_from: dayFrom,
      p_day_to: dayTo,
      p_recent_days: t.decayWindowDays,
      ...(page.urlIds.length > 0 ? { p_url_ids: page.urlIds } : {}),
    });
    const counts = new Map();
    for (const rep of detail?.replacements ?? []) {
      for (const u of rep.urls ?? []) counts.set(u.url, (counts.get(u.url) ?? 0) + u.citations);
    }
    // Where it stopped: the prompts and platforms not citing it lately.
    const gone = (detail?.pairs ?? []).filter((pair) => pair.recent === 0);
    const prompts = new Map();
    for (const pair of gone) {
      if (pair.prompt_id && !prompts.has(pair.prompt_id)) {
        prompts.set(pair.prompt_id, { id: pair.prompt_id, text: pair.prompt_text ?? '' });
      }
    }
    page.prompts = [...prompts.values()].slice(0, DECAY_DETAIL_PROMPTS);
    page.platforms = [...new Set(gone.map((pair) => pair.model).filter(Boolean))];
    page.citedInstead = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([url]) => url);
  }
  return stopped;
}

/**
 * A finding about a group — prompts, pages, queries — as one signal. It
 * names its first 50 targets; a bigger group lists every target's id too
 * (`targetIds`), so the action it starts counts and keeps the whole group
 * (AC-009: one count everywhere).
 */
export function group(kind, entity, rows, toTarget, source, extra = {}) {
  const ids =
    rows.length > 50
      ? {
          targetIds: rows.slice(0, MAX_TARGET_IDS).map((row) => {
            const target = toTarget(row);
            return String(target.id ?? target.label ?? '');
          }),
        }
      : {};
  return {
    kind,
    dedupKey: kind,
    source,
    payload: { entity, targets: rows.slice(0, 50).map(toTarget), ...ids, ...extra },
    previousValue: null,
    currentValue: rows.length,
    changeValue: null,
  };
}

/** A finding about one thing — a topic, a platform, a source, a competitor. */
export function single(kind, key, entity, target, source, values = {}, extra = {}) {
  return {
    kind,
    dedupKey: `${kind}:${key}`,
    source,
    payload: { entity, targets: [target], ...extra },
    previousValue: values.previous ?? null,
    currentValue: values.current ?? null,
    changeValue: values.change ?? null,
  };
}

/**
 * Keeps a kind's signals to the configured maximum, strongest first.
 *
 * The rest are marked, not dropped: they were still detected, and the pass
 * needs to know that. A finding that slips from fifth to sixth has not ended,
 * and closing it would tell the user a problem was solved when it only moved
 * down a list.
 */
export function cap(candidates, score) {
  const byKind = new Map();
  for (const candidate of candidates) {
    byKind.set(candidate.kind, [...(byKind.get(candidate.kind) ?? []), candidate]);
  }
  return [...byKind.values()].flatMap((list) => {
    const kept = new Set(c.strongest(list, score, t.maxSignalsPerKind));
    return list.map((candidate) =>
      kept.has(candidate) ? candidate : { ...candidate, overflow: true },
    );
  });
}

/**
 * Whether a competitor id is one the brand still tracks: a deleted one, or
 * one merged into another (00543), keeps its rollup rows (its history) but
 * raises no signal. A context without the read (a test's) takes every id.
 */
async function trackedCompetitors(ctx) {
  if (typeof ctx.liveCompetitorIds !== 'function') return () => true;
  const ids = await ctx.liveCompetitorIds();
  return (id) => ids.has(id);
}

/**
 * What a source signal is about, beyond the site's name (00580): its most
 * cited pages and the prompts whose answers cite it most, in the window.
 * Best effort: without them the signal still names its site.
 */
async function attachSourcePages(ctx, candidates) {
  if (!candidates.length) return;
  let read;
  let texts;
  try {
    [read, texts] = await Promise.all([
      rpc('ae_source_pages', {
        p_brand_id: ctx.brandId,
        p_from: new Date(ctx.now.getTime() - t.windowDays * DAY_MS).toISOString(),
        p_domains: [...new Set(candidates.map((x) => x.payload.domain))],
      }),
      ctx.promptTexts(),
    ]);
  } catch (err) {
    logger.warn({ err, brandId: ctx.brandId }, '[signals] source pages not read');
    return;
  }
  for (const candidate of candidates) {
    const entry = read?.[candidate.payload.domain];
    if (!entry) continue;
    candidate.payload.exampleUrls = (entry.pages ?? [])
      .filter((page) => typeof page?.url === 'string')
      .map((page) => ({ url: page.url, answers: Number(page.answers) || 0 }));
    candidate.payload.examplePrompts = (entry.prompts ?? [])
      .filter((prompt) => texts.has(prompt?.id))
      .map((prompt) => ({
        id: prompt.id,
        text: texts.get(prompt.id),
        answers: Number(prompt.answers) || 0,
      }));
  }
}

/**
 * Lazily-loaded, memoised reads shared between families, so the prompt
 * summary two families need is fetched once.
 */
export function context(brandId, now, sources) {
  const memo = new Map();
  const once = (key, load) => {
    if (!memo.has(key)) memo.set(key, load());
    return memo.get(key);
  };
  const week = {
    p_brand_id: brandId,
    p_cur_from: isoDay(now, t.windowDays - 1),
    p_cur_to: isoDay(now, 0),
    p_prev_from: isoDay(now, 2 * t.windowDays - 1),
    p_prev_to: isoDay(now, t.windowDays),
  };

  return {
    brandId,
    now,
    sources,
    week,
    prompts: () => once('prompts', () => rpc('ae_prompt_stats', week)),
    /** The brand's own pages' citations, this week and last. */
    ownedCitations: () =>
      once('ownedCitations', () =>
        rpc('ae_owned_citations', {
          p_brand_id: brandId,
          p_cur_from: new Date(now.getTime() - t.windowDays * DAY_MS).toISOString(),
          p_prev_from: new Date(now.getTime() - 2 * t.windowDays * DAY_MS).toISOString(),
        }),
      ),
    /** Those that stopped being cited. */
    stoppedPages: () => once('stoppedPages', () => stoppedOwnedPages({ brandId, now })),
    dimensions: () => once('dimensions', () => rpc('ae_dimension_stats', week)),
    // This week against last over the prompts both asked (00753): what a fall
    // or a rise is judged by. The levels stay over everything asked.
    samePrompts: () => once('samePrompts', () => rpc('ae_same_prompt_weeks', week)),
    organizationId: () =>
      once('organizationId', async () => {
        const { data, error } = await supabaseAdmin
          .from('brands')
          .select('organization_id')
          .eq('id', brandId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data?.organization_id ?? null;
      }),
    // The brand's tracked competitors: one deleted, or merged into another
    // (00543), is out of the table, and its past rollup rows raise nothing.
    liveCompetitorIds: () =>
      once('liveCompetitorIds', async () => {
        const rows = await selectAll(() =>
          supabaseAdmin.from('competitors').select('id').eq('brand_id', brandId).order('id'),
        );
        return new Set(rows.map((r) => r.id));
      }),
    promptTexts: () =>
      once('promptTexts', async () => {
        const sets = await selectAll(() =>
          supabaseAdmin.from('prompt_sets').select('id').eq('brand_id', brandId),
        );
        if (sets.length === 0) return new Map();
        const rows = await selectAll(() =>
          supabaseAdmin
            .from('prompts')
            .select('id, text')
            .in(
              'prompt_set_id',
              sets.map((s) => s.id),
            ),
        );
        return new Map(rows.map((r) => [r.id, r.text]));
      }),
    topicNames: () =>
      once('topicNames', async () => {
        const rows = await selectAll(() =>
          supabaseAdmin.from('topics').select('id, name').eq('brand_id', brandId),
        );
        return new Map(rows.map((r) => [r.id, r.name]));
      }),
    traffic: () =>
      once('traffic', () =>
        rpc('ae_ai_traffic_pages', {
          p_brand_id: brandId,
          p_cur_from: isoDay(now, TRAFFIC_WINDOW_DAYS - 1),
          p_cur_to: isoDay(now, 0),
          p_prev_from: isoDay(now, TRAFFIC_WINDOW_DAYS * 2 - 1),
          p_prev_to: isoDay(now, TRAFFIC_WINDOW_DAYS),
        }),
      ),
    // AI visits as the AI Traffic page counts them (00176: the snippet on the
    // days it ran, Analytics on the rest), over the last seven whole days
    // and the seven before (AT-013).
    weeklyVisits: () =>
      once('weeklyVisits', async () => {
        const read = ({ from, to }) =>
          rpc('ai_traffic_merged', {
            p_brand_id: brandId,
            p_from: from,
            p_to: to,
            p_to_inclusive: true,
            p_analytics: true,
          });
        const windows = weeklyWindows(now);
        const [cur, prev] = await Promise.all([read(windows.cur), read(windows.prev)]);
        return { cur: cur ?? {}, prev: prev ?? {} };
      }),
    // The pages AI visitors landed on that don't exist, over the last seven
    // days (AT-012, 00186).
    brokenLinks: () =>
      once('brokenLinks', () =>
        rpc('ai_traffic_broken_links', {
          p_brand_id: brandId,
          p_from: utcMidnight(now, 7),
          p_to: now.toISOString(),
          p_limit: 50,
          p_offset: 0,
        }),
      ),
    // The brand's cited pages whose last read found them gone (#3523), with
    // the working pages a redirect may point to: site_pages read 2xx, and
    // the sitemap's addresses. Stored statuses only; nothing is fetched.
    citedPageReads: () =>
      once('citedPageReads', async () => {
        const pages = await selectAll(() =>
          supabaseAdmin
            .from('site_pages')
            .select('url, fetch_status, ai_citations')
            .eq('brand_id', brandId)
            .gt('ai_citations', 0)
            .in('fetch_status', GONE_STATUSES)
            .order('url'),
        );
        if (pages.length === 0) return { pages, live: [] };
        const [read, listed] = await Promise.all([
          selectAll(() =>
            supabaseAdmin
              .from('site_pages')
              .select('url, ga_sessions')
              .eq('brand_id', brandId)
              .gte('fetch_status', 200)
              .lte('fetch_status', 299)
              .order('url'),
          ),
          selectAll(() =>
            supabaseAdmin
              .from('site_sitemap_urls')
              .select('url')
              .eq('brand_id', brandId)
              .order('url'),
          ),
        ]);
        const live = [
          ...read.map((r) => ({ url: r.url, weight: Number(r.ga_sessions) || 0 })),
          ...listed.map((r) => ({ url: r.url, weight: 0 })),
        ];
        return { pages, live };
      }),
    // The AI bot report's alert: cited pages no search bot read in the last
    // 30 days (AT-011, 00185). Its window is its own, whatever days are asked.
    botReport: () =>
      once('botReport', () =>
        rpc('ai_bot_report', {
          p_brand_id: brandId,
          p_since: isoDay(now, 0),
          p_until: isoDay(now, 0),
          p_limit: 0,
        }),
      ),
    gsc: () =>
      once('gsc', () =>
        rpc('ae_gsc_queries', {
          p_brand_id: brandId,
          p_cur_from: isoDay(now, 27),
          p_cur_to: isoDay(now, 0),
          p_prev_from: isoDay(now, 55),
          p_prev_to: isoDay(now, 28),
        }),
      ),
  };
}

/** On a signal judged by the prompts asked in both weeks (00753): its text says so. */
const SAME_PROMPTS = Object.freeze({ samePrompts: true });

/** A rate to three places: what the drawer shows. */
const rounded = (value) => Math.round(value * 1000) / 1000;

/**
 * A page of AI traffic as the drawer shows it (AC-001): its sessions, and
 * from Analytics what its AI visitors did, the engagement and key events the
 * classification compares with the site's. The snippet counts visits only.
 */
function trafficTarget(p) {
  const target = {
    id: p.page,
    label: p.page,
    before: p.prev_sessions ?? 0,
    now: p.cur_sessions ?? 0,
  };
  if (p.source !== 'analytics') return target;
  const sessions = p.cur_sessions ?? 0;
  const share = (part) => (sessions > 0 ? rounded((part ?? 0) / sessions) : null);
  return {
    ...target,
    engagedRate: share(p.cur_engaged),
    keyEvents: p.cur_key_events ?? 0,
    keyEventsBefore: p.prev_key_events ?? 0,
    // Key events per session, as the classification compares them: can pass 1.
    keyRate: share(p.cur_key_events),
  };
}

export const promptTarget = (texts) => (p) => ({
  id: p.prompt_id,
  label: String(texts.get(p.prompt_id) ?? '').slice(0, 160),
  volume: p.volume ?? 0,
});

/**
 * The topics AI names the brand in only sometimes: the prompts
 * unsteady_prompts (00803) gives, one signal per topic with enough of them,
 * near-alike questions together. A topic that already has a signal of its
 * own tonight (uncovered, partial, slipping, dropped) is left to it.
 */
export function unsteadyTopics({ cells, stats, names, texts, t }) {
  const byPrompt = new Map();
  for (const cell of cells ?? []) {
    byPrompt.set(cell.prompt_id, [...(byPrompt.get(cell.prompt_id) ?? []), cell]);
  }
  const taken = new Set(
    c
      .topicCoverage(stats, t)
      .filter((topic) => c.classifyTopic(topic, t))
      .map((topic) => topic.topicId),
  );
  const byTopic = new Map();
  for (const p of stats) {
    if (!p.topic_id || taken.has(p.topic_id) || !byPrompt.has(p.prompt_id)) continue;
    byTopic.set(p.topic_id, [...(byTopic.get(p.topic_id) ?? []), p]);
  }
  const found = [];
  for (const [topicId, prompts] of byTopic) {
    if (prompts.length < t.promptGroupMin) continue;
    const on = prompts.flatMap((p) => byPrompt.get(p.prompt_id));
    const share = (named, answers) => {
      const sum = (key) => on.reduce((n, cell) => n + (Number(cell[key]) || 0), 0);
      return Math.round((sum(named) / Math.max(sum(answers), 1)) * 100);
    };
    const ordered = [...prompts].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
    const target = promptTarget(texts);
    found.push({
      ...group(
        'topic_unsteady',
        'prompts',
        ordered,
        // A page is mapped to it, or one of the brand's has been cited for it.
        (p) => ({
          ...target(p),
          mapped: Boolean(p.has_target_url || p.cur_citation_days || p.prev_citation_days),
        }),
        AI,
        {
          topicId,
          topicName: names.get(topicId) ?? '',
          prompts: prompts.length,
          platforms: [...new Set(on.map((cell) => cell.platform))],
        },
      ),
      dedupKey: `topic_unsteady:${topicId}`,
      // The 30 days' share, then the last 7 days': two windows, so no change.
      previousValue: share('named', 'answers'),
      currentValue: share('named_7', 'answers_7'),
    });
  }
  return found;
}

/** A page's address without its path: a site's home page. */
const isHomePage = (url) => citedPageKey(url).split(/[/?]/).filter(Boolean).length <= 1;

/** The page most of a read's answers cite (own_cited_pages, 00812), or null. */
export function dependentPage(read, t, minAnswers = t.onePageMinAnswers) {
  const page = read?.pages?.[0];
  if (!page || read.answers < minAnswers || read.pageCount < t.onePageMinPages) return null;
  return page.answers / read.answers >= t.onePageShare ? page : null;
}

/**
 * The page to strengthen beside the one the brand depends on: of its next
 * three, the one cited on the most of the same prompts, never a home page.
 * Null when one of them already carries as much, as the brand has two then.
 */
export function secondPage(read, t) {
  const others = (read.pages ?? []).slice(1);
  if (others.some((page) => page.answers / read.answers >= t.onePageShare)) return null;
  return (
    others
      .filter((page) => !isHomePage(page.url))
      .sort((a, b) => (b.shared ?? 0) - (a.shared ?? 0) || b.answers - a.answers)[0] ?? null
  );
}

// ─── The families ───────────────────────────────────────────────────────────

const FAMILIES = [
  {
    name: 'prompts',
    requires: ['tracking'],
    kinds: [
      'prompt_visibility_gap',
      'high_demand_gap',
      'uncovered_demand',
      'prompt_unmapped',
      'content_underperforming',
      'lost_mentions',
      'high_value_prompt_lost',
      'citation_at_risk',
    ],
    async run(ctx) {
      const [prompts, texts] = await Promise.all([ctx.prompts(), ctx.promptTexts()]);
      const groups = c.groupPrompts(prompts, t);
      return Object.entries(groups).map(([kind, rows]) => {
        const ordered = [...rows].sort(
          (a, b) => (b.volume ?? 0) - (a.volume ?? 0) || b.prev_mention_days - a.prev_mention_days,
        );
        return group(kind, 'prompts', ordered, promptTarget(texts), AI);
      });
    },
  },

  {
    name: 'topics',
    requires: ['tracking', 'topics'],
    kinds: ['topic_gap', 'topic_uncovered', 'topic_slipping', 'topic_drop'],
    async run(ctx) {
      const [rows, names] = await Promise.all([ctx.prompts(), ctx.topicNames()]);
      const found = [];
      for (const topic of c.topicCoverage(rows, t)) {
        const kind = c.classifyTopic(topic, t);
        if (!kind) continue;
        // A decline tells the prompts asked in both weeks; a level, every prompt.
        const declined = kind === 'topic_slipping' || kind === 'topic_drop';
        const prompts = declined ? topic.both : topic.tracked;
        const visible = declined ? topic.bothVisible : topic.visible;
        const coverage = Math.round((visible / Math.max(prompts, 1)) * 100);
        const previous = Math.round((topic.bothPrevVisible / Math.max(topic.both, 1)) * 100);
        found.push(
          single(
            kind,
            topic.topicId,
            'topics',
            { id: topic.topicId, label: names.get(topic.topicId) ?? '' },
            AI,
            { previous, current: coverage, change: coverage - previous },
            { topicName: names.get(topic.topicId) ?? '', prompts, ...(declined && SAME_PROMPTS) },
          ),
        );
      }
      return cap(found, (x) => x.payload.prompts);
    },
  },

  {
    // Apart from the topics': its read failing leaves theirs standing.
    name: 'unsteady',
    requires: ['tracking', 'topics'],
    kinds: ['topic_unsteady'],
    async run(ctx) {
      const [cells, stats, names, texts] = await Promise.all([
        rpc('unsteady_prompts', { p_brand_id: ctx.brandId }),
        ctx.prompts(),
        ctx.topicNames(),
        ctx.promptTexts(),
      ]);
      return cap(unsteadyTopics({ cells, stats, names, texts, t }), (x) => x.payload.prompts);
    },
  },

  {
    name: 'dimensions',
    requires: ['tracking'],
    kinds: ['platform_slipping', 'platform_drop', 'country_gap'],
    async run(ctx) {
      const [dims, same] = await Promise.all([ctx.dimensions(), ctx.samePrompts()]);
      const found = [];
      for (const row of same.platforms ?? []) {
        const kind = c.classifyRateFall(row, t, {
          slip: 'platform_slipping',
          drop: 'platform_drop',
        });
        if (!kind) continue;
        const prev = Math.round((row.prev_mentions / row.prev_answers) * 1000) / 10;
        const cur = Math.round((row.cur_mentions / row.cur_answers) * 1000) / 10;
        found.push(
          single(
            kind,
            row.key,
            'platforms',
            { id: row.key, label: row.key },
            AI,
            {
              previous: prev,
              current: cur,
              change: Math.round((cur - prev) * 10) / 10,
            },
            { platform: row.key, ...SAME_PROMPTS },
          ),
        );
      }
      const gap = c.classifyCountryGap(dims.regions ?? [], t);
      if (gap) {
        found.push(
          single(
            'country_gap',
            gap.worst.key,
            'regions',
            { id: gap.worst.key, label: gap.worst.key },
            AI,
            {
              previous: Math.round(gap.best.rate * 1000) / 10,
              current: Math.round(gap.worst.rate * 1000) / 10,
              change: -gap.points,
            },
            { region: gap.worst.key, bestRegion: gap.best.key },
          ),
        );
      }
      return found;
    },
  },

  {
    name: 'competitors',
    requires: ['tracking', 'competitors'],
    kinds: ['competitor_leads', 'competitor_momentum'],
    async run(ctx) {
      const [dims, same, live] = await Promise.all([
        ctx.dimensions(),
        ctx.samePrompts(),
        trackedCompetitors(ctx),
      ]);
      const brandMentions = (dims.platforms ?? []).reduce((s, p) => s + (p.cur_mentions ?? 0), 0);
      const weeks = new Map((same.competitors ?? []).map((x) => [x.key, x]));
      const found = [];
      for (const competitor of (dims.competitors ?? []).filter((x) => live(x.key))) {
        const { cur_mentions: cur = 0, prev_mentions: prev = 0 } = weeks.get(competitor.key) ?? {};
        const week = { cur: Math.round(cur ?? 0), prev: Math.round(prev ?? 0) };
        for (const kind of c.classifyCompetitor({ ...competitor, week }, brandMentions, t)) {
          const leads = kind === 'competitor_leads';
          const previous = leads ? brandMentions : week.prev;
          const current = leads ? competitor.cur_mentions : week.cur;
          found.push(
            single(
              kind,
              competitor.key,
              'competitors',
              { id: competitor.key, label: competitor.name ?? '' },
              AI,
              { previous, current, change: current - previous },
              {
                competitorName: competitor.name ?? '',
                competitorId: competitor.key,
                ...(!leads && SAME_PROMPTS),
              },
            ),
          );
        }
      }
      return cap(found, (x) => x.currentValue ?? 0);
    },
  },

  {
    name: 'competitorPrompts',
    requires: ['tracking', 'competitors'],
    kinds: ['competitor_high_value_lead', 'competitor_topic_lead', 'competitor_uncovered_topic'],
    async run(ctx) {
      const [prompts, allCompRows, texts, dims, live] = await Promise.all([
        ctx.prompts(),
        rpc('ae_competitor_prompt_stats', ctx.week),
        ctx.promptTexts(),
        ctx.dimensions(),
        trackedCompetitors(ctx),
      ]);
      const compRows = allCompRows.filter((row) => live(row.competitor_id));
      const names = new Map((dims.competitors ?? []).map((x) => [x.key, x.name]));
      const leader = new Map();
      for (const row of compRows) {
        if (
          row.cur_days < t.competitorPromptMinDays &&
          (row.cur_answers ?? 0) < t.promptMinAnswers
        ) {
          continue;
        }
        const current = leader.get(row.prompt_id);
        // Most days, then most answers — a new brand's rows are all one day.
        const ahead =
          !current ||
          row.cur_days > current.cur_days ||
          (row.cur_days === current.cur_days &&
            (row.cur_answers ?? 0) > (current.cur_answers ?? 0));
        if (ahead) leader.set(row.prompt_id, row);
      }
      const present = new Set(leader.keys());
      // The competitor that leads more than half of these prompts, by name, so
      // the signal can say who; '' when no one does (an even split names no one).
      const leadingCompetitor = (promptIds) => {
        const counts = new Map();
        for (const id of promptIds) {
          const competitorId = leader.get(id)?.competitor_id;
          if (competitorId) counts.set(competitorId, (counts.get(competitorId) ?? 0) + 1);
        }
        for (const [competitorId, count] of counts) {
          if (count * 2 > promptIds.length) return names.get(competitorId) ?? '';
        }
        return '';
      };
      const found = [];

      if (ctx.sources.has('volumes')) {
        const contested = prompts.filter(
          (p) =>
            (p.volume ?? 0) >= t.highDemandVolume &&
            c.isTracked(p, t) &&
            p.cur_mention_days === 0 &&
            present.has(p.prompt_id),
        );
        if (contested.length > 0) {
          const target = promptTarget(texts);
          found.push(
            group(
              'competitor_high_value_lead',
              'prompts',
              contested,
              (p) => ({
                ...target(p),
                competitor: names.get(leader.get(p.prompt_id)?.competitor_id) ?? '',
              }),
              AI,
              { competitorName: leadingCompetitor(contested.map((p) => p.prompt_id)) },
            ),
          );
        }
      }

      if (ctx.sources.has('topics')) {
        const topicNames = await ctx.topicNames();
        for (const topic of c.topicCoverage(prompts, t)) {
          const kind = c.classifyCompetitorTopic(topic, present, t);
          if (!kind) continue;
          // The prompts it lost: tracked, not naming the brand, a competitor present.
          const lost = topic.prompts.filter(
            (p) => c.isTracked(p, t) && p.cur_mention_days === 0 && present.has(p.prompt_id),
          );
          found.push(
            single(
              kind,
              topic.topicId,
              'topics',
              {
                id: topic.topicId,
                label: topicNames.get(topic.topicId) ?? '',
              },
              AI,
              { current: topic.tracked },
              {
                topicName: topicNames.get(topic.topicId) ?? '',
                competitorName: leadingCompetitor(lost.map((p) => p.prompt_id)),
              },
            ),
          );
        }
      }
      return cap(found, (x) => x.currentValue ?? 0);
    },
  },

  {
    name: 'sources',
    requires: ['tracking'],
    kinds: [
      'authority_citation_gap',
      'third_party_citation_gap',
      'third_party_presence_gap',
      'competitor_cited_source',
      'competitor_winning_source',
    ],
    async run(ctx) {
      const [domains, competitors, mergedDomains] = await Promise.all([
        rpc('ae_citation_sources', {
          p_brand_id: ctx.brandId,
          p_from: new Date(ctx.now.getTime() - t.windowDays * DAY_MS).toISOString(),
        }),
        selectAll(() =>
          supabaseAdmin
            .from('competitors')
            .select('domain')
            .eq('brand_id', ctx.brandId)
            .order('id'),
        ),
        mergedCompetitorDomains(ctx.brandId),
      ]);
      // A tracked competitor's own site (its blog too) is never a source to
      // earn a link or a citation from: same host rule as the brand's own.
      // Nor is a merged one's (00543): it is the kept competitor's site.
      const isCompetitor = ownDomainMatcher([
        ...competitors.map((row) => row.domain),
        ...mergedDomains,
      ]);
      // The brand's Content rules: never a blocked domain; "only these" keeps its allowed ones
      // and its own site.
      const rules = await readSourceRules(ctx.brandId);
      const own = rules.onlyAllowedDomains
        ? (
            await selectAll(() =>
              supabaseAdmin
                .from('brand_domains')
                .select('domain')
                .eq('brand_id', ctx.brandId)
                .order('id'),
            )
          ).map((row) => row.domain)
        : [];
      const permitted = sourceAllowed(rules, own);
      const classified = [];
      for (const d of domains) {
        if (isCompetitor(d.domain) || !permitted(d.domain)) continue;
        const kind = c.classifySource(d, t);
        if (kind) classified.push({ d, kind });
      }
      // Only a site the brand can earn a place on raises one: a store, a
      // retailer or a marketplace is a commercial deal, not content work
      // (00579). One it had raised before is withdrawn, not resolved: nothing
      // was solved. A site not read yet, or one the model doesn't know,
      // raises nothing new and keeps what it had open.
      const roles = classified.length
        ? await readSiteRoles({
            orgId: await ctx.organizationId(),
            sites: classified.map(({ d }) => d.domain),
          })
        : new Map();
      const found = [];
      const held = [];
      for (const { d, kind } of classified) {
        const role = roles.get(d.domain) ?? 'unknown';
        const candidate = single(
          kind,
          d.domain,
          'sources',
          { id: d.domain, label: d.domain },
          AI,
          {
            current: d.results,
            previous: d.with_brand,
            change: d.competitor_only,
          },
          { domain: d.domain, prompts: d.prompts, results: d.results, role },
        );
        if (EARNABLE_ROLES.has(role)) found.push(candidate);
        else if (role === 'commerce') held.push({ ...candidate, withdraw: true });
        else held.push({ ...candidate, overflow: true });
      }
      const capped = cap(found, (x) => x.currentValue ?? 0);
      await attachSourcePages(
        ctx,
        capped.filter((x) => !x.overflow),
      );
      return [...capped, ...held];
    },
  },

  {
    name: 'ownedPages',
    requires: ['tracking'],
    kinds: ['page_citation_slipping', 'owned_page_citation_lost'],
    async run(ctx) {
      const [urls, stopped] = await Promise.all([ctx.ownedCitations(), ctx.stoppedPages()]);
      // "Lost" is Citations › Decay's Stopped (#3648): a page cited 5 times on
      // 3 days in a week, then not once in the last 7 tracking days. The
      // week-on-week read keeps only "slipping", for pages not already lost.
      const lost = new Set(stopped.map((p) => citedPageKey(p.url)));
      const slipping = urls.filter(
        (u) =>
          !lost.has(citedPageKey(u.url)) && c.classifyOwnedPage(u, t) === 'page_citation_slipping',
      );
      const found = [];
      if (slipping.length > 0) {
        found.push(
          group(
            'page_citation_slipping',
            'pages',
            slipping,
            (u) => ({ id: u.url, label: u.url, before: u.prev_citations, now: u.cur_citations }),
            AI,
          ),
        );
      }
      if (stopped.length > 0) {
        found.push(
          group(
            'owned_page_citation_lost',
            'pages',
            stopped,
            (p) => ({
              id: p.url,
              label: p.url,
              before: p.peakCitations,
              now: 0,
              peakDay: p.peakDay,
              lastCited: p.lastCited,
              ...(p.prompts.length > 0 ? { prompts: p.prompts } : {}),
              ...(p.platforms.length > 0 ? { platforms: p.platforms } : {}),
              ...(p.citedInstead.length > 0 ? { citedInstead: p.citedInstead } : {}),
            }),
            AI,
          ),
        );
      }
      return found;
    },
  },

  {
    // Apart from the owned pages': its read failing leaves theirs standing.
    name: 'onePage',
    requires: ['tracking'],
    kinds: ['citations_on_one_page'],
    async run(ctx) {
      const at = (daysAgo) => new Date(ctx.now.getTime() - daysAgo * DAY_MS).toISOString();
      const pagesRead = (from, until) =>
        rpc('own_cited_pages', { p_brand_id: ctx.brandId, p_from: from, p_until: until });
      const half = t.onePageDays / 2;
      const read = await pagesRead(at(t.onePageDays), at(0));
      const page = dependentPage(read, t);
      // No prompts: a database before 00812, or ones deleted since.
      const prompts = (read?.topPrompts ?? []).filter((p) => p.text);
      if (!page || prompts.length === 0) return [];
      const second = secondPage(read, t);
      if (!second) return [];

      // It has to hold: the same page leads each half of the window too, so a
      // few days of answers never raise it.
      const key = citedPageKey(page.url);
      for (const [from, until] of [
        [at(t.onePageDays), at(half)],
        [at(half), at(0)],
      ]) {
        const lead = dependentPage(await pagesRead(from, until), t, t.onePageMinAnswers / 2);
        if (!lead || citedPageKey(lead.url) !== key) return [];
      }
      // A page losing its citations has a signal and an action of its own.
      const [owned, stopped] = await Promise.all([ctx.ownedCitations(), ctx.stoppedPages()]);
      const losing =
        stopped.some((p) => citedPageKey(p.url) === key) ||
        owned.some((u) => citedPageKey(u.url) === key && c.classifyOwnedPage(u, t));
      if (losing) return [];

      return [
        {
          ...group(
            'citations_on_one_page',
            'prompts',
            prompts,
            (p) => ({ id: p.id, label: p.text }),
            AI,
            {
              url: page.url,
              secondUrl: second.url,
              prompts: page.prompts,
              answers: read.answers,
            },
          ),
          // The page's share, not how many prompts.
          currentValue: Math.round((page.answers / read.answers) * 100),
        },
      ];
    },
  },

  {
    name: 'fanouts',
    requires: ['tracking'],
    kinds: ['fanout_gap', 'competitor_fanout_gap'],
    async run(ctx) {
      const queries = await rpc('ae_fanout_gaps', {
        p_brand_id: ctx.brandId,
        p_from: new Date(ctx.now.getTime() - t.windowDays * DAY_MS).toISOString(),
      });
      const groups = {};
      for (const q of queries) {
        const kind = c.classifyFanout(q, t);
        if (kind) (groups[kind] ??= []).push(q);
      }
      return Object.entries(groups)
        .filter(([, rows]) => rows.length >= t.fanoutGroupMin)
        .map(([kind, rows]) =>
          group(
            kind,
            'queries',
            rows,
            // How many answers ran it, and how many of those name a
            // competitor and not the brand, for the steps (AC queue 5).
            (q) => ({
              id: q.query,
              label: q.query,
              prompts: q.prompts,
              answers: q.results,
              competitorOnly: q.competitor_only,
            }),
            AI,
          ),
        );
    },
  },

  {
    name: 'searchConsole',
    requires: ['tracking', 'search_console'],
    kinds: ['gsc_demand_gap', 'search_ai_misalignment', 'gsc_low_ctr', 'gsc_risk', 'gsc_decline'],
    async run(ctx) {
      const [queries, prompts, texts] = await Promise.all([
        ctx.gsc(),
        ctx.prompts(),
        ctx.promptTexts(),
      ]);
      const byId = new Map(prompts.map((p) => [p.prompt_id, p]));
      const promptTokens = new Map([...texts].map(([id, text]) => [id, c.tokens(text)]));
      const groups = {};
      for (const q of queries) {
        const match = c.matchPrompt(c.tokens(q.query), promptTokens, t);
        const prompt = match ? byId.get(match.id) : null;
        for (const kind of c.classifyGscQuery(q, prompt, t)) {
          (groups[kind] ??= []).push({ q, promptId: match?.id });
        }
      }
      return Object.entries(groups).map(([kind, rows]) =>
        group(
          kind,
          'queries',
          rows,
          ({ q, promptId }) => ({
            id: q.query,
            label: q.query,
            impressions: q.cur_impressions,
            clicks: q.cur_clicks,
            prompt: String(texts.get(promptId) ?? '').slice(0, 160),
            // For the steps (AC queue 5): the matched prompt, to read back as
            // the brand's own and its Target URL; the average position; and
            // last week's clicks, which a decline is measured against.
            promptId: promptId ?? null,
            position: Number.isFinite(Number(q.cur_position))
              ? Math.round(Number(q.cur_position) * 10) / 10
              : null,
            prevClicks: q.prev_clicks ?? null,
          }),
          GSC,
        ),
      );
    },
  },

  {
    name: 'aiTraffic',
    requires: ['ai_traffic'],
    kinds: [
      'ai_traffic_slipping',
      'ai_traffic_drop',
      'ai_landing_page_winner',
      'ai_landing_underperforming',
      'converting_page_slipping',
    ],
    async run(ctx) {
      const pages = c.mergeTrafficPages(await ctx.traffic());
      const site = c.siteTrafficRates(pages);
      const source = pages.some((p) => p.source === 'analytics') ? GA : AI;
      // The site's rates the pages were compared with, from Analytics only.
      const siteRates =
        source === GA
          ? { siteEngagedRate: rounded(site.engagedRate), siteKeyRate: rounded(site.keyRate) }
          : {};
      const groups = {};
      for (const page of pages) {
        for (const kind of c.classifyTrafficPage(page, site, t)) (groups[kind] ??= []).push(page);
      }
      const found = Object.entries(groups).map(([kind, rows]) =>
        group(kind, 'pages', rows, trafficTarget, source, siteRates),
      );
      if (
        site.prev >= t.aiTrafficMinSessions * 3 &&
        c.relativeFall(site.prev, site.cur) >= t.aiTrafficDropRatio
      ) {
        const falling = pages.filter((p) => (p.prev_sessions ?? 0) > (p.cur_sessions ?? 0));
        found.push({
          // Its value is the site's sessions, so the falling pages are counted
          // apart: only the first 50 are kept as targets.
          ...group('ai_traffic_drop', 'pages', falling, trafficTarget, source, {
            ...siteRates,
            pageCount: falling.length,
          }),
          previousValue: site.prev,
          currentValue: site.cur,
          changeValue: site.cur - site.prev,
        });
      }
      return found;
    },
  },

  // Links from the pages AI sends readers to that rarely convert, to the
  // pages that convert (AC plan P-10, spec §8): one signal with the pairs,
  // chosen by bridge-links.js. Conversions are Analytics', so it needs both.
  {
    name: 'bridgeLinks',
    requires: ['ai_traffic', 'analytics'],
    kinds: ['bridge_link_gap'],
    async run(ctx) {
      const [list, sitePages] = await Promise.all([
        rpc('ai_traffic_pages', {
          p_brand_id: ctx.brandId,
          p_from: utcMidnight(ctx.now, t.bridgeWindowDays),
          p_to: ctx.now.toISOString(),
          p_tab: 'all',
          p_limit: BRIDGE_PAGES_LIMIT,
          p_offset: 0,
        }),
        selectAll(() =>
          supabaseAdmin
            .from('site_pages')
            .select('url, title, h1, lastmod')
            .eq('brand_id', ctx.brandId)
            .order('id'),
        ),
      ]);
      const { pairs, siteKeyRate } = chooseBridgeLinks(
        { pages: list?.rows ?? [], sitePages, now: ctx.now },
        t,
      );
      if (pairs.length === 0) return [];
      return [
        group(
          'bridge_link_gap',
          'pages',
          pairs,
          ({ from, ...pair }) => ({ id: from, label: from, ...pair }),
          GA,
          {
            siteKeyRate: rounded(siteKeyRate),
          },
        ),
      ];
    },
  },

  // An online store's product pages worth optimizing (AC plan P-6, spec
  // §6.1): one signal with up to ten products, best first, chosen by
  // product-page-groups.js. Only on a store: its site type says so.
  {
    name: 'productPages',
    requires: ['tracking'],
    kinds: ['product_pages_to_optimize'],
    async run(ctx) {
      const { data: brand, error } = await supabaseAdmin
        .from('brands')
        .select('site_type, industry, shopping_mode_enabled')
        .eq('id', ctx.brandId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      const siteType = siteTypeOf({
        siteType: brand?.site_type,
        industry: brand?.industry,
        shoppingModeEnabled: brand?.shopping_mode_enabled,
      });
      if (siteType !== 'ecommerce') return [];
      const since = new Date(ctx.now.getTime() - PRODUCT_PAGES_DAYS * DAY_MS).toISOString();
      const candidates = await rpc('product_page_candidates', {
        p_brand_id: ctx.brandId,
        p_from: since,
      });
      if (!candidates?.length) return [];
      const [prompts, texts, drafts] = await Promise.all([
        ctx.prompts(),
        ctx.promptTexts(),
        selectAll(() =>
          supabaseAdmin
            .from('content_drafts')
            .select('source_url')
            .eq('brand_id', ctx.brandId)
            .eq('method', 'optimize')
            .in('status', ['ready', 'published'])
            .gte('updated_at', since)
            .not('source_url', 'is', null)
            .order('id'),
        ),
      ]);
      const products = chooseProductPages({
        candidates,
        volumes: new Map((prompts ?? []).map((p) => [p.prompt_id, p.volume ?? null])),
        optimized: new Set(drafts.map((d) => pageKey(d.source_url)?.key).filter(Boolean)),
      });
      if (products.length === 0) return [];
      return [
        group(
          'product_pages_to_optimize',
          'pages',
          products,
          // The score only orders them. The prompts it is asked in most, by
          // text, for the action's steps to name (AC queue 2).
          ({ url, title, score: _score, promptIds, ...figures }) => ({
            id: url,
            label: title,
            ...figures,
            askedIn: promptIds
              .map((id) => String(texts.get(id) ?? '').slice(0, 160))
              .filter(Boolean)
              .slice(0, PRODUCT_ASKED_IN),
          }),
          AI,
        ),
      ];
    },
  },

  // Products AI answers show at another price than the catalog's (#4232), on
  // cards to the brand's own site: the rule Product Visibility lists them by
  // (shopping_price_differences, 00798), seen on several days. A brand with
  // no catalog has none.
  {
    name: 'answerPrices',
    requires: ['tracking'],
    kinds: ['answer_price_mismatch'],
    async run(ctx) {
      const read = await rpc('shopping_price_differences', {
        p_brand_id: ctx.brandId,
        p_days: t.answerPriceWindowDays,
      });
      const rows = (read?.products ?? []).filter(
        (row) => row.url && Number(row.days) >= t.answerPriceMinDays,
      );
      if (rows.length === 0) return [];
      return [
        group(
          'answer_price_mismatch',
          'pages',
          rows,
          (row) => ({
            id: row.url,
            label: String(row.title ?? '').slice(0, 300),
            productId: row.product_id,
            answerPrice: Number(row.answer_price),
            catalogPrice: Number(row.catalog_price),
            currency: row.currency,
            platform: row.platform,
            days: Number(row.days),
          }),
          AI,
        ),
      ];
    },
  },

  // AI Traffic Analytics' alerts (AT-013, spec §3.8). A new platform sending
  // visits is good news with no work behind it, so it is a recorder kind of
  // its own (signals/traffic-platforms.js), not a library one.
  {
    name: 'aiTrafficAlerts',
    requires: ['ai_traffic'],
    kinds: ['ai_visits_weekly_drop'],
    async run(ctx) {
      const found = [];
      const { cur, prev } = await ctx.weeklyVisits();
      const before = Number(prev.visits) || 0;
      const after = Number(cur.visits) || 0;
      if (
        before >= t.aiVisitsWeeklyMinVisits &&
        c.relativeFall(before, after) >= t.aiVisitsWeeklyDropRatio
      ) {
        const falling = c.fallingPages(prev.pages, cur.pages);
        const analytics =
          c.analyticsDayCount(prev.analytics_days) + c.analyticsDayCount(cur.analytics_days);
        found.push({
          // Its value is the site's visits; the pages that fell are its targets.
          ...group(
            'ai_visits_weekly_drop',
            'pages',
            falling,
            (p) => ({ id: p.page, label: p.page, before: p.before, now: p.now }),
            analytics > 0 ? GA : AI,
            { pageCount: falling.length },
          ),
          previousValue: before,
          currentValue: after,
          changeValue: after - before,
        });
      }

      return found;
    },
  },

  // Cited pages on the brand's site that are gone (F07). Two sources, one
  // signal (its dedup key is its kind): the pages AI visitors landed on that
  // answered 404 or 410, from the tracking snippet (AT-012, §3.8b), and the
  // cited pages whose last site read answered 404 or 410 (#3523), so a brand
  // without the snippet hears too. A page both found is told as the snippet
  // saw it.
  {
    name: 'brokenCitationTargets',
    requires: ['tracking'],
    kinds: ['broken_citation_target'],
    async run(ctx) {
      // A page AI answers cite counts from its first visit; any other needs
      // brokenLinkMinVisits, so a single 404 visit from the public beacon,
      // stray or made up, raises no high-impact signal.
      const broken = ctx.sources?.has('ai_traffic') ? await ctx.brokenLinks() : null;
      const listed = Array.isArray(broken?.rows) ? broken.rows : [];
      const seen = listed.filter(
        (r) => (Number(r.citations) || 0) > 0 || (Number(r.visits) || 0) >= t.brokenLinkMinVisits,
      );
      const seenKeys = new Set(seen.map((r) => pagePath(r.page).toLowerCase()));

      const { pages, live } = await ctx.citedPageReads();
      const read = brokenFromSiteReads(pages, live).filter(
        (r) => !seenKeys.has(r.page.toLowerCase()),
      );

      const rows = [
        ...seen.map((r) => ({
          id: r.page,
          label: r.page,
          visits: Number(r.visits) || 0,
          status: r.status,
          citations: Number(r.citations) || 0,
          redirectTo: r.target ?? null,
        })),
        ...read.map((r) => ({
          id: r.page,
          label: r.page,
          visits: 0,
          status: String(r.status),
          citations: r.citations,
          redirectTo: r.target,
          // Not seen by AI visitors: the last read of the page found it gone.
          foundBy: 'site_read',
        })),
      ];
      if (rows.length === 0) return [];
      return [
        {
          ...group('broken_citation_target', 'pages', rows, (r) => r, AI),
          // The snippet's count covers every page past its row limit; once
          // the filter drops some, the pages kept are the count.
          currentValue:
            (seen.length === listed.length && broken
              ? Number(broken.count) || seen.length
              : seen.length) + read.length,
        },
      ];
    },
  },

  {
    name: 'aiBots',
    // Any brand can connect its Cloudflare or Vercel; the report says
    // whether it did.
    requires: ['tracking'],
    kinds: ['cited_page_uncrawled'],
    async run(ctx) {
      const report = await ctx.botReport();
      // Only while the bot data is whole (00185's alert_state 'on'). With a
      // sender stopped, revoked or past its cap ('stale'), the pages search
      // bots read drain and every cited page would read as uncrawled; the
      // kind is unread tonight, not recovered, so open signals and their
      // tasks stay open until data returns. Under 30 days ('waiting') there
      // is nothing to say yet.
      if (report?.alert_state === 'stale') throw new DataNotWhole('bot data is stale');
      if (report?.alert_state !== 'on') return [];
      const uncrawled = Array.isArray(report?.uncrawled) ? report.uncrawled : [];
      if (uncrawled.length === 0) return [];
      return [
        {
          ...group(
            'cited_page_uncrawled',
            'pages',
            uncrawled,
            (u) => ({ id: u.page, label: u.page, citations: Number(u.citations) || 0 }),
            AI,
          ),
          // The report names the ten most cited; the count is all of them.
          currentValue: Number(report.uncrawled_count) || uncrawled.length,
        },
      ];
    },
  },

  {
    name: 'crossChannel',
    requires: ['ai_traffic'],
    kinds: ['cross_channel_risk', 'visibility_traffic_loss'],
    async run(ctx) {
      const pages = c.mergeTrafficPages(await ctx.traffic());
      const site = c.siteTrafficRates(pages);
      const trafficFall = c.relativeFall(site.prev, site.cur);
      const found = [];
      if (site.prev < t.aiTrafficMinSessions * 3) return found;

      const dims = await ctx.dimensions();
      const prevMentions = (dims.platforms ?? []).reduce((s, p) => s + (p.prev_mentions ?? 0), 0);
      const curMentions = (dims.platforms ?? []).reduce((s, p) => s + (p.cur_mentions ?? 0), 0);
      // Correlation, not cause: both fell in the same window. The definition's
      // copy says so, per the specification.
      if (trafficFall >= 0.2 && c.relativeFall(prevMentions, curMentions) >= 0.2) {
        found.push(
          single(
            'visibility_traffic_loss',
            'site',
            'pages',
            { id: 'site', label: '' },
            GA,
            {
              previous: site.prev,
              current: site.cur,
              change: site.cur - site.prev,
            },
            { mentionsBefore: prevMentions, mentionsNow: curMentions },
          ),
        );
      }

      if (ctx.sources.has('analytics') && ctx.sources.has('search_console')) {
        const queries = await ctx.gsc();
        const prevClicks = queries.reduce((s, q) => s + (q.prev_clicks ?? 0), 0);
        const curClicks = queries.reduce((s, q) => s + (q.cur_clicks ?? 0), 0);
        if (
          trafficFall >= t.aiTrafficSlipRatio &&
          c.relativeFall(prevClicks, curClicks) >= t.aiTrafficSlipRatio
        ) {
          found.push(
            single(
              'cross_channel_risk',
              'site',
              'pages',
              { id: 'site', label: '' },
              [...GA, ...GSC],
              {
                previous: site.prev,
                current: site.cur,
                change: site.cur - site.prev,
              },
              { clicksBefore: prevClicks, clicksNow: curClicks },
            ),
          );
        }
      }
      return found;
    },
  },

  {
    name: 'audits',
    requires: ['site_audits'],
    kinds: [
      'crawler_blocked',
      'structured_data_issue',
      'outdated_content',
      'weak_entity',
      'weak_internal_links',
      'content_gap',
      'canonical_issue',
    ],
    async run(ctx) {
      const since = new Date(ctx.now.getTime() - 90 * DAY_MS).toISOString();
      const audits = await selectAll(() =>
        supabaseAdmin
          .from('site_audits')
          .select('id, url, final_url, completed_at')
          .eq('brand_id', ctx.brandId)
          .eq('status', 'completed')
          .gte('completed_at', since)
          .order('completed_at', { ascending: false }),
      );
      // The latest audit per page: an issue fixed and re-audited is fixed.
      const latest = new Map();
      for (const a of audits) {
        const page = a.final_url || a.url;
        if (!latest.has(page)) latest.set(page, a);
      }
      if (latest.size === 0) return [];

      const ids = [...latest.values()].map((a) => a.id);
      const failures = await selectAll(() =>
        supabaseAdmin
          .from('audit_signal_results')
          .select('audit_id, signal_key, evidence')
          .in('audit_id', ids)
          .eq('status', 'fail'),
      );
      const pageOf = new Map([...latest].map(([page, a]) => [a.id, page]));
      const groups = {};
      for (const f of failures) {
        const kind = c.AUDIT_SIGNAL_KINDS[f.signal_key];
        if (!kind) continue;
        const page = pageOf.get(f.audit_id);
        const set = (groups[kind] ??= new Map());
        const entry = set.get(page) ?? { page, checks: [], issues: [] };
        entry.checks.push(f.signal_key);
        // What the check found, named as the audit names it (AC-001): the
        // drawer shows it as the issue's evidence.
        entry.issues.push({
          check: f.signal_key,
          label: describeSignal(f.signal_key)?.label ?? f.signal_key,
          evidence: f.evidence ?? {},
        });
        set.set(page, entry);
      }
      const found = Object.entries(groups).map(([kind, pages]) =>
        group(
          kind,
          'pages',
          [...pages.values()],
          (e) => ({ id: e.page, label: e.page, checks: e.checks, issues: e.issues }),
          AUDIT,
        ),
      );

      // The canonical tag (AC plan P-11): missing, or pointing to another
      // site, a redirect, a noindex or a missing page, as the audit read it.
      // Passing the score, it's still read: a wrong tag scores as present.
      const canonicals = await selectAll(() =>
        supabaseAdmin
          .from('audit_signal_results')
          .select('audit_id, evidence')
          .in('audit_id', ids)
          .eq('signal_key', 'canonical'),
      );
      const wrong = canonicals
        .map((r) => ({ page: pageOf.get(r.audit_id), evidence: r.evidence ?? {} }))
        .map((e) => ({ ...e, issue: canonicalIssue(e.evidence) }))
        .filter((e) => e.page && e.issue);
      if (wrong.length) {
        found.push(
          group(
            'canonical_issue',
            'pages',
            wrong,
            (e) => ({
              id: e.page,
              label: e.page,
              issue: e.issue,
              canonical: e.evidence.canonical ?? null,
              ...(e.evidence.target?.to ? { to: e.evidence.target.to } : {}),
            }),
            AUDIT,
          ),
        );
      }
      return found;
    },
  },

  // Sold-out products AI answers recommend (#4233): the rule Product
  // Visibility lists them by (shopping_sold_out_products, 00799), on cards
  // on several days, with stock read lately. A brand with no catalog has none.
  {
    name: 'soldOutProducts',
    requires: ['tracking'],
    kinds: ['sold_out_recommended'],
    async run(ctx) {
      const now = ctx.now.getTime();
      const read = await rpc('shopping_sold_out_products', {
        p_brand_id: ctx.brandId,
        p_days: t.soldOutWindowDays,
      });
      const stockSince = now - t.soldOutStockMaxAgeDays * DAY_MS;
      const rows = (read?.products ?? []).filter(
        (row) =>
          row.url &&
          Number(row.days) >= t.soldOutMinDays &&
          Date.parse(row.stock_as_of) >= stockSince,
      );
      if (rows.length === 0) return [];
      return [
        group(
          'sold_out_recommended',
          'pages',
          rows,
          (row) => ({
            id: row.url,
            label: String(row.title ?? '').slice(0, 300),
            productId: row.product_id,
            answers: Number(row.answers),
            days: Number(row.days),
            alternatives: (row.alternatives ?? []).slice(0, 3).map((a) => ({
              title: String(a.title ?? '').slice(0, 300),
              url: a.url,
            })),
          }),
          AI,
        ),
      ];
    },
  },
  // Ads Phase 1 P4: Google spend rising on prompts AI already picks the brand
  // for (lib/ads/paid-watch.js). `google_ads` is a source only while Ads is on.
  {
    name: 'ads',
    requires: ['tracking', 'google_ads'],
    kinds: ['paid_overlap'],
    async run(ctx) {
      const rows = await readPaidWatch(ctx.brandId, { now: ctx.now });
      if (rows.length === 0) return [];
      return [
        group(
          'paid_overlap',
          'prompts',
          rows,
          (r) => ({
            id: r.promptId,
            label: r.text,
            spend: r.spend,
            previousSpend: r.previousSpend,
            clicks: r.clicks,
            terms: r.terms,
          }),
          GOOGLE_ADS,
        ),
      ];
    },
  },
];

/** Every kind a library family can emit — what the registry checks against. */
export const LIBRARY_EMITTED_KINDS = Object.freeze(FAMILIES.flatMap((f) => f.kinds));

/**
 * Thrown by a family whose data is there but not whole tonight — a bot
 * sender stopped, say. Its kinds are reported unread, as a failed read's are,
 * so open signals stay open until the data is whole again; it isn't an error.
 */
export class DataNotWhole extends Error {}

/**
 * Run every family the brand has the data for.
 *
 * `overflow` holds findings still detected but past their kind's cap. They
 * are not written as new signals; they keep open ones open. `withdrawn`
 * holds findings that should never have been raised (a store's site, for
 * the source signals): their open signals are withdrawn.
 *
 * @returns {Promise<{ candidates: object[], overflow: object[], withdrawn: object[], unreadKinds: Set<string> }>}
 */
export async function libraryCandidates(brandId, { now = new Date(), sources } = {}) {
  const available = sources ?? (await resolveBrandSources(brandId));
  const ctx = context(brandId, now, available);
  const candidates = [];
  const overflow = [];
  const withdrawn = [];
  const unreadKinds = new Set();

  for (const family of FAMILIES) {
    if (!family.requires.every((s) => available.has(s))) continue;
    try {
      for (const found of await family.run(ctx)) {
        if (found.withdraw) {
          const { withdraw: _, ...candidate } = found;
          withdrawn.push(candidate);
        } else if (found.overflow) {
          const { overflow: _, ...candidate } = found;
          overflow.push(candidate);
        } else {
          candidates.push(found);
        }
      }
    } catch (err) {
      // One family's read failing costs that family's night, not the pass.
      for (const kind of family.kinds) unreadKinds.add(kind);
      if (err instanceof DataNotWhole) {
        logger.info(
          { brandId, family: family.name, reason: err.message },
          '[signals] library family data not whole',
        );
      } else {
        logger.error({ err, brandId, family: family.name }, '[signals] library family failed');
      }
    }
  }
  return { candidates, overflow, withdrawn, unreadKinds };
}

export { FAMILIES as LIBRARY_FAMILIES };
