import { generateObject } from 'ai';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { hasFeature, isSubscriptionActive } from '../config/plans.js';
import { boundedBrandSetup, boundedTopicName } from './brand-setup-input.js';
import { resolveModel } from './ai-provider.js';
import { withRetry } from './retry.js';
import { webResearch } from './web-research.js';
import logger from './logger.js';
import { getLanguageName } from './languages.js';
import { getCatalogTopicCandidates } from './catalog-suggestions.js';
import { getDataTopicCandidates } from './topic-data-suggestions.js';
import { SHORT_TOPIC_RULE, formatAvoidNames, sameTopicName } from './topic-names.js';
import { buyingTopicsKeepRule, buyingTopicsRule } from './setup-buying-questions.js';

/**
 * Topic ideas: brand setup's (POST /api/topics/suggest) and the stored ones
 * of Prompts › Suggestions and the Topics tab (topic_suggestions, #463),
 * written on a refresh by hand or, for a new brand, once its first answers
 * are in (firstTopicIdeas).
 */

const topicIdea = z.object({
  name: z
    .string()
    .describe(
      'A short topic name: a category or area of 1-3 words, never a question or a sentence',
    ),
});

/** The model picks its list; a short answer still shows, fewer runs the research again. */
const topicSchema = z.object({
  topics: z.array(topicIdea).min(3).max(12),
});

/** With the AI engines' searches listed: each idea may name the one it came from. */
const searchTopicSchema = z.object({
  topics: z
    .array(
      topicIdea.extend({
        fromSearch: z
          .string()
          .nullish()
          .describe(
            'The AI search listed in the research this topic comes from, exactly as listed; null when none',
          ),
      }),
    )
    .min(3)
    .max(12),
});

/**
 * The searches AI engines made while answering the brand's prompts (query
 * fan-out), as topic evidence (topic suggestions mockup, 2026-12-11, "From
 * AI searches"): the last 30 days, each made in at least two answers, the
 * most made first.
 */
const FANOUT_DAYS = 30;
const FANOUT_MIN_ANSWERS = 2;
const FANOUT_SEARCHES_MAX = 25;

