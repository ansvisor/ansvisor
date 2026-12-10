/**
 * The demo brand's core (demo-core): the brand itself, its domain, engines,
 * competitors, topics and tracked prompts with their volumes, and a month of
 * tracked answers with their citations, product cards and searches.
 *
 * The answers go through tracking's own code wherever it is pure: a raw
 * answer in each engine's own shape is parsed by parseScraperResponse,
 * scored by parseResponse and stored as resultRow and shoppingCardRows build
 * it, so Brand Visibility, Prompts, Mentions, Citations and Query Fan-out
 * read them like any brand's. The rollups those pages read are then rebuilt
 * by the same functions the nightly run calls; nothing here writes one.
 *
 * Lean on purpose, as every no-card signup gets a demo: 12 prompts, 4
 * engines and 30 days of answers (1,440 short ones), as tracking runs daily.
 * The month's runs, every 3 days, anchor the Action Center's story and when
 * Chat and the agents were asked; the other days (FILL_DAYS) are tracked as
 * any day is, so the daily views (Visibility › Lost's day and 7 days) have
 * every day.
 */

import supabaseAdmin from '../../config/supabase.js';
import { parseScraperResponse } from '../cloro-scraper.js';
import { resultRow, shoppingCardRows } from '../cloro-result-handler.js';
import { normalizeCitations } from '../citation-rows.js';
import { dayChunks, HISTORY_CHUNK_DAYS, refreshCitationsDaily } from '../citations-rollups.js';
import { AI_VOLUME_MULTIPLIER } from '../intent-extraction.js';
import { refreshInsightsDaily, utcDay } from '../insights-rollups.js';
import { refreshMentionsDaily, refreshPerceptionSnapshots } from '../mentions-rollups.js';
import { refreshLostSnapshot } from '../lost-snapshot.js';
import { parseResponse } from '../response-parser.js';
import { summarizeVolumes } from '../volume-analysis.js';
import {
  BRAND,
  BRAND_TRAITS,
  CLOSINGS,
  COMPETITORS,
  PLATFORMS,
  PRODUCTS,
  PROMPTS,
  SOURCES,
  TOPICS,
} from './brewline.js';
import { demoId, seededRandom } from './random.js';
import { allSettledOrThrow, demoWriter } from './write.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tracked runs, every RUN_EVERY_DAYS days back from the latest. */
export const RUNS = 10;
export const RUN_EVERY_DAYS = 3;
/** The days tracked, the latest run's day included. */
export const TRACKED_DAYS = 30;
/** The days from the first run to the latest. */
const SPAN_DAYS = (RUNS - 1) * RUN_EVERY_DAYS;
/**
 * The tracked days that aren't a run's (days before the latest run's day),
 * the earliest first. Their answers come after the runs' in `results`, so
 * runResults (stats.js) still slices a run's own.
 */
export const FILL_DAYS = Array.from(
  { length: TRACKED_DAYS },
  (_, i) => TRACKED_DAYS - 1 - i,
).filter((daysAgo) => daysAgo > SPAN_DAYS || daysAgo % RUN_EVERY_DAYS !== 0);
/** The answers of one day's tracking: every prompt on every engine. */
export const ANSWERS_PER_RUN = PROMPTS.length * PLATFORMS.length;
/** When the nightly run starts (UTC hour), as the self-hosted cron's default. */
const RUN_HOUR_UTC = 6;
/** Seconds between two answers of a run: 48 answers take 20 minutes. */
const ANSWER_GAP_MS = 25_000;
/** The last runs whose shopping answers carry product cards. */
const SHOPPING_RUNS = 4;
/** The engines that show product cards, as they do live. */
const CARD_PLATFORMS = new Set(['google-aimode']);
/**
 * ChatGPT shares the searches behind a prompt's answer one day a week, as
 * tracking samples them (chatgpt-fanout.js): here on one run in this many,
 * a different run for each prompt, so every run has a few.
 */
const FANOUT_EVERY_RUNS = 7;
const REGION = 'US';
const LOCATION_CODE = 2840;
const SEED = 'brewline';

/**
 * Visibility › Lost's story. With answers every day, random ones seldom
 * leave Brewline out of a prompt's answers for a whole week, so a few
 * prompts on one engine are written to. Weeks count back from the latest
 * day: 0 is the last 7 days, 1 the 7 before, 2 the 7 before those.
 * - gone: first in weeks 1 and 2, without `lead`; in week 0 never named, and
 *   `lead` first. Lost lists it as gone, `lead` in its place.
 * - dropped: the same, but named third in week 0, behind `lead`.
 * - back: first in week 2, never named in week 1, first again in week 0: won back.
 */
export const LOST_SCRIPT = [
  { prompt: 'espresso', platform: 'chatgpt-web', kind: 'gone', lead: 'northbound' },
  { prompt: 'single-origin', platform: 'google-aimode', kind: 'gone', lead: 'northbound' },
  { prompt: 'buy-online', platform: 'gemini-web', kind: 'gone', lead: 'kettle' },
  { prompt: 'decaf', platform: 'chatgpt-web', kind: 'dropped', lead: 'northbound' },
  { prompt: 'gift', platform: 'google-aio', kind: 'back' },
  { prompt: 'worth-it', platform: 'google-aimode', kind: 'back' },
];

/**
 * The Action Center's weak prompts (its prompt_visibility_gap action) stay
 * weak: named on ChatGPT alone in the 7 days before the action was raised
 * and in the 7 after it was closed (days before the latest run), so it
 * measures no meaningful change, as the demo shows one action that didn't
 * move its numbers (action-center.js ACTION_PLAN, weak-prompts).
 */
export const FLAT_SCRIPT = {
  prompts: ['best-subscriptions', 'low-acid'],
  platform: 'chatgpt-web',
  days: [
    [19, 25],
    [8, 14],
  ],
};

/**
 * How LOST_SCRIPT and FLAT_SCRIPT write a prompt's answer on one engine,
 * `daysAgo` days before the latest run: where Brewline is named (`first`,
 * `third` or `absent`), the competitor named first, and the one left out.
 * Null when the answer is left to chance.
 */
export function scriptedAnswer(promptKey, platformId, daysAgo) {
  if (
    FLAT_SCRIPT.prompts.includes(promptKey) &&
    FLAT_SCRIPT.days.some(([from, to]) => daysAgo >= from && daysAgo <= to)
  ) {
    return { brand: platformId === FLAT_SCRIPT.platform ? 'first' : 'absent' };
  }
  const line = LOST_SCRIPT.find((l) => l.prompt === promptKey && l.platform === platformId);
  const week = Math.floor(daysAgo / 7);
  if (!line || week > 2) return null;
  if (line.kind === 'back') return { brand: week === 1 ? 'absent' : 'first' };
  if (week > 0) return { brand: 'first', without: line.lead };
  return { brand: line.kind === 'gone' ? 'absent' : 'third', lead: line.lead };
}

/** How much more (or less) often a prompt's answers name Brewline. */
const PROMPT_BIAS = {
  freshness: 0.12,
  'buy-online': 0.08,
  gift: -0.05,
  'fair-trade': -0.12,
  'low-acid': -0.18,
};

/** The Brewline page an answer to the prompt cites, and the product it shows. */
const BRAND_PAGE = {
  espresso: '/coffee/espresso-roast',
  decaf: '/coffee/decaf',
  gift: '/gifts',
  freshness: '/blog/how-fresh-should-coffee-beans-be',
  'worth-it': '/blog/how-fresh-should-coffee-beans-be',
};
const BRAND_PRODUCT = {
  espresso: '/coffee/espresso-roast',
  'buy-online': '/coffee/espresso-roast',
  decaf: '/coffee/decaf',
};

const url = (domain, path) => `https://${domain}${path}`;

/**
 * When the latest run started: today's RUN_HOUR_UTC, or yesterday's when
 * today's would not have finished an hour ago.
 */
export function latestRunStart(now) {
  const day = new Date(now);
  day.setUTCHours(RUN_HOUR_UTC, 0, 0, 0);
  if (day.getTime() + 60 * 60 * 1000 > now.getTime()) day.setUTCDate(day.getUTCDate() - 1);
  return day;
}

/** When the demo's first answer was given: the first tracked day's first answer. */
export function firstAnswerAt(now) {
  return new Date(latestRunStart(now).getTime() - (TRACKED_DAYS - 1) * DAY_MS + ANSWER_GAP_MS);
}

function priceText(amount) {
  return `$${amount.toFixed(2)}`;
}