/** A search as two are compared: case and spacing aside. */
const searchKey = (query) =>
  String(query ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The brand's most made fan-out searches: [{ query, answers }]; [] when none or unread. */
async function loadFanoutSearches(brandId) {
  let data;
  try {
    const read = await supabaseAdmin.rpc('brand_prompt_fanout_queries', {
      p_brand_id: brandId,
      p_since: new Date(Date.now() - FANOUT_DAYS * 86_400_000).toISOString(),
      p_min_answers: FANOUT_MIN_ANSWERS,
    });
    if (read.error) throw read.error;
    data = read.data;
  } catch (err) {
    // Ideas still come without them: from the catalog and the model.
    logger.warn({ err, brandId }, 'topic suggestions: fan-out searches not read');
    return [];
  }
  // One row per prompt and search: a search's answers are summed across prompts.
  const answers = new Map();
  for (const row of Array.isArray(data) ? data : []) {
    const [, query, n] = Array.isArray(row) ? row : [];
    const key = searchKey(query);
    if (!key) continue;
    answers.set(key, (answers.get(key) ?? 0) + (Number(n) || 0));
  }
  return [...answers.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, FANOUT_SEARCHES_MAX)
    .map(([query, n]) => ({ query, answers: n }));
}

function formatFanoutSearches(searches) {
  if (!searches?.length) return '';
  return `\nSearches AI engines made while answering this brand's tracked prompts (how many answers made each). A theme behind several of them that no topic covers is a strong topic: AI already looks for it.\n${searches.map((s) => `  • "${s.query}" (${s.answers})`).join('\n')}\nWhen a topic comes from one of these searches, give that search, exactly as listed, as fromSearch.\n`;
}

/**
 * How many topics brand setup suggests: six, all ticked, so the step stays
 * short and each topic starts with 3 of the 18 ticked prompts (owner,
 * 14 Dec 2026; five before).
 */
export const SETUP_TOPIC_COUNT = 6;

/**
 * How many topic suggestions a refresh writes at most (the owner,
 * 2026-12-11): ten, the measured ones (catalog, Search Console, GA4, the AI
 * engines' searches) first, then the model's. Fewer when good ideas run out.
 */
export const REFRESH_TOPIC_COUNT = 10;

/**
 * Tracked-data signals for topic generation (#463 follow-up): high-volume /
 * low-competition prompts and underperforming topics, mined from the brand's
 * own prompt_volumes and prompt_results. Returns null when the brand has no
 * usable data yet (nothing tracked, no volume analysis) — generation then
 * runs on the brand profile alone, exactly like onboarding.
 */
async function loadTopicSignals(brandId) {
  const [{ data: prompts }, { data: topicRows }, { data: results }] = await Promise.all([
    supabaseAdmin
      .from('prompts')
      .select('id, text, topic_id, prompt_sets!inner(brand_id), prompt_volumes(est_ai_volume)')
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .limit(200),
    supabaseAdmin.from('topics').select('id, name').eq('brand_id', brandId).eq('is_active', true),
    // #155 — shopping results are excluded from every aggregate.
    supabaseAdmin
      .from('prompt_results')
      .select('prompt_id, mention_count, citation_count, competitor_mentions')
      .eq('brand_id', brandId)
      .neq('platform', 'chatgpt-shopping')
      .order('created_at', { ascending: false })
      .limit(500),
  ]);
  if (!prompts?.length || !results?.length) return null;

  const topicNameById = new Map((topicRows || []).map((t) => [t.id, t.name]));

  // Per-prompt aggregates over the recent results window.
  const byPrompt = new Map();
  for (const r of results) {
    const agg = byPrompt.get(r.prompt_id) || { runs: 0, visible: 0, competitors: new Set() };
    agg.runs += 1;
    if ((r.mention_count || 0) > 0 || (r.citation_count || 0) > 0) agg.visible += 1;
    const mentions = r.competitor_mentions;
    if (Array.isArray(mentions)) {
      for (const m of mentions) {
        const name = typeof m === 'string' ? m : m?.name;
        if (name) agg.competitors.add(name);
      }
    } else if (mentions && typeof mentions === 'object') {
      for (const name of Object.keys(mentions)) agg.competitors.add(name);
    }
    byPrompt.set(r.prompt_id, agg);
  }

  const enriched = prompts
    .map((p) => {
      const pv = p.prompt_volumes;
      const volume = (Array.isArray(pv) ? pv[0]?.est_ai_volume : pv?.est_ai_volume) || 0;
      const agg = byPrompt.get(p.id);
      return {
        text: p.text,
        topicName: topicNameById.get(p.topic_id) || null,
        volume,
        runs: agg?.runs || 0,
        visibleRate: agg && agg.runs > 0 ? agg.visible / agg.runs : null,
        competitorCount: agg ? agg.competitors.size : null,
      };
    })
    .filter((p) => p.runs > 0);
  if (!enriched.length) return null;

  // Gap prompts: real demand (volume), weak brand presence, few competitors
  // already owning the answer — the space a new topic can still win.
  const gaps = enriched
    .filter((p) => p.volume > 0 && p.visibleRate !== null && p.visibleRate < 0.5)
    .sort((a, b) => b.volume - a.volume || (a.competitorCount ?? 99) - (b.competitorCount ?? 99))
    .slice(0, 8);

  // Weakest existing topics by visible-answer rate (needs a few runs to mean
  // anything) — candidates for adjacent, more winnable topic variants.
  const topicAgg = new Map();
  for (const p of enriched) {
    if (!p.topicName || p.visibleRate === null) continue;
    const t = topicAgg.get(p.topicName) || { runs: 0, visible: 0 };
    t.runs += p.runs;
    t.visible += p.visibleRate * p.runs;
    topicAgg.set(p.topicName, t);
  }
  const weakTopics = [...topicAgg.entries()]
    .filter(([, t]) => t.runs >= 5)
    .map(([name, t]) => ({ name, visibleRate: t.visible / t.runs }))
    .sort((a, b) => a.visibleRate - b.visibleRate)
    .slice(0, 3);

  if (!gaps.length && !weakTopics.length) return null;
  return { gaps, weakTopics };
}

function formatTopicSignals(signals) {
  if (!signals) return '';
  const pct = (rate) => `${Math.round(rate * 100)}%`;
  const lines = [];
  if (signals.gaps.length) {
    lines.push(
      `Opportunity signal (from this brand's tracked prompts — high user demand, weak brand presence, little competition):`,
      ...signals.gaps.map(
        (g) =>
          `  • [~${g.volume.toLocaleString('en-US')}/mo, visible in ${pct(g.visibleRate)} of answers, ${g.competitorCount ?? '?'} competitors cited${g.topicName ? `, topic: ${g.topicName}` : ''}] ${g.text}`,
      ),
      `Prioritize NEW topics that cover the themes behind these prompts — demand exists and no one owns the answer yet.`,
    );
  }
  if (signals.weakTopics.length) {
    lines.push(
      `Weakest existing topics by AI visibility (consider adjacent, more winnable angles — do NOT re-suggest these names):`,
      ...signals.weakTopics.map(
        (t) => `  • ${t.name} (visible in ${pct(t.visibleRate)} of answers)`,
      ),
    );
  }
  return `\n${lines.join('\n')}\n`;
}

/**
 * Two-phase generation (web research → structured extraction), shared by the
 * ephemeral onboarding endpoint below and the persisted Topics-page
 * suggestions (#463). `signals` (optional) injects tracked-prompt data into
 * the research phase; onboarding has none and passes nothing. `store`
 * (optional, setup only) asks an online store's buying topics: 'yes' or
 * 'maybe' (onlineStoreSignal).
 */
export async function generateTopicIdeas({
  brandName,
  industry,
  description,
  website,
  language,
  signals,
  store,
  count = REFRESH_TOPIC_COUNT,
  avoid,
  searches,
}) {
  const langName = getLanguageName(language);
  const topicModel = process.env.TOPIC_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';

  const researchPrompt = `Search the web and research "${brandName}" (${website || 'no website provided'}).
Industry: ${industry || 'Not specified'}
Description: ${description || 'Not specified'}
${formatTopicSignals(signals)}${formatFanoutSearches(searches)}${formatAvoidNames(avoid)}
Find the ${count} most relevant TOPICS that this brand should track for Answer Engine Optimization (AEO). Topics should represent key areas where users might ask AI assistants about this brand or its industry.

IMPORTANT: Do NOT include the brand name "${brandName}" in any topic. Topics must be generic industry terms.

${SHORT_TOPIC_RULE}

Good topics examples:
- "[Product category]", such as "Running shoes"
- "[Field or discipline]", such as "Email marketing"
- "[Use case]", such as "Invoice automation"
- "[Problem area]", such as "Data privacy"

Each topic must focus on a SINGLE concept. Do NOT combine two ideas with "and" or "&" in a single topic. For example, instead of "Fabric types and care", create two separate topics: "Fabric types" and "Fabric care".

Topics should be diverse: include competitive comparisons, product features, industry trends, use cases, and problem-solving areas.
${buyingTopicsRule({ store, brandName, langName })}
IMPORTANT: Generate all topic names in ${langName}.`;

  // #379 — retry the WHOLE two-phase flow: a schema miss in the structuring
  // phase re-runs the research too, not just the last call.
  const { object } = await withRetry(
    async () => {
      const research = await webResearch(topicModel, researchPrompt);
      logger.info(
        { model: topicModel, searched: research.searched, sources: research.sources },
        'topic research',
      );

      return generateObject({
        model: resolveModel(topicModel),
        schema: searches?.length ? searchTopicSchema : topicSchema,
        system: `Extract the ${count} most important AEO tracking topics from the research below.${searches?.length ? ' When a topic comes from one of the AI searches the research lists, keep that search as fromSearch.' : ''} ${SHORT_TOPIC_RULE} Each represents an area where AI assistants might mention or discuss "${brandName}". Do NOT include the brand name "${brandName}" in any topic — keep them generic. Include a mix of: competitive comparisons, product/service features, industry trends, use cases, and problem-solving topics. Each topic MUST focus on a single concept — never combine two ideas with "and" or "&".${buyingTopicsKeepRule(store)} IMPORTANT: All topic names MUST be written in ${langName}.`,
        prompt: searches?.length
          ? `${research.text}\n${formatFanoutSearches(searches)}`
          : research.text,
      });
    },
    { attempts: 3, baseDelayMs: 500, label: 'topic-suggest' },
  );

  // A name longer than a topic's prompts call takes is cut at a word, so
  // choosing it (in setup, or from the Topics page's suggestions) never fails
  // that call; a max in the schema would re-run the whole research instead.
  return object.topics
    .map((topic) => ({ ...topic, name: boundedTopicName(topic.name) }))
    .filter((topic) => topic.name)
    .slice(0, count);
}

/**
 * What a measured topic suggestion keeps as its evidence (source_data,
 * 00525), by its source; the model's ideas keep none. topic_suggestions.source
 * is free text, so a new kind needs no migration.
 *   catalog  the category, its live products and how many are in stock
 *   gsc      the strongest uncovered query and its impressions over 28 days
 *   ga       the busiest uncovered landing page, its title when it was read,
 *            and its sessions over 28 days
 *   fanout   the AI engines' search behind it and how many answers made it
 */
const TOPIC_EVIDENCE = {
  catalog: (t) => ({
    category: t.category,
    categoryId: t.categoryId,
    products: t.products,
    inStock: t.inStock,
  }),
  gsc: (t) => ({ query: t.query, impressions: t.impressions }),
  ga: (t) => ({ page: t.page, ...(t.title && { title: t.title }), sessions: t.sessions }),
  fanout: (t) => ({ query: t.query, answers: t.answers }),
};

/**
 * Writes the brand's topic ideas afresh: the catalog's categories no topic
 * covers, then topics from its Search Console and GA4 data
 * (topic-data-suggestions.js: searches with real impressions or landing
 * pages with visits that no topic covers, named while the model
 * researches, so a refresh takes no longer), then the model's ideas (those
 * from the AI engines' own searches first), ten at most, none the brand
 * tracks or decided on. Replaces the
 * undecided batch wholesale, the same as prompt suggestions' refresh;
 * dismissed and added rows are never touched. The new rows go in first and
 * the old ones are removed only then, so a failed insert leaves the list as
 * it was rather than empty. Returns the rows written, or null when there is
 * no such brand.
 *
 * @param {string} brandId
 * @param {{ log?: import('pino').Logger }} [opts]
 */
export async function refreshBrandTopicIdeas(brandId, { log = logger } = {}) {
  const { data: brand } = await supabaseAdmin
    .from('brands')
    .select('name, industry, description, language')
    .eq('id', brandId)
    .single();
  if (!brand) return null;

  const [
    { data: primaryDomain },
    signals,
    catalogTopics,
    { data: existingTopics },
    { data: decided },
    searches,
  ] = await Promise.all([
    supabaseAdmin
      .from('brand_domains')
      .select('domain')
      .eq('brand_id', brandId)
      .order('is_primary', { ascending: false })
      .limit(1)
      .maybeSingle(),
    loadTopicSignals(brandId),
    // [] without a catalog, or when every category has a topic.
    getCatalogTopicCandidates(brandId),
    supabaseAdmin.from('topics').select('name').eq('brand_id', brandId),
    supabaseAdmin
      .from('topic_suggestions')
      .select('name')
      .eq('brand_id', brandId)
      .in('status', ['dismissed', 'added']),
    // [] before the first answers, or when none searched twice.
    loadFanoutSearches(brandId),
  ]);
  const takenNames = [...(existingTopics || []), ...(decided || [])].map((r) => r.name);

  const [ideas, dataTopics] = await Promise.all([
    generateTopicIdeas({
      ...boundedBrandSetup({
        brandName: brand.name,
        industry: brand.industry,
        description: brand.description,
        website: primaryDomain?.domain,
      }),
      language: brand.language,
      signals,
      // Told up front, so no synonym of a topic the brand has comes back.
      avoid: takenNames,
      searches,
    }),
    // [] without Search Console or GA4 data, or when no topic is missing.
    getDataTopicCandidates(brandId, {
      brandName: brand.name,
      language: brand.language,
      domain: primaryDomain?.domain,
      takenNames,
      alsoSuggested: catalogTopics.map((t) => t.name),
    }),
  ]);
  // An idea from an AI search the brand's answers made is measured: it
  // keeps that search and how many answers made it, and comes first.
  const searchAnswers = new Map(searches.map((s) => [searchKey(s.query), s]));
  const marked = ideas.map(({ fromSearch, ...idea }) => {
    const search = searchAnswers.get(searchKey(fromSearch));
    return search
      ? { ...idea, source: 'fanout', query: search.query, answers: search.answers }
      : { ...idea, source: 'llm' };
  });

  const taken = new Set(takenNames.map((name) => name.trim().toLowerCase()));
  const fresh = [];
  // The measured first (the catalog's, Search Console's, GA4's, then those
  // from AI searches), then the model's own, ten at most. A name the brand
  // has, or the batch already holds, isn't written twice; nor is one of the
  // same words, endings aside ("Tent" beside "Tents"), unless it is a
  // category of the catalog's.
  for (const t of [
    ...catalogTopics.map((c) => ({ ...c, source: 'catalog' })),
    ...dataTopics,
    ...marked.filter((t) => t.source === 'fanout'),
    ...marked.filter((t) => t.source === 'llm'),
  ]) {
    const key = t.name.trim().toLowerCase();
    if (!key || taken.has(key) || fresh.some((f) => f.name.trim().toLowerCase() === key)) continue;
    if (
      t.source !== 'catalog' &&
      [...takenNames, ...fresh.map((f) => f.name)].some((name) => sameTopicName(name, t.name))
    )
      continue;
    fresh.push(t);
    if (fresh.length === REFRESH_TOPIC_COUNT) break;
  }

  // Replace the undecided batch wholesale — same behavior as prompt
  // suggestions refresh. Dismissed/added rows are never touched. The new
  // rows go in first and the old ones are removed only then, so a failed
  // insert leaves the list as it was rather than empty.
  let inserted = [];
  if (fresh.length) {
    const insert = (withSource) =>
      supabaseAdmin
        .from('topic_suggestions')
        .insert(
          fresh.map((t) => {
            const evidence = TOPIC_EVIDENCE[t.source];
            return {
              brand_id: brandId,
              name: t.name.trim(),
              source: evidence ? t.source : 'llm',
              ...(withSource && evidence && { source_data: evidence(t) }),
              status: 'new',
            };
          }),
        )
        .select();
    let { data, error } = await insert(true);
    // A database without 00525 has no topic_suggestions.source_data: the
    // measured topics go in without their evidence rather than not at all.
    if (
      ['42703', 'PGRST204'].includes(error?.code) &&
      String(error.message ?? '').includes('source_data')
    ) {
      log.warn({ err: error }, 'topic-suggestions refresh: no source_data column (00525)');
      ({ data, error } = await insert(false));
    }
    if (error) throw error;
    inserted = data ?? [];
  }

  let stale = supabaseAdmin
    .from('topic_suggestions')
    .delete()
    .eq('brand_id', brandId)
    .eq('status', 'new');
  if (inserted.length) stale = stale.not('id', 'in', `(${inserted.map((t) => t.id).join(',')})`);
  const { error: staleError } = await stale;
  if (staleError) log.warn({ err: staleError }, 'topic-suggestions refresh: old batch not removed');

  return inserted;
}

/** Brands whose first ideas are being written in this process, so two runs don't both write them. */
const writingFirst = new Set();

/**
 * Writes a new brand's first topic ideas once its first answers are in (a
 * payment's or a trial's first run, Run All), so "Discover new areas" on
 * Prompts › Suggestions, the Topics tab and Today have ideas from the first
 * days (topic suggestions mockup, 2026-12-11: "as soon as onboarding ends").
 * The answers' own searches are in by then, for "From AI searches". Only for
 * a brand that never had a topic idea, decided or not; on a plan with topic
 * suggestions and an active subscription, so a read-only workspace starts no
 * cost. Never throws.
 *
 * @param {string} brandId
 * @param {{ plan: object, subscriptionStatus?: string | null, log?: import('pino').Logger }} opts
 * @returns {Promise<{ written: boolean, count?: number }>}
 */
export async function firstTopicIdeas(brandId, { plan, subscriptionStatus, log = logger }) {
  if (writingFirst.has(brandId)) return { written: false };
  writingFirst.add(brandId);
  try {
    if (!hasFeature(plan, 'topic_suggestions') || !isSubscriptionActive(subscriptionStatus)) {
      return { written: false };
    }
    const ever = await supabaseAdmin
      .from('topic_suggestions')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId);
    if (ever.error) throw ever.error;
    if ((ever.count ?? 0) > 0) return { written: false };

    const written = await refreshBrandTopicIdeas(brandId, { log });
    log.info(
      { brandId, count: written?.length ?? 0 },
      '[topic-ideas] first answers in: first topic ideas written',
    );
    return { written: true, count: written?.length ?? 0 };
  } catch (err) {
    log.error({ err, brandId }, '[topic-ideas] first topic ideas failed');
    return { written: false };
  } finally {
    writingFirst.delete(brandId);
  }
}