/** A product card in Google AI Mode's own shape (as Cloro returns it). */
function rawCards(products) {
  const owner = (product) =>
    product.owner === 'brand'
      ? { name: BRAND.name, domain: BRAND.domain }
      : COMPETITORS.find((c) => c.key === product.owner);
  return products.map((p) => ({
    title: p.title,
    brand: owner(p).name,
    price: priceText(p.price),
    url: url(owner(p).domain, p.path),
    rating: p.rating,
    reviewCount: p.reviews,
  }));
}

/** The answer's text: a lead, the brands it names in order, a closing line. */
function answerText(prompt, named, rng) {
  const lines = named.map(({ name, trait }, i) =>
    prompt.intent === 'best-top' || prompt.intent === 'recommendation'
      ? `${i + 1}. **${name}** ${trait}.`
      : `**${name}** ${trait}.`,
  );
  return [prompt.lead, lines.join('\n'), rng.pick(CLOSINGS)].join('\n\n');
}

/** The pages one answer cites: Brewline's, the named competitors', then publishers'. */
function answerSources(prompt, platform, { brandNamed, competitorsNamed, progress }, rng) {
  const count = rng.int(platform.citations[0], platform.citations[1]);
  const picked = [];
  if (brandNamed && rng.chance(0.5 + 0.2 * progress)) {
    const path = BRAND_PAGE[prompt.key] ?? '/subscriptions';
    const page = SOURCES.brand.find((p) => p.path === path);
    picked.push({ url: url(BRAND.domain, page.path), label: page.label });
  }
  for (const competitor of competitorsNamed) {
    if (picked.length >= count || !rng.chance(0.35)) continue;
    const page = rng.pick(SOURCES.competitor[competitor.key]);
    picked.push({ url: url(competitor.domain, page.path), label: page.label });
  }
  const publisherPages = rng.shuffle(
    SOURCES.publishers.flatMap((p) =>
      p.pages.map((page) => ({ url: url(p.domain, page.path), label: page.label })),
    ),
  );
  for (const page of publisherPages) {
    if (picked.length >= count) break;
    picked.push(page);
  }
  return picked;
}

/** The product cards a shopping answer shows: Brewline's when it is named, then rivals'. */
function answerProducts(prompt, { brandNamed, competitorsNamed }, rng) {
  const products = [];
  if (brandNamed ? rng.chance(0.85) : rng.chance(0.25)) {
    const path = BRAND_PRODUCT[prompt.key] ?? '/subscriptions/house-blend';
    products.push(PRODUCTS.find((p) => p.owner === 'brand' && p.path === path));
  }
  for (const competitor of rng.shuffle(competitorsNamed)) {
    if (products.length >= 3) break;
    products.push(PRODUCTS.find((p) => p.owner === competitor.key));
  }
  return products.filter(Boolean);
}

/**
 * One tracked answer: what the engine returned, in its own shape, before
 * tracking parses it.
 */
function rawAnswer(prompt, platform, { run, seed, daysAgo, progress, index }) {
  const rng = seededRandom(`${SEED}:${seed}:${prompt.key}:${platform.id}`);
  const script = scriptedAnswer(prompt.key, platform.id, daysAgo);

  const mentionChance =
    platform.mention[0] +
    (platform.mention[1] - platform.mention[0]) * progress +
    (PROMPT_BIAS[prompt.key] ?? 0);
  const brandNamed = script
    ? script.brand !== 'absent'
    : Boolean(prompt.namesBrand) || rng.chance(mentionChance);
  const competitorsNamed = COMPETITORS.filter(
    (c) =>
      c.key !== script?.without &&
      (c.key === script?.lead ||
        (prompt.namesBrand && c.key === 'northbound') ||
        rng.chance(c.presence)),
  );
  // An answer names two brands at least; Brewline named third, two rivals before it.
  for (const competitor of COMPETITORS) {
    const enough =
      script?.brand === 'third'
        ? competitorsNamed.length >= 2
        : competitorsNamed.length + (brandNamed ? 1 : 0) >= 2;
    if (enough) break;
    if (competitor.key === script?.without) continue;
    if (!competitorsNamed.includes(competitor)) competitorsNamed.push(competitor);
  }

  let sentiment = 'neutral';
  if (brandNamed) {
    const roll = rng.next();
    sentiment = roll < 0.66 + 0.1 * progress ? 'positive' : roll > 0.93 ? 'negative' : 'neutral';
  }

  let named = rng
    .shuffle(competitorsNamed)
    .map((c) => ({ key: c.key, name: c.name, trait: rng.pick(c.traits) }));
  if (script?.lead) {
    named = [
      ...named.filter((c) => c.key === script.lead),
      ...named.filter((c) => c.key !== script.lead),
    ];
  }
  if (brandNamed) {
    const own = { name: BRAND.name, trait: rng.pick(BRAND_TRAITS[sentiment]) };
    // Named first more often as the month goes on: the demo's visibility climbs.
    let at;
    if (script?.brand === 'first') at = 0;
    else if (script?.brand === 'third') at = 2;
    else at = rng.chance(0.25 + 0.35 * progress) ? 0 : rng.int(0, named.length);
    named = [...named.slice(0, at), own, ...named.slice(at)];
  }

  const sources = answerSources(prompt, platform, { brandNamed, competitorsNamed, progress }, rng);
  const raw = { text: answerText(prompt, named, rng), sources };

  // On the month's runs only, so the demo keeps the sample of searches it had.
  if (platform.fanout && run !== null && (run + index) % FANOUT_EVERY_RUNS === 0) {
    raw.searchQueries = rng.shuffle(prompt.searches).slice(0, rng.int(1, prompt.searches.length));
  }

  // Since the first of the last SHOPPING_RUNS runs, the days between them too.
  if (
    prompt.shopping &&
    daysAgo <= (SHOPPING_RUNS - 1) * RUN_EVERY_DAYS &&
    CARD_PLATFORMS.has(platform.id)
  ) {
    const products = rng.chance(0.75)
      ? answerProducts(prompt, { brandNamed, competitorsNamed }, rng)
      : [];
    if (products.length > 0) raw.shoppingCards = rawCards(products);
  }

  // The engines' own envelopes (parseScraperResponse).
  if (platform.id === 'google-aio') return { raw: { aioverview: raw }, sentiment };
  if (platform.id === 'google-aimode') return { raw: { result: raw }, sentiment };
  return { raw, sentiment };
}

/**
 * Every core row of the demo brand, built in memory: deterministic but for
 * the dates, which count back from `now`. Pure, so a test can pin it.
 *
 * @param {{ brandId: string, now: Date }} args
 */
export function coreRows({ brandId, now }) {
  const id = (key) => demoId(brandId, key);
  const latest = latestRunStart(now);
  const runStarts = Array.from(
    { length: RUNS },
    (_, i) => new Date(latest.getTime() - (RUNS - 1 - i) * RUN_EVERY_DAYS * DAY_MS),
  );
  // The brand was set up a few days before its first answers.
  const since = new Date(firstAnswerAt(now).getTime() - 5 * DAY_MS).toISOString();

  const brand = {
    name: BRAND.name,
    industry: BRAND.industry,
    description: BRAND.description,
    region: BRAND.region,
    language: BRAND.language,
    site_type: BRAND.siteType,
    shopping_mode_enabled: true,
    is_active: true,
    // The app ships the made-up brand's logo (web/public/demo/logos).
    logo_url: '/demo/logos/brewline.svg',
    created_at: since,
  };
  const brandInfo = { brandName: BRAND.name, domains: [BRAND.domain] };

  const domains = [
    {
      id: id('domain'),
      brand_id: brandId,
      domain: BRAND.domain,
      country: REGION,
      is_primary: true,
      created_at: since,
    },
  ];
  const competitors = COMPETITORS.map((c) => ({
    id: id(`competitor:${c.key}`),
    brand_id: brandId,
    name: c.name,
    domain: c.domain,
    created_at: since,
  }));
  const tracked = competitors.map(({ id: competitorId, name, domain }) => ({
    id: competitorId,
    name,
    domain,
  }));
  const topics = TOPICS.map((t) => ({
    id: id(`topic:${t.key}`),
    brand_id: brandId,
    name: t.name,
    is_active: true,
    created_at: since,
  }));
  const promptSetId = id('prompt-set');
  const promptSets = [{ id: promptSetId, brand_id: brandId, name: 'Default', created_at: since }];
  const platformIds = PLATFORMS.map((p) => p.id);
  const prompts = PROMPTS.map((p) => ({
    id: id(`prompt:${p.key}`),
    prompt_set_id: promptSetId,
    text: p.text,
    category: TOPICS.find((t) => t.key === p.topic).name,
    topic_id: id(`topic:${p.topic}`),
    platforms: platformIds,
    regions: [REGION],
    models: [],
    tags: p.tags ?? [],
    is_active: true,
    created_at: since,
  }));
  const volumes = PROMPTS.map((p) => {
    const keywords = Object.keys(p.keywords);
    const summary = summarizeVolumes(
      keywords,
      Object.fromEntries(
        Object.entries(p.keywords).map(([k, [volume, competitionIndex]]) => [
          k,
          { volume, competitionIndex },
        ]),
      ),
    );
    return {
      prompt_id: id(`prompt:${p.key}`),
      intent: p.intent,
      keywords,
      google_volumes: summary.googleVolumes,
      total_google_volume: summary.totalGoogleVolume,
      ai_volume_multiplier: AI_VOLUME_MULTIPLIER,
      est_ai_volume: summary.estAiVolume,
      competition_index: summary.competitionIndex,
      competition: summary.competition,
      location_code: LOCATION_CODE,
      language_code: BRAND.language,
      fetched_at: since,
    };
  });

  // The runs, then the days between them: each day's tracking, keyed as the
  // run it is (`3`) or the day it fills (`d4`, four days before the latest).
  const days = [
    ...runStarts.map((startedAt, run) => ({
      run,
      key: String(run),
      startedAt,
      daysAgo: (RUNS - 1 - run) * RUN_EVERY_DAYS,
    })),
    ...FILL_DAYS.map((daysAgo) => ({
      run: null,
      key: `d${daysAgo}`,
      startedAt: new Date(latest.getTime() - daysAgo * DAY_MS),
      daysAgo,
    })),
  ];

  const runs = [];
  const results = [];
  const citations = [];
  const shoppingCards = [];
  days.forEach(({ run, key, startedAt, daysAgo }) => {
    // The days before the first run are as the first run.
    const progress = Math.max(0, SPAN_DAYS - daysAgo) / SPAN_DAYS;
    let at = startedAt.getTime();
    for (const [index, prompt] of PROMPTS.entries()) {
      for (const platform of PLATFORMS) {
        at += ANSWER_GAP_MS;
        const createdAt = new Date(at).toISOString();
        const resultId = id(`result:${key}:${prompt.key}:${platform.id}`);
        const promptId = id(`prompt:${prompt.key}`);
        const { raw, sentiment } = rawAnswer(prompt, platform, {
          run,
          seed: key,
          daysAgo,
          progress,
          index,
        });
        const aiResponse = parseScraperResponse(raw, platform.id);
        const metrics = parseResponse(aiResponse, brandInfo, sentiment, tracked);
        results.push({
          id: resultId,
          ...resultRow({
            aiResponse,
            scraperId: platform.id,
            promptId,
            brandId,
            region: REGION,
            metrics,
          }),
          created_at: createdAt,
        });
        for (const entry of normalizeCitations(aiResponse.citations)) {
          citations.push({ ...entry, prompt_result_id: resultId, created_at: createdAt });
        }
        for (const card of shoppingCardRows({
          promptResultId: resultId,
          brandId,
          platform: platform.id,
          region: REGION,
          rawCards: aiResponse.shopping_cards ?? [],
          brandInfo: { brandId, ...brandInfo },
          competitors: tracked,
        })) {
          shoppingCards.push({ ...card, created_at: createdAt });
        }
      }
    }
    const completedAt = new Date(at + 2 * 60 * 1000).toISOString();
    runs.push({
      id: id(`run:${key}`),
      brand_id: brandId,
      source: 'cron',
      started_at: startedAt.toISOString(),
      completed_at: completedAt,
      result_count: ANSWERS_PER_RUN,
      created_at: startedAt.toISOString(),
    });
  });

  // The latest run's: the runs come first, in order.
  const lastChecked = runs[RUNS - 1].completed_at;
  const platforms = PLATFORMS.map((p) => ({
    id: id(`platform:${p.id}`),
    brand_id: brandId,
    platform: p.id,
    is_enabled: true,
    check_frequency: 'daily',
    api_model: null,
    last_checked_at: lastChecked,
    created_at: since,
  }));

  return {
    brand,
    domains,
    platforms,
    competitors,
    topics,
    promptSets,
    prompts,
    volumes,
    runs,
    results,
    citations,
    shoppingCards,
  };
}

/** Citation rows per statement: they are small. */
const CITATION_CHUNK = 1000;
/** The demo's month of answer terms is refreshed in one call: it is small. */
const TERM_DAYS = 31;

/** The cited URLs' ids in the shared dictionary (#732), resolved in one call. */
async function citationUrlIds(db, entries) {
  const byUrl = new Map();
  for (const entry of entries) {
    if (!byUrl.has(entry.url)) byUrl.set(entry.url, entry);
  }
  if (byUrl.size === 0) return new Map();
  const { data, error } = await db.rpc('citation_url_ids', {
    p_urls: [...byUrl.values()].map(({ url: u, domain, title }) => ({ url: u, domain, title })),
  });
  if (error) throw new Error(`demo citation url resolve: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.url, row.id]));
}

/** The citation rows, each pointing at its URL's id. */
function citationRows(brandId, entries, ids) {
  return entries.map((entry) => ({
    prompt_result_id: entry.prompt_result_id,
    position: entry.position,
    url_id: ids.get(entry.url),
    brand_id: brandId,
    created_at: entry.created_at,
  }));
}

/** The first UTC day of the brand's rollups, or null without any. */
async function firstRollupDay(db, brandId) {
  const { data, error } = await db
    .from('insights_brand_daily')
    .select('day')
    .eq('brand_id', brandId)
    .order('day')
    .limit(1);
  if (error) throw new Error(`demo rollup days read: ${error.message}`);
  return data?.[0]?.day ?? null;
}

/**
 * Rebuild the rollups the pages read, over the demo's whole month, with the
 * nightly run's own functions; Insights, Citations and Mentions side by side
 * (each takes its own lock), the Perception views once the Mentions rollups
 * are in, Lost this week's view once the Insights ones are. Each refresh
 * call rewrites its days in one statement, so a page read meanwhile sees the
 * old days or the new ones, never none. Throws when one fails: a demo with
 * empty charts is rebuilt on the next visit instead of shown.
 */
async function refreshRollups(brandId, dayFrom, dayTo) {
  const citations = async () => {
    for (const [from, to] of dayChunks(dayFrom, dayTo, HISTORY_CHUNK_DAYS)) {
      if (!(await refreshCitationsDaily(brandId, from, to))) return false;
    }
    return true;
  };
  const mentions = async () => {
    const options = { termDays: TERM_DAYS, together: true };
    if (!(await refreshMentionsDaily(brandId, dayFrom, dayTo, options))) {
      return false;
    }
    await refreshPerceptionSnapshots(brandId);
    return true;
  };
  // Lost this week's stored view (00595) follows the Insights rollups.
  const insights = async () => {
    if (!(await refreshInsightsDaily(brandId, dayFrom, dayTo))) return false;
    await refreshLostSnapshot(brandId);
    return true;
  };
  const [insightsOk, citationsOk, mentionsOk] = await Promise.all([
    insights(),
    citations(),
    mentions(),
  ]);
  if (!insightsOk) throw new Error('demo insights rollups failed');
  if (!citationsOk) throw new Error('demo citation rollups failed');
  if (!mentionsOk) throw new Error('demo mention rollups failed');
}

/** The core module's key columns where a row has no `id` of its own. */
const KEYS = {
  prompt_volumes: 'prompt_id',
  prompt_result_citations: 'prompt_result_id,position',
  prompt_result_shopping_cards: 'prompt_result_id,position',
};
/** Its tables without a brand_id, found through the table they point at. */
const SCOPES = {
  prompts: ['prompt_set_id', 'prompt_sets'],
  prompt_volumes: ['prompt_id', 'prompts'],
};

/**
 * The core module: its brand-scoped tables, in the order they are written
 * (a rebuild of a module that isn't rebuilt in place clears them in
 * reverse), its build, which writes its rows, and its refresh, which
 * rebuilds the rollups from them.
 */
export const core = {
  name: 'core',
  // Rebuilt in place: rows are written over, the ones not written again
  // deleted after (write.js).
  inPlace: true,
  keys: KEYS,
  scopes: SCOPES,
  tables: [
    // Written here.
    'brand_domains',
    'brand_platforms',
    'competitors',
    'topics',
    'prompt_sets', // and, through it, prompts and prompt_volumes
    'tracking_runs',
    'prompt_results',
    'prompt_result_citations',
    'prompt_result_shopping_cards',
    // Kept by triggers on prompts.
    'prompt_usage_counters',
    // Rebuilt by the rollup functions (refresh).
    'insights_brand_daily',
    'insights_prompt_daily',
    'insights_competitor_daily',
    'insights_competitor_prompt_daily',
    'topics_prompt_daily', // 00536, with insights_prompt_daily
    'topics_competitor_daily', // 00536, with insights_competitor_prompt_daily
    'citation_result_daily',
    'citation_url_daily',
    'citation_domain_daily',
    'citation_gap_domain_daily',
    'citation_gap_competitor_daily',
    'mentions_prompt_daily',
    'mentions_competitor_daily',
    'mentions_entities_daily',
    'mentions_answer_terms',
    'mentions_terms_daily',
    'mentions_terms_daily_all', // 00536, with mentions_terms_daily
    'mentions_terms_daily_packed', // 00540, with mentions_terms_daily_all
    'mentions_perception_snapshots',
    'visibility_lost_snapshots', // 00595, with insights_prompt_daily
    // Queued by the prompt and domain triggers while the demo is rewritten;
    // cleared once the rollups above are rebuilt.
    'insights_rollup_rebuilds',
    'citation_rollup_rebuilds',
  ],

  /**
   * Writes the brand, its setup and its month of answers, each step's
   * independent tables side by side. `write` is the build's writer
   * (write.js); without one (a test), a writer over `db` for a first build.
   *
   * @param {{ brandId: string, now: Date, db?: object, rebuild?: boolean, write?: Function }} ctx
   */
  async build({
    brandId,
    now,
    db = supabaseAdmin,
    rebuild = false,
    write = demoWriter({ db, brandId, rebuild, keys: KEYS, scopes: SCOPES }).write,
  }) {
    const rows = coreRows({ brandId, now });

    const { error: brandError } = await db.from('brands').update(rows.brand).eq('id', brandId);
    if (brandError) throw new Error(`demo brand update: ${brandError.message}`);

    // What nothing else points into, and the cited URLs' ids.
    const [urlIds] = await allSettledOrThrow([
      citationUrlIds(db, rows.citations),
      write('brand_domains', rows.domains),
      write('brand_platforms', rows.platforms),
      write('competitors', rows.competitors),
      write('topics', rows.topics),
      write('prompt_sets', rows.promptSets),
      write('tracking_runs', rows.runs),
    ]);
    // The prompts point at their topic and set; their volumes and answers at them.
    await write('prompts', rows.prompts);
    await allSettledOrThrow([
      write('prompt_volumes', rows.volumes),
      write('prompt_results', rows.results),
    ]);
    // What the answers cite and show.
    await allSettledOrThrow([
      write('prompt_result_citations', citationRows(brandId, rows.citations, urlIds), {
        chunk: CITATION_CHUNK,
      }),
      write('prompt_result_shopping_cards', rows.shoppingCards),
    ]);

    return {
      prompts: rows.prompts.length,
      results: rows.results.length,
      citations: rows.citations.length,
      shoppingCards: rows.shoppingCards.length,
    };
  },

  /**
   * Rebuilds the rollups over the demo's month; on a rebuild, from the old
   * month's first day on, so the days it no longer covers are emptied.
   *
   * @param {{ brandId: string, now: Date, db?: object, rebuild?: boolean }} ctx
   */
  async refresh({ brandId, now, db = supabaseAdmin, rebuild = false }) {
    const dayTo = utcDay(now.toISOString());
    let dayFrom = utcDay(firstAnswerAt(now).toISOString());
    if (rebuild) {
      const previous = await firstRollupDay(db, brandId);
      if (previous && previous < dayFrom) dayFrom = previous;
    }
    await refreshRollups(brandId, dayFrom, dayTo);

    // The rebuilds the triggers queued are done: the rollups were rebuilt whole.
    await allSettledOrThrow(
      ['insights_rollup_rebuilds', 'citation_rollup_rebuilds'].map(async (table) => {
        const { error } = await db.from(table).delete().eq('brand_id', brandId);
        if (error) throw new Error(`demo ${table} clear: ${error.message}`);
      }),
    );
  },
};
