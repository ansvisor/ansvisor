/**
 * Prompt suggestions from the brand's own data and an AI model (Prompts page
 * › Suggestions): what one refresh reads, asks for and stores. Moved out of
 * routes/prompts.js so the nightly run can refresh them too.
 */

import { generateObject } from 'ai';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { resolveModel } from './ai-provider.js';
import { isDataForSeoConfigured } from './dataforseo.js';
import { getLanguageName } from './languages.js';
import { getOrgPlan, reserveRelevanceAllowance, settleRelevanceUsage } from './plan-guard.js';
import { withRetry } from './retry.js';
import { noteWritingCall } from './writing-cost.js';
import { getGscSuggestionCandidates } from './gsc-suggestions.js';
import { getGaSuggestionCandidates } from './ga-suggestions.js';
import { followUpKey, getFollowUpSuggestionCandidates } from './follow-up-suggestions.js';
import { DATA_SET_SOURCE, chooseFromDataSet, dataSetSourceData } from './data-set-suggestions.js';
import { keepByPromptRules, promptRulesSection, readPromptRules } from './prompt-rules.js';
import {
  MAX_GAPS,
  SUGGESTIONS_PER_GAP,
  gapSourceData,
  getGapSuggestionCandidates,
  isRelevantGapSuggestion,
  withoutGapKey,
} from './gap-suggestions.js';
import {
  allBrandPromptTexts,
  brandPromptsById,
  fanoutSuggestionRows,
  getFanoutSuggestionCandidates,
} from './fanout-suggestions.js';
import {
  advanceCatalogRotation,
  getCatalogProductCandidates,
  getCatalogSuggestionCandidates,
} from './catalog-suggestions.js';
import { pickedCandidates } from './catalog/suggestion-picks.js';
import { storeChoiceRule } from './setup-buying-questions.js';
import { isLiveKeywordImportRow } from './keyword-groups.js';
import { RELEVANCE_SCALE, ratingCostUsd, toRelevance } from './suggestion-relevance.js';
import { addKeywordSearches, keywordRule, namesKeywords } from './suggestion-keywords.js';
import { businessQuestionsRule, ruleStages } from './business-questions.js';
import { promptYearRule, withoutYear } from './current-year.js';
import {
  BUSINESS_HUB_SOURCE,
  isExpiredBusinessHubRow,
  isLiveBusinessHubRow,
} from './business-hub/topic-prompts.js';
import {
  FUNNEL_STAGES,
  funnelStageOf,
  stagePartLine,
  stageRule,
} from './suggestion-funnel-stage.js';

export async function loadSuggestionContext(brandId) {
  const [
    { data: brand },
    { data: existingPrompts },
    { data: existingTopics },
    { data: recentResults },
    promptRules,
  ] = await Promise.all([
    supabaseAdmin
      .from('brands')
      .select('name, description, language, region, site_type')
      .eq('id', brandId)
      .single(),
    supabaseAdmin
      .from('prompts')
      .select('id, text, prompt_sets!inner(brand_id), prompt_volumes(est_ai_volume, intent)')
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .limit(80),
    supabaseAdmin
      .from('topics')
      .select('name')
      .eq('brand_id', brandId)
      .eq('is_active', true)
      .limit(40),
    supabaseAdmin
      .from('prompt_results')
      .select('competitor_mentions')
      .eq('brand_id', brandId)
      .order('created_at', { ascending: false })
      .limit(200),
    readPromptRules(brandId),
  ]);

  const competitorCount = new Map();
  for (const row of recentResults || []) {
    const mentions = row.competitor_mentions;
    if (!mentions) continue;
    if (Array.isArray(mentions)) {
      for (const m of mentions) {
        const name = typeof m === 'string' ? m : m?.name;
        if (name) competitorCount.set(name, (competitorCount.get(name) || 0) + 1);
      }
    } else if (typeof mentions === 'object') {
      for (const [name, val] of Object.entries(mentions)) {
        const n = typeof val === 'number' ? val : 1;
        competitorCount.set(name, (competitorCount.get(name) || 0) + n);
      }
    }
  }
  const topCompetitors = [...competitorCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name]) => name);

  const promptVolumeSamples = [];
  let volumeSum = 0;
  let volumeCount = 0;
  let highVolumeMax = 0;
  for (const p of existingPrompts || []) {
    const pv = p.prompt_volumes;
    const vol = Array.isArray(pv) ? pv[0]?.est_ai_volume : pv?.est_ai_volume;
    const intent = Array.isArray(pv) ? pv[0]?.intent : pv?.intent;
    if (typeof vol === 'number' && vol > 0) {
      volumeSum += vol;
      volumeCount += 1;
      if (vol > highVolumeMax) highVolumeMax = vol;
      promptVolumeSamples.push({ text: p.text, volume: vol, intent });
    }
  }
  const avgVolume = volumeCount > 0 ? Math.round(volumeSum / volumeCount) : 0;
  promptVolumeSamples.sort((a, b) => b.volume - a.volume);
  const topByVolume = promptVolumeSamples.slice(0, 6);
  const bottomByVolume = promptVolumeSamples.slice(-4).reverse();

  return {
    brand: brand || {},
    promptRules,
    existingPromptTexts: (existingPrompts || []).map((p) => p.text),
    existingTopicNames: (existingTopics || []).map((t) => t.name),
    topCompetitors,
    volume: {
      avg: avgVolume,
      max: highVolumeMax,
      coveredCount: volumeCount,
      totalPrompts: (existingPrompts || []).length,
      topByVolume,
      bottomByVolume,
    },
  };
}

/** Prompts read to keep a suggestion from repeating one the brand has. */
const BRAND_PROMPTS_READ = 1000;

/** A prompt's text as two are compared: case, spacing and an ending "?" aside. */
const promptKey = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s?.!]+$/, '')
    .trim();

/**
 * The texts of the brand's prompts, paused ones too (up to
 * BRAND_PROMPTS_READ): a suggestion repeating one is left out, and a catalog
 * product one of them names isn't asked about. [] when they can't be read.
 */
export async function brandPromptTexts(brandId, log) {
  const { data, error } = await supabaseAdmin
    .from('prompts')
    .select('text, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .limit(BRAND_PROMPTS_READ);
  if (error) {
    log.warn({ err: error }, 'prompt-suggestions refresh: tracked prompts not read');
    return [];
  }
  return (data ?? []).map((row) => row.text).filter((text) => typeof text === 'string');
}

/**
 * Suggestions one model call writes. The schema floor sits well below it: a
 * model that returns a few short of the target should still produce a list,
 * not fail the whole refresh on validation.
 */
const SUGGESTIONS_PER_CALL = 25;
const MIN_SUGGESTIONS = 15;

/**
 * Suggestions one refresh writes (the owner, 2026-12-01): a full list of 100,
 * or 50 on a plan that tracks at most 50 prompts (Starter), so the list never
 * offers far more than the plan can take. Written by parallel calls of
 * SUGGESTIONS_PER_CALL each, so a refresh takes about as long as one call.
 */
export const SUGGESTIONS_PER_REFRESH = 100;
export const SUGGESTIONS_ON_SMALL_PLANS = 50;
/** How many follow-up questions are read for each suggestion asked for from them alone. */
const FOLLOW_UPS_READ = 2;

/**
 * Suggestions a brand keeps waiting at most (owner, 2026-12-22): a new list
 * joins the ones waiting instead of replacing them, so the list only grows
 * until this, and a refresh writes no more than the room left.
 */
export const MAX_WAITING_SUGGESTIONS = 500;
/** The waiting suggestions' texts a model call is shown, newest first, so it doesn't repeat them. */
export const WAITING_SHOWN = 150;
/** The refusal code of a refresh with no room left (MAX_WAITING_SUGGESTIONS). */
export const LIST_FULL = 'list_full';

/**
 * The texts of the brand's suggestions waiting for a decision, newest first,
 * without ChatGPT Business Hub's (they keep their own 30 days): every one,
 * expired or not, since the list shows them all.
 */
export async function waitingSuggestionTexts(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('suggested_text')
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .neq('source', BUSINESS_HUB_SOURCE)
    .order('generated_at', { ascending: false })
    .limit(MAX_WAITING_SUGGESTIONS);
  if (error) throw error;
  return (data ?? []).map((row) => row.suggested_text);
}

/**
 * How many suggestions a refresh writes on the plan (SUGGESTIONS_PER_REFRESH).
 * A free trial, with a card or without (plan-guard's `trial` and
 * `noCardTrial` marks), gets the full list whatever it tracks: the trial's
 * day-3 e-mail (lifecycle-emails/day-3-first-look.js) shows the 100 ideas
 * (owner, 2026-12-08).
 */
/**
 * The list sizes Find New Prompts offers (owner, 2026-12-22). One the plan's
 * list can't reach is capped to it (suggestionTarget), so a count never asks
 * the model for more than a list without one did.
 */
export const SUGGESTION_COUNTS = [25, 50, 100, 250];

/**
 * The largest list (owner, 2026-12-23): 250, picked by hand, on a plan that
 * tracks LARGE_LIST_MIN_PROMPTS or more (Enterprise) or has no limit. Never
 * the default: a list without a count stays the plan's list.
 */
export const LARGE_SUGGESTION_LIST = 250;
export const LARGE_LIST_MIN_PROMPTS = 1000;

/**
 * Where Find New Prompts writes a list from (owner, 2026-12-22, option A):
 * every source, the catalog alone or the items picked; or one of the brand's
 * data sources alone (owner, 2026-12-24): its visibility gaps, Search Console,
 * Analytics, ChatGPT's fan-out searches or its follow-up questions; or an
 * Ansvisor Prompt Data Set (owner, 2026-12-27).
 */
export const SUGGESTION_SOURCES = [
  'all',
  'catalog',
  'picked',
  'gap',
  'gsc',
  'ga',
  'fanout',
  'follow_up',
  DATA_SET_SOURCE,
];
/** The sources a model writes a list from alone, and the source their rows keep. */
export const DATA_ONLY_SOURCES = { gap: 'gap', gsc: 'gsc', ga: 'ga', follow_up: 'chatgpt' };
/**
 * The brand's topics alone, each prompt with the Google search behind it (a
 * prompt fill's keywords, prompt-fill.js). Not one of Find New Prompts' own.
 */
export const KEYWORDS_SOURCE = 'keywords';
/** ChatGPT's fan-out searches, brought in as ChatGPT searched them (fanout-suggestions.js). */
export const FANOUT_SOURCE = 'fanout';
/** The refusal of a list from one data source when it has nothing to write from. */
export const NO_SOURCE_DATA = 'no_source_data';
/** The refusal of a list from the catalog alone when it has nothing to write from. */
export const NO_CATALOG = 'no_catalog';

export function suggestionTarget(plan) {
  if (plan?.trial === true || plan?.noCardTrial === true) return SUGGESTIONS_PER_REFRESH;
  const max = plan?.limits?.maxPrompts;
  return typeof max === 'number' && max > 0 && max <= SUGGESTIONS_ON_SMALL_PLANS
    ? SUGGESTIONS_ON_SMALL_PLANS
    : SUGGESTIONS_PER_REFRESH;
}

/** A trial's most a time when the person picks a count (owner, 2026-12-28). */
export const TRIAL_COUNT_MAX = 50;

/**
 * The most one list may hold when the person picks a count: 250 on a plan
 * that tracks LARGE_LIST_MIN_PROMPTS or more or has no limit, TRIAL_COUNT_MAX
 * in a trial; else the plan's list (suggestionTarget).
 */
export function suggestionCountMax(plan) {
  if (plan?.trial === true || plan?.noCardTrial === true) return TRIAL_COUNT_MAX;
  const max = plan?.limits?.maxPrompts;
  if (typeof max === 'number' && (max < 0 || max >= LARGE_LIST_MIN_PROMPTS)) {
    return LARGE_SUGGESTION_LIST;
  }
  return suggestionTarget(plan);
}

/**
 * What each part of a refresh leans toward. The parts run side by side and
 * can't see each other's lists, so each asks mostly for one kind of question
 * and works its own share of the brand's data (partOf): together they cover
 * every intent without writing the same prompts.
 */
const PART_FOCUS = [
  'comparisons and alternatives: one option against another, or alternatives to a known choice',
  'best-of and recommendations for a use, a budget or a kind of person',
  'how-to and problem-solving questions',
  'buying decisions: price and value, which type to choose, reviews and trust',
];

/** Part `part` of `parts`' share of a list: every parts-th item, so no two parts get the same one. */
export function partOf(list, part, parts) {
  return parts <= 1 ? list : list.filter((_, i) => i % parts === part);
}

/**
 * The parts' suggestions as one list, in part order, without two of the same
 * prompt (promptKey), up to `target`.
 */
export function mergeParts(parts, target) {
  const seen = new Set();
  const merged = [];
  for (const suggestions of parts) {
    for (const s of suggestions) {
      const key = promptKey(s.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(s);
      if (merged.length >= target) return merged;
    }
  }
  return merged;
}
// Floors for suggestions drawn from the brand's own data, when it has any —
// about two in five from Search Console and one in four from Analytics, and
// a few shopping questions from its catalog (ECOM-003).
const MIN_FROM_SEARCH_CONSOLE = 10;
const MIN_FROM_ANALYTICS = 6;
/** ChatGPT's own follow-up questions (#3530): asked of the model like Search Console's queries. */
const MIN_FROM_FOLLOW_UPS = 3;
/** The brand's visibility gaps (owner, 2026-12-27). */
const MIN_FROM_GAPS = 4;
const MIN_FROM_CATALOG = 5;
/**
 * A store's catalog share of a whole list (owner, 2026-12-22): about one in
 * five, up to four questions a category. Before, each part got its own
 * slice of the categories and asked for at most one per category, so three
 * categories over four parts gave about three catalog questions in 100.
 */
const CATALOG_SHARE = 0.2;
const CATALOG_PER_CATEGORY = 4;

/**
 * How many catalog questions one part asks for: the list's share of
 * `categories` categories, split over `parts`, at least one each.
 */
export function catalogFloor(categories, target, parts) {
  if (categories <= 0) return 0;
  const list = Math.min(Math.round(target * CATALOG_SHARE), categories * CATALOG_PER_CATEGORY);
  return Math.max(1, Math.ceil(list / Math.max(1, parts)));
}
// And a few buyer questions about its top products (AC plan P-8).
const MIN_FROM_PRODUCTS = 3;

const newSuggestionSchema = z.object({
  suggestions: z
    .array(
      z.object({
        text: z
          .string()
          .min(20)
          .max(120)
          .describe('A short, generic search query without any brand names'),
        topic: z
          .string()
          .min(3)
          .max(60)
          .describe(
            'A 2-4 word topic label that groups this prompt (e.g. "EV Range", "Reliability", "Pricing")',
          ),
        reason: z
          .string()
          .min(20)
          .max(220)
          .describe(
            'One sentence explaining why this prompt matters for the brand (gap, trend, competitor coverage)',
          ),
        // No .max() ceiling: the prompt tells the model to calibrate volumes
        // against the brand's real tracked volumes, so on high-volume brands
        // it legitimately estimates six figures — a hard schema cap then
        // rejects the WHOLE batch deterministically ("No object generated"),
        // and retrying can't help. Out-of-range protection is a clamp at the
        // insert site instead.
        estVolume: z.number().int().min(0).describe('Estimated monthly AI search volume (rough)'),
        sourceQuery: z
          .string()
          .max(200)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided Search Console queries: the EXACT original query string, verbatim. Omit for all other suggestions.',
          ),
        sourcePage: z
          .string()
          .max(500)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided Analytics pages: the EXACT landing page path, verbatim. Omit for all other suggestions.',
          ),
        sourceFollowUp: z
          .string()
          .max(300)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided ChatGPT follow-up questions: the EXACT question, verbatim. Omit for all other suggestions.',
          ),
        sourceGap: z
          .string()
          .max(10)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided visibility gaps: the gap\'s key, verbatim (e.g. "G1"). Omit for all other suggestions.',
          ),
        sourceCategory: z
          .string()
          .max(750)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided catalog categories: the EXACT category name, verbatim. Omit for all other suggestions.',
          ),
        sourceProduct: z
          .string()
          .max(1000)
          .optional()
          .describe(
            'ONLY when this suggestion was derived from one of the provided top products: the EXACT product title, verbatim. Omit for all other suggestions.',
          ),
        sourcePair: z
          .string()
          .max(10)
          .optional()
          .describe(
            'ONLY when this suggestion compares one of the provided pairs of products: the pair\'s key, verbatim (e.g. "M1"). Omit for all other suggestions.',
          ),
      }),
    )
    .min(MIN_SUGGESTIONS)
    .max(SUGGESTIONS_PER_CALL),
});

// Relevance (VIS-011), asked for while the org's monthly allowance covers it.
// No bounds, for the same reason as estVolume: toRelevance clamps at the insert.
const ratedSuggestionSchema = z.object({
  suggestions: z
    .array(
      newSuggestionSchema.shape.suggestions.element.extend({
        relevance: z
          .number()
          .describe(
            `How closely this prompt fits what the brand offers and who it serves, 0-${RELEVANCE_SCALE}`,
          ),
      }),
    )
    .min(MIN_SUGGESTIONS)
    .max(SUGGESTIONS_PER_CALL),
});

/**
 * A "balanced" refresh's suggestions (suggestion-funnel-stage.js) also say
 * the funnel stage each was written for.
 */
function withStage(schema) {
  return z.object({
    suggestions: z
      .array(
        schema.shape.suggestions.element.extend({
          stage: z
            .enum(FUNNEL_STAGES)
            .describe('The funnel stage this prompt was written for: learn, compare or choose'),
        }),
      )
      .min(MIN_SUGGESTIONS)
      .max(SUGGESTIONS_PER_CALL),
  });
}
const stagedNewSuggestionSchema = withStage(newSuggestionSchema);
const stagedRatedSuggestionSchema = withStage(ratedSuggestionSchema);

/** A first list's suggestions also name the Google keyword behind each (suggestion-keywords.js). */
function withKeyword(schema) {
  return z.object({
    suggestions: z
      .array(
        schema.shape.suggestions.element.extend({
          keyword: z.string().max(80).optional().describe('The short Google search behind it'),
        }),
      )
      .min(MIN_SUGGESTIONS)
      .max(SUGGESTIONS_PER_CALL),
  });
}

/**
 * The schema a part's answer takes: with relevance when it is rated, a stage
 * when balanced, a keyword on a brand's first list.
 */
function suggestionSchema({ rate, stage, keywords }) {
  const schema =
    stage === 'balanced'
      ? rate
        ? stagedRatedSuggestionSchema
        : stagedNewSuggestionSchema
      : rate
        ? ratedSuggestionSchema
        : newSuggestionSchema;
  return keywords ? withKeyword(schema) : schema;
}

const SUGGESTION_TTL_HOURS = 48;

/** Model calls one part of a refresh may make (withRetry's attempts). */
const REFRESH_ATTEMPTS = 3;

/**
 * Reserves rating for this refresh (VIS-011): its worst case, every retry,
 * against the org's monthly allowance. Null when that doesn't fit or the
 * allowance can't be read: the refresh then leaves relevance out rather than
 * risk the budget.
 */
async function reserveRating(orgId, brandId, modelId, log) {
  try {
    const reservation = await reserveRelevanceAllowance(orgId, {
      brandId,
      modelId,
      costUsd: ratingCostUsd(modelId, {
        suggestions: SUGGESTIONS_PER_CALL,
        attempts: REFRESH_ATTEMPTS,
      }),
    });
    return reservation.unlimited || reservation.id ? reservation : null;
  } catch (err) {
    log.error({ err }, 'suggestion relevance allowance error');
    return null;
  }
}

/**
 * Lowers the reservation to what rating added to the attempts made, failed
 * ones included. A failure is logged, not thrown: the suggestions the user
 * asked for still go out, and the worst case stays charged.
 */
async function settleRating(log, reservation, { modelId, attempts, usage }) {
  if (!reservation.id) return;
  try {
    await settleRelevanceUsage(reservation.id, {
      attempts,
      usage,
      costUsd: ratingCostUsd(modelId, { suggestions: SUGGESTIONS_PER_CALL, attempts }),
    });
  } catch (err) {
    log.error({ err }, 'suggestion relevance usage settle error');
  }
}

/**
 * Writes a refresh's suggestions: the brand's context and data are read once,
 * then `target` suggestions are asked for in parts of SUGGESTIONS_PER_CALL,
 * side by side (generatePart), each with its share of the data and its own
 * lean (PART_FOCUS). A part that fails is left out as long as one wrote a
 * list; with none, the first failure is thrown. `language`, a code the
 * person picked for this refresh, is the one they are written in; without
 * it, the brand's. `stage`, a funnel stage or "balanced" the person picked
 * (suggestion-funnel-stage.js), shapes how they are asked; without it, the
 * parts mix every intent, as before. `keep`: a top-up, whose waiting
 * suggestions stay (no comparison they ask is asked again). `waitingTexts`:
 * the suggestions still waiting, newest first; the model is shown up to
 * WAITING_SHOWN of them so it doesn't write them again.
 */
async function generateSuggestions(
  brandId,
  {
    orgId,
    log,
    target = SUGGESTIONS_PER_REFRESH,
    language,
    stage,
    plan = null,
    keep = false,
    waitingTexts = [],
    source = 'all',
    picks = null,
    keywords = false,
  },
) {
  const ctx = await loadSuggestionContext(brandId);
  // Catalog only, or the items picked (owner, 2026-12-22): the list comes
  // from the catalog alone, with none of the other sources read.
  const catalogOnly = source === 'catalog' || source === 'picked';
  // One data source alone (owner, 2026-12-24): only its candidates are read,
  // and every suggestion is asked to come from them.
  const only = Object.hasOwn(DATA_ONLY_SOURCES, source) ? source : null;
  const plain = source === KEYWORDS_SOURCE;
  const skip = (from) => catalogOnly || plain || (only !== null && only !== from);
  ctx.waitingTexts = waitingTexts.slice(0, WAITING_SHOWN);
  const langName = getLanguageName(language || ctx.brand.language);

  // Real Search Console demand (#648) — [] for brands without GSC, which
  // keeps every prompt block below byte-identical to the pre-GSC behavior.
  const gscCandidates = skip('gsc')
    ? []
    : await getGscSuggestionCandidates(brandId, ctx.brand, ctx.existingPromptTexts);

  // The brand's own analytics (#705) — [] without a mapped GA4 property or
  // synced traffic, which keeps every prompt block below unchanged for
  // brands that have neither.
  // Picked items: their pages (a site's), else none; their catalog items below.
  const picked = source === 'picked' ? await pickedCandidates(brandId, picks ?? {}) : null;
  const gaCandidates = picked
    ? picked.pages
    : skip('ga')
      ? []
      : await getGaSuggestionCandidates(brandId, ctx.existingPromptTexts);

  // The follow-up questions ChatGPT suggested after the brand's answers
  // (#3530), read from stored answers — [] without any, which keeps every
  // prompt block below unchanged.
  // From the follow-ups alone, twice as many as the list asks for: some only
  // make sense inside their conversation or repeat each other, and are skipped.
  // None a suggestion was already written from.
  const followUpCandidates = skip('follow_up')
    ? []
    : await getFollowUpSuggestionCandidates(brandId, ctx.existingPromptTexts, {
        used: keep ? ['added', 'new'] : ['added'],
        ...(only === 'follow_up' ? { limit: target * FOLLOW_UPS_READ } : {}),
      });

  // The tracked prompts whose answers name competitors and not the brand
  // (00739), read from stored answers — [] without any, like the others.
  const gapCandidates = skip('gap')
    ? []
    : await getGapSuggestionCandidates(brandId, only === 'gap' ? { limit: MAX_GAPS } : {});

  // What the brand sells (ECOM-003): its catalog's categories and price bands
  // — [] without a catalog, which keeps every prompt block below unchanged.
  // Its focus categories first, then the others in turn (scale PR 24), as
  // many as the plan takes.
  // Its top products (AC plan P-8) ride in the same call: best-selling or
  // most shown on AI shopping cards, none a prompt of the brand already names.
  const trackedTexts = await brandPromptTexts(brandId, log);
  const [catalogCandidates, productCandidates] = picked
    ? [picked.categories, picked.products]
    : only || plain
      ? [[], []]
      : await Promise.all([
          getCatalogSuggestionCandidates(brandId, { plan }),
          getCatalogProductCandidates(brandId, { trackedTexts, waiting: keep }),
        ]);
  if (
    catalogOnly &&
    catalogCandidates.length === 0 &&
    productCandidates.length === 0 &&
    gaCandidates.length === 0
  ) {
    throw Object.assign(new Error('There is nothing in the catalog to write suggestions from.'), {
      status: 409,
      code: NO_CATALOG,
    });
  }

  // One data source alone: as many suggestions as it has candidates, at most
  // the list's size; none, and nothing is asked of the model.
  // A gap gives several, each asking its need another way.
  const onlyCount =
    only === 'gap'
      ? gapCandidates.length * SUGGESTIONS_PER_GAP
      : only === 'gsc'
        ? gscCandidates.length
        : only === 'ga'
          ? gaCandidates.length
          : followUpCandidates.length;
  if (only && onlyCount === 0) {
    throw Object.assign(new Error('That source has nothing to write suggestions from yet.'), {
      status: 409,
      code: NO_SOURCE_DATA,
    });
  }
  const listTarget = only ? Math.min(target, onlyCount) : target;

  // Two of those products, one category, compared (scale PR 23).
  const pairCandidates = productCandidates.pairs ?? [];

  // An online store, by its site type or its catalog, also gets questions
  // where the answer picks a store (setup-buying-questions.js).
  // Not in a list from the catalog alone: those name no category or product.
  const store =
    !catalogOnly &&
    !only &&
    (ctx.brand?.site_type === 'ecommerce' ||
      catalogCandidates.length > 0 ||
      productCandidates.length > 0);

  const promptModel = process.env.PROMPT_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';
  const aiModel = resolveModel(promptModel);
  // From the follow-ups alone, a part more for every four: what one part
  // writes, another may have too, or the brand may already track.
  const asked =
    only === 'follow_up' ? Math.min(onlyCount, Math.ceil(listTarget * 1.25)) : listTarget;
  const parts = Math.max(1, Math.ceil(asked / SUGGESTIONS_PER_CALL));
  const results = await Promise.allSettled(
    Array.from({ length: parts }, (_, part) =>
      generatePart({
        brandId,
        orgId,
        log,
        ctx,
        langName,
        promptModel,
        aiModel,
        part,
        parts,
        stage,
        store,
        gscCandidates: partOf(gscCandidates, part, parts),
        // Picked pages: every part sees all of them, as picked catalog items.
        gaCandidates: picked ? gaCandidates : partOf(gaCandidates, part, parts),
        followUpCandidates: partOf(followUpCandidates, part, parts),
        gapCandidates: partOf(gapCandidates, part, parts),
        // Every part sees every category, each leaning its own way (PART_FOCUS),
        // and asks its share of the list's catalog questions.
        catalogCandidates,
        catalogAtLeast: catalogFloor(catalogCandidates.length, target, parts),
        // From the catalog alone, every part sees every product too.
        productCandidates: catalogOnly ? productCandidates : partOf(productCandidates, part, parts),
        pairCandidates: partOf(pairCandidates, part, parts),
        catalogOnly,
        only,
        keywords,
      }),
    ),
  );
  const written = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.filter((r) => r.status === 'rejected');
  if (written.length === 0) throw failed[0].reason;
  if (failed.length) {
    log.warn(
      { err: failed[0].reason, failed: failed.length, parts },
      'prompt-suggestions refresh: some parts failed',
    );
  }
  return {
    suggestions: mergeParts(written, asked),
    gscCandidates,
    gaCandidates,
    followUpCandidates,
    gapCandidates,
    catalogCandidates,
    productCandidates,
    pairCandidates,
    trackedTexts,
    brand: ctx.brand,
  };
}

/** What a list from one data source alone is written from, and the field each suggestion names it by. */
const ONLY_FROM = {
  gap: { list: "the brand's visibility gaps listed below", field: 'sourceGap' },
  gsc: { list: 'the Google Search Console queries listed below', field: 'sourceQuery' },
  ga: { list: "the brand's Google Analytics pages listed below", field: 'sourcePage' },
  follow_up: {
    list: 'the follow-up questions ChatGPT suggested, listed below',
    field: 'sourceFollowUp',
  },
};

/**
 * One part of a refresh (generateSuggestions): one model call, retried, for
 * up to SUGGESTIONS_PER_CALL suggestions from its share of the brand's data.
 * Relevance is reserved and settled per part.
 */
async function generatePart({
  brandId,
  orgId,
  log,
  ctx,
  langName,
  promptModel,
  aiModel,
  part,
  parts,
  stage,
  store = false,
  gscCandidates,
  gaCandidates,
  followUpCandidates = [],
  gapCandidates = [],
  catalogCandidates,
  catalogAtLeast = Math.min(MIN_FROM_CATALOG, catalogCandidates.length),
  productCandidates,
  pairCandidates = [],
  catalogOnly = false,
  only = null,
  keywords = false,
}) {
  const reservation = await reserveRating(orgId, brandId, promptModel, log);
  const rate = reservation !== null;

  // A store has its own rule (storeChoiceRule); a list from one source keeps to what it lists.
  const fit =
    store || only || catalogOnly ? '' : businessQuestionsRule({ stages: ruleStages(stage) });

  const system = `You are an AEO (Answer Engine Optimization) strategist. You suggest NEW search prompts a brand should track in AI engines (ChatGPT, Perplexity, Gemini, Claude).

RULES:
- Suggest ${SUGGESTIONS_PER_CALL} prompts that are NOT already tracked by this brand.
${promptYearRule()}
- Every suggestion must be distinct: no two may be rephrasings of the same question.
- Each prompt: 30-100 chars, generic, no brand names, written in ${langName}.
- Group each prompt under a short topic label (2-4 words). Reuse existing topic labels when they fit; otherwise create a clean new one.
- Write each new topic label and each reason in ${langName} too, like the prompt, even though these instructions are in English. Reuse an existing topic label as it is written.
- Pick prompts where the brand could realistically appear AND where its competitors are already getting cited.
- Volume bias: prioritize prompt ideas that resemble (in topic and intent) the HIGH-volume prompts already tracked. Avoid suggesting prompts close in topic to LOW-volume ones unless there is a strong competitor gap.
- estVolume must be a realistic monthly AI search volume; calibrate it against the volume samples shown — do not output flat round numbers like 1000 for everything.
- Reasons must be concrete: cite the gap, the trend, or the competitor activity. Avoid generic platitudes.${
    rate
      ? `
- relevance: a whole number 0-${RELEVANCE_SCALE}. ${RELEVANCE_SCALE} = the brand's core offering, 6 = adjacent but a realistic fit, below 6 = off its business. Be strict.`
      : ''
  }${keywords ? `\n${keywordRule(langName)}` : ''}
${
  stage
    ? stageRule(stage)
    : '- Diversity: mix comparison, how-to, best-of, recommendation, and problem-solving intents.'
}${
    parts > 1
      ? `
${
  stage
    ? stagePartLine(stage, part, parts)
    : `- This is part ${part + 1} of ${parts} of one list, written side by side. Most of this part's prompts are ${PART_FOCUS[part % PART_FOCUS.length]}; the other parts cover the other kinds.`
}`
      : ''
  }${
    gscCandidates.length
      ? `
- REAL SEARCH DEMAND: a list of actual Google Search Console queries for this brand is provided — proven demand the brand does not track yet. Derive at least ${Math.min(MIN_FROM_SEARCH_CONSOLE, gscCandidates.length)} suggestions from those queries: rephrase each raw query as a natural question a user would ask an AI assistant, preserving its ${stage ? 'subject exactly, asked for the funnel stage' : 'intent exactly'} (never invent a different topic). For each such suggestion set sourceQuery to the EXACT original query string, verbatim. Never set sourceQuery on suggestions that did not come from that list.`
      : ''
  }${
    gaCandidates.length
      ? `
- THE BRAND'S OWN ANALYTICS: a list of pages from this brand's Google Analytics is provided, each with what the page itself says it is about. Derive at least ${Math.min(MIN_FROM_ANALYTICS, gaCandidates.length)} suggestions from those pages. Write the prompt at the level of the need the page serves, NOT the page's product name or URL — a model number nobody types into an AI assistant becomes the category question that leads to it ("best noise-cancelling headphones", not "ANS-2400 Pro Black"). For each such suggestion set sourcePage to the EXACT landing page path, verbatim. Never set sourcePage on suggestions that did not come from that list, and never set both sourceQuery and sourcePage on the same suggestion.`
      : ''
  }${
    followUpCandidates.length
      ? `
- CHATGPT'S FOLLOW-UP QUESTIONS: a list of the follow-up questions ChatGPT itself suggested to people after answering this brand's tracked prompts is provided, each with how many answers suggested it. Derive at least ${Math.min(MIN_FROM_FOLLOW_UPS, followUpCandidates.length)} suggestions from those questions: write each as a standalone question a person would ask an AI assistant, keeping its subject exactly. ChatGPT often words them as offers ("Would you like me to compare…?", "Want a checklist for…?"): ask the underlying question instead ("How do … compare?"). Skip one that only makes sense inside its conversation. For each such suggestion set sourceFollowUp to the EXACT question as listed, verbatim. Never set sourceFollowUp on suggestions that did not come from that list, and never set it together with sourceQuery or sourcePage.`
      : ''
  }${
    gapCandidates.length
      ? `
- VISIBILITY GAPS: tracked prompts whose AI answers name this brand's competitors and rarely or never the brand are provided, each keyed G1, G2…. Derive at least ${Math.min(MIN_FROM_GAPS, gapCandidates.length)} suggestions from those gaps: never the tracked prompt again nor a rephrasing of it, but a neighbouring question the same buyer asks, such as for another use, budget or kind of person, or one option against another. Stay on what the brand itself offers, as its description says: skip a gap that has drifted from its business. For each such suggestion set sourceGap to the gap's key, verbatim, and never write the key in its reason. Never set sourceGap on suggestions that did not come from that list, and never set it together with another source field.`
      : ''
  }${
    only
      ? `
- ONLY FROM WHAT IS LISTED: the person asked for suggestions from ${ONLY_FROM[only].list} alone, and nothing else. Write ${only === 'gap' ? `up to ${SUGGESTIONS_PER_GAP} suggestions for each gap listed, each asking its need a different way` : `one suggestion for each item listed${only === 'follow_up' ? `, leaving out the ones to skip and any that ask what another already asks, until you have ${SUGGESTIONS_PER_CALL} or the list ends` : ''}`}, in the list's order, and no others; set ${ONLY_FROM[only].field} on each.`
      : ''
  }${fit ? `\n${fit}` : ''}${storeChoiceRule({ store, brandName: ctx.brand?.name ?? '' })}${
    catalogOnly
      ? `
- ONLY FROM WHAT IS LISTED: the person asked for suggestions from the catalog categories, products or site pages listed below, and nothing else. Every suggestion must come from one of them: set sourceCategory, sourceProduct or sourcePage on each, spread over all of them, several from each where they allow.`
      : ''
  }${
    catalogCandidates.length
      ? `
- WHAT THE BRAND SELLS: a list of its product catalog's categories is provided, each with how many products it sells and their price band. Derive at least ${catalogAtLeast} shopping suggestions from those categories, spread over all of them; a category may give several, each a different question: the questions a shopper asks an AI assistant before buying in the category — best-of, under a budget (use the category's price band and currency, written as a shopper writes it; when a category lists several shoppers' budgets, ask a separate budget question at each of them, e.g. "best phones under 50,000 TL" and "which phone should I buy for 100,000 TL"), for a use or a person, or which type to choose. Use the category's own words, not the brand's or a product's name. For each such suggestion set sourceCategory to the EXACT category name, verbatim. Never set sourceCategory on suggestions that did not come from that list, and never set it together with sourceQuery or sourcePage.${
          catalogCandidates.some((c) => c.slot === 'focus')
            ? ' Categories marked [focus] are the ones the brand put first: derive at least one suggestion from each of them before the others.'
            : ''
        }`
      : ''
  }${
    productCandidates.length
      ? `
- THE BRAND'S TOP PRODUCTS: a list of its best-selling products, or those AI shopping answers show most, is provided, each with its type and category. Derive at least ${Math.min(MIN_FROM_PRODUCTS, productCandidates.length)} buyer suggestions from those products: what a shopper asks an AI assistant before buying a product like it — the best product of its type for a use or a person ("best {product type} for {use}"), or, when shoppers know it by its model name, how it compares with a named rival ("{product} vs {rival product}"). Never use the brand's own name. For each such suggestion set sourceProduct to the EXACT product title as listed, verbatim. Never set sourceProduct on suggestions that did not come from that list, and never set it together with sourceQuery, sourcePage or sourceCategory.`
      : ''
  }${
    pairCandidates.length
      ? `
- MODEL COMPARISONS: pairs of the brand's own top products are provided, each pair from one category and keyed M1, M2…; both sell, or both show on AI shopping cards. Write one suggestion for each pair: the head-to-head question a shopper asks an AI assistant when choosing between the two, such as "{product A} or {product B}?" or "{product A} vs {product B}: which is better for {use}?". Name both products as shoppers know them, by their model names, without the brand's own name. For each such suggestion set sourcePair to the pair's key, verbatim (e.g. "M1"), and never set it together with sourceQuery, sourcePage, sourceCategory or sourceProduct.`
      : ''
  }${promptRulesSection(ctx.promptRules)}`;

  const v = ctx.volume;
  const volumeBlock =
    v && v.coveredCount > 0
      ? `Volume signal (from prompt_volumes for tracked prompts):
- Coverage: ${v.coveredCount}/${v.totalPrompts} tracked prompts have estimated AI volume
- Average AI volume: ~${v.avg.toLocaleString('en-US')}/mo
- Highest tracked: ~${v.max.toLocaleString('en-US')}/mo
- Top-volume tracked prompts (for topic/intent inspiration, do NOT duplicate):
${v.topByVolume.map((p) => `  • [~${p.volume.toLocaleString('en-US')}/mo${p.intent ? `, ${p.intent}` : ''}] ${p.text}`).join('\n')}
- Lowest-volume tracked prompts (avoid suggesting similar ones):
${v.bottomByVolume.map((p) => `  • [~${p.volume.toLocaleString('en-US')}/mo${p.intent ? `, ${p.intent}` : ''}] ${p.text}`).join('\n')}`
      : 'Volume signal: no AI volume data analyzed yet for tracked prompts.';

  const userPrompt = `Brand: ${ctx.brand.name}
Description: ${ctx.brand.description || '(none)'}

Existing tracked prompts (DO NOT duplicate these):
${ctx.existingPromptTexts.length ? ctx.existingPromptTexts.map((p, i) => `${i + 1}. ${p}`).join('\n') : '(none yet)'}
${
  ctx.waitingTexts?.length
    ? `
Suggestions already waiting for this brand's decision (DO NOT repeat or rephrase these):
${ctx.waitingTexts.map((p, i) => `${i + 1}. ${p}`).join('\n')}
`
    : ''
}
Existing topics for this brand (prefer reusing):
${ctx.existingTopicNames.length ? ctx.existingTopicNames.join(', ') : '(none)'}

Top competitors currently cited in this brand's tracked AI responses:
${ctx.topCompetitors.length ? ctx.topCompetitors.join(', ') : '(no data yet)'}

${volumeBlock}${
    gscCandidates.length
      ? `

Real Google Search Console queries for this brand (last 28 days, NOT tracked yet — proven demand):
${gscCandidates
  .map(
    (c) =>
      `  • "${c.query}" — ${c.impressions.toLocaleString('en-US')} impressions, ${c.clicks.toLocaleString('en-US')} clicks${c.avgPosition != null ? `, avg position ${c.avgPosition}` : ''}`,
  )
  .join('\n')}`
      : ''
  }${
    gaCandidates.length
      ? `

${gaCandidates.some((c) => c.sessions > 0 || c.aiSessions > 0) ? "Pages from this brand's own Google Analytics (last 28 days, none covered by a tracked prompt)" : "Pages of this brand's own site"}:
${gaCandidates
  .map((c) => {
    if (c.kind === 'picked') {
      const visits =
        c.sessions > 0
          ? `; ${c.sessions.toLocaleString('en-US')} sessions${c.aiSessions > 0 ? `, ${c.aiSessions.toLocaleString('en-US')} AI-referred` : ''}`
          : '';
      return c.pageText
        ? `  • ${c.landingPage} — picked by the person${visits}\n    the page says: ${c.pageText.slice(0, 300)}`
        : `  • ${c.landingPage} — picked by the person${visits} (the page wasn't read: infer the need it serves from its path)`;
    }
    const evidence =
      c.kind === 'revenue_blind_spot'
        ? `#${c.rank} by ${c.revenue > 0 ? 'revenue' : 'conversions'} (${c.revenue > 0 ? `${c.revenue.toLocaleString('en-US')} revenue, ` : ''}${c.transactions || c.keyEvents} conversions, ${c.sessions.toLocaleString('en-US')} sessions)`
        : `${c.aiSessions.toLocaleString('en-US')} AI-referred sessions${c.aiPlatforms.length ? ` from ${c.aiPlatforms.join(', ')}` : ''}`;
    return `  • ${c.landingPage} — ${evidence}\n    the page says: ${c.pageText.slice(0, 300)}`;
  })
  .join('\n')}`
      : ''
  }${
    followUpCandidates.length
      ? `

Follow-up questions ChatGPT suggested after this brand's tracked answers (last 30 days, none tracked yet):
${followUpCandidates.map((c) => `  • "${c.question}" — after ${c.answers.toLocaleString('en-US')} answers`).join('\n')}`
      : ''
  }${
    gapCandidates.length
      ? `

Visibility gaps (tracked prompts, last 14 days of AI answers):
${gapCandidates
  .map(
    (c) =>
      `  • ${c.key}: "${c.prompt}" — competitors named in ${c.rivalAnswers} of ${c.answers} answers${c.rivals.length ? ` (${c.rivals.join(', ')})` : ''}, the brand in ${c.brandAnswers}`,
  )
  .join('\n')}`
      : ''
  }

${
  catalogCandidates.length
    ? `

The brand's product catalog categories (live products, price band):
${catalogCandidates
  .map(
    (c) =>
      `  • "${c.category}"${c.slot === 'focus' ? ' [focus]' : ''} — ${c.products.toLocaleString('en-US')} products${c.currency ? `, ${c.priceLow}–${c.priceHigh} ${c.currency} (most under ${c.priceUnder} ${c.currency})${c.priceTiers?.length > 1 ? `; shoppers' budgets: ${c.priceTiers.map((t) => t.toLocaleString('en-US')).join(', ')} ${c.currency}` : ''}` : ''}`,
  )
  .join('\n')}`
    : ''
}${
    productCandidates.length
      ? `

The brand's top products (in stock; best-selling or most shown on AI shopping cards, last 30 days), by category:
${productCandidates
  .slice()
  .sort((a, b) => (a.category ?? '~').localeCompare(b.category ?? '~'))
  .map((p) => {
    const evidence = [
      p.cardPrompts > 0 ? `shown on shopping cards for ${p.cardPrompts} tracked prompts` : null,
      p.orders > 0 ? `${p.orders.toLocaleString('en-US')} orders` : null,
      p.aiVisits > 0 ? `${p.aiVisits.toLocaleString('en-US')} AI visits` : null,
    ].filter(Boolean);
    return `  • "${p.product}"${p.category ? ` — in "${p.category}"` : ''}${p.productType ? `, type: ${p.productType}` : ''}${evidence.length ? `; ${evidence.join(', ')}` : ''}`;
  })
  .join('\n')}`
      : ''
  }${
    pairCandidates.length
      ? `

Pairs of the brand's top products to compare (each from one category):
${pairCandidates
  .map((pair) => {
    const [a, b] = pair.products;
    const evidence =
      pair.basis === 'orders'
        ? `both sell (${a.orders.toLocaleString('en-US')} and ${b.orders.toLocaleString('en-US')} orders)`
        : `both shown on AI shopping cards (for ${a.cardPrompts} and ${b.cardPrompts} tracked prompts)`;
    return `  • ${pair.key}: "${a.product}" vs "${b.product}" — in "${pair.category}"${a.productType ? `, type: ${a.productType}` : ''}; ${evidence}`;
  })
  .join('\n')}`
      : ''
  }

Suggest the next ${SUGGESTIONS_PER_CALL} prompts this brand should start tracking, with topic, reason and a calibrated monthly AI search volume (estVolume).`;

  // #379 pattern — bounded retry: generateObject throws "No object generated:
  // response did not match schema" when the model misses a constraint (short
  // reason, <6 items, non-integer estVolume, …); a fresh sample usually
  // passes, so one miss must not fail the whole refresh.
  let attempts = 0;
  let usage;
  try {
    const { object, usage: callUsage } = await withRetry(
      () => {
        attempts += 1;
        return generateObject({
          model: aiModel,
          schema: suggestionSchema({ rate, stage, keywords }),
          system,
          prompt: userPrompt,
        });
      },
      { attempts: REFRESH_ATTEMPTS, baseDelayMs: 500, label: 'suggestion-refresh' },
    );
    usage = callUsage;
    noteWritingCall(promptModel, callUsage);
    return object.suggestions.map((s) => ({ ...s, text: withoutYear(s.text) }));
  } finally {
    if (rate) await settleRating(log, reservation, { modelId: promptModel, attempts, usage });
  }
}

/**
 * A comparison's evidence, in the shape of a product's (its first product)
 * with the product it is compared with (`pairWith`), so a list that knows
 * only products still names the first, and a prompt accepted from it keeps
 * both (prompts.source_data's product_ids).
 */
export function pairSourceData(pair) {
  const [a, b] = pair.products;
  return {
    product: a.product,
    productId: a.productId,
    productType: a.productType ?? null,
    category: pair.category ?? null,
    categoryId: pair.categoryId ?? null,
    cardPrompts: a.cardPrompts,
    orders: a.orders,
    pairWith: {
      product: b.product,
      productId: b.productId,
      cardPrompts: b.cardPrompts,
      orders: b.orders,
    },
    basis: pair.basis,
  };
}

/** A topic's name as two are compared: case and spacing aside. */
const topicKey = (name) =>
  String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Topics read to find the one a suggestion names. */
const BRAND_TOPICS_READ = 1000;

/**
 * The brand's topics' ids by name (topicKey), paused ones too. Read only: a
 * suggestion naming none of them keeps its topic name alone, and that topic
 * is made only when one of its prompts is added or its opportunity is sent
 * to the Action Center. Making every topic a list named left brands with
 * empty topics for suggestions nobody added. A failed read: no ids.
 */
async function brandTopicIds(brandId, log) {
  const { data, error } = await supabaseAdmin
    .from('topics')
    .select('id, name')
    .eq('brand_id', brandId)
    .limit(BRAND_TOPICS_READ);
  if (error) {
    log.warn({ err: error }, 'prompt-suggestions refresh: topics not read');
    return new Map();
  }
  const ids = new Map();
  for (const topic of data ?? []) {
    const key = topicKey(topic.name);
    if (key && !ids.has(key)) ids.set(key, topic.id);
  }
  return ids;
}

/**
 * Puts a refreshed batch in place of the brand's undecided suggestions
 * (status 'new'), in the batch's order. The new rows go in first and the old
 * ones are removed only then: a failed insert (a database without 00362
 * turning down source 'catalog', say) leaves the list as it was rather than
 * empty. A text the old batch already has is refreshed in its row, since a
 * brand keeps one undecided suggestion per text
 * (idx_prompt_suggestions_brand_text_active).
 *
 * Suggestions from ChatGPT Business Hub's topics (00527) stay their 30 days:
 * a refresh never removes or rewrites one, a refreshed text one of them has
 * is left out, and they are listed after the batch. One past its 30 days
 * goes with the old batch. A keyword import's suggestions (#3645) are kept
 * the same way, for their import's 30 days.
 *
 * `keep`: a top-up (suggestion-top-up.js). The old batch stays, listed
 * after the new rows; a text it has is still refreshed in its row.
 */
async function replaceNewSuggestions(brandId, generated, log, { keep = false } = {}) {
  const { data: current, error: currentError } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('*')
    .eq('brand_id', brandId)
    .eq('status', 'new');
  if (currentError) throw currentError;
  const textKey = (text) => text.toLowerCase();
  const now = Date.now();
  const isKept = (row) => isLiveBusinessHubRow(row, now) || isLiveKeywordImportRow(row, now);
  const kept = (current ?? []).filter(isKept);
  const keptTexts = new Set(kept.map((row) => textKey(row.suggested_text)));
  const replaceable = (current ?? []).filter((row) => !isKept(row));
  const rows = generated.filter((row) => !keptTexts.has(textKey(row.suggested_text)));
  const currentByText = new Map(replaceable.map((row) => [textKey(row.suggested_text), row]));

  const fresh = rows.filter((row) => !currentByText.has(textKey(row.suggested_text)));
  let inserted = [];
  if (fresh.length) {
    const { data, error } = await supabaseAdmin.from('prompt_suggestions').insert(fresh).select();
    if (error) throw error;
    inserted = data ?? [];
  }
  const byText = new Map(inserted.map((row) => [textKey(row.suggested_text), row]));

  // A repeated text takes the new reason, volume and expiry; its old row
  // stays as it was if that update fails, and is left out once decided.
  const generatedAt = new Date().toISOString();
  for (const row of rows) {
    const old = currentByText.get(textKey(row.suggested_text));
    if (!old || byText.has(textKey(row.suggested_text))) continue;
    const { data, error } = await supabaseAdmin
      .from('prompt_suggestions')
      .update({ ...row, generated_at: generatedAt })
      .eq('id', old.id)
      .eq('status', 'new')
      .select()
      .maybeSingle();
    if (error) log.warn({ err: error, id: old.id }, 'prompt-suggestions refresh: kept an old row');
    const refreshed = error ? old : data;
    if (refreshed) byText.set(textKey(row.suggested_text), refreshed);
  }

  // Only then the rest of the old batch goes; one decided meanwhile stays.
  const refreshed = new Set([...byText.values()].map((row) => row.id));
  const rest = replaceable.filter((row) => !refreshed.has(row.id));
  // A top-up or an added list keeps the old batch, all but Business Hub
  // suggestions past their 30 days.
  const stale = (keep ? rest.filter((row) => isExpiredBusinessHubRow(row, now)) : rest).map(
    (row) => row.id,
  );
  if (stale.length) {
    const { error } = await supabaseAdmin
      .from('prompt_suggestions')
      .delete()
      .in('id', stale)
      .eq('status', 'new');
    if (error) log.warn({ err: error }, 'prompt-suggestions refresh: old batch not removed');
  }

  const staleIds = new Set(stale);
  return [
    ...new Set(rows.map((row) => byText.get(textKey(row.suggested_text))).filter(Boolean)),
    ...(keep ? rest.filter((row) => !staleIds.has(row.id)) : []),
    ...kept,
  ];
}

/**
 * A list of ChatGPT's fan-out searches, as ChatGPT searched them (owner,
 * 2026-12-24): the `target` most searched, none a tracked prompt covers or a
 * waiting suggestion repeats, each under the topic of the prompts it ran for.
 * No model call, but for the check of the brand's own rules when it has some
 * (00764). Throws 409 `no_source_data` when there is none to bring in.
 */
async function writeFanoutSuggestions(brandId, { log, target, waitingTexts, keep }) {
  // Every tracked prompt, so a brand tracking thousands gets none repeated.
  const trackedTexts = await allBrandPromptTexts(brandId);
  const rules = await readPromptRules(brandId);
  const found = await getFanoutSuggestionCandidates(brandId, {
    trackedTexts,
    waitingTexts,
    // With rules, some more are read, for the ones the rules leave out.
    limit: rules.length ? target * 2 : target,
  });
  const candidates = (await keepByPromptRules(found, rules, { textOf: (c) => c.query, log })).slice(
    0,
    target,
  );
  if (candidates.length === 0) {
    throw Object.assign(new Error('ChatGPT has run no new searches for your prompts yet.'), {
      status: 409,
      code: NO_SOURCE_DATA,
    });
  }
  const own = await brandPromptsById(
    brandId,
    candidates.flatMap((c) => c.promptIds),
  );
  const expiresAt = new Date(Date.now() + SUGGESTION_TTL_HOURS * 60 * 60 * 1000).toISOString();
  return replaceNewSuggestions(
    brandId,
    fanoutSuggestionRows(brandId, candidates, own, expiresAt),
    log,
    { keep },
  );
}

/**
 * A list from an Ansvisor Prompt Data Set (00740): the prompts of the
 * industry's published set that fit the brand (data-set-suggestions.js), each
 * with the Google searches it was written from. `industry`: the one picked in
 * the menu, else the brand's. Throws 409 `no_source_data` when none fits.
 */
async function writeDataSetSuggestions(
  brandId,
  { log, target, language, stage, industry, waitingTexts, keep },
) {
  const [ctx, trackedTexts, topicIds, { data: brand, error }] = await Promise.all([
    loadSuggestionContext(brandId),
    allBrandPromptTexts(brandId),
    brandTopicIds(brandId, log),
    supabaseAdmin.from('brands').select('industry').eq('id', brandId).single(),
  ]);
  if (error) throw error;
  const from = industry || brand.industry;
  const chosen = from
    ? await chooseFromDataSet({
        ctx,
        industry: from,
        language: language || ctx.brand.language || 'en',
        stage,
        count: target,
        takenTexts: [...trackedTexts, ...waitingTexts],
        log,
      })
    : [];
  if (chosen.length === 0) {
    throw Object.assign(new Error('No new prompt in this data set fits your brand.'), {
      status: 409,
      code: NO_SOURCE_DATA,
    });
  }
  const expiresAt = new Date(Date.now() + SUGGESTION_TTL_HOURS * 60 * 60 * 1000).toISOString();
  const rows = chosen.map(({ prompt, text, topic }) => ({
    brand_id: brandId,
    // A set written before the rule may hold one with a year.
    suggested_text: withoutYear(text),
    topic_name: topic || prompt.topic,
    topic_id: topicIds.get(topicKey(topic || prompt.topic)) ?? null,
    reason: null,
    est_volume: prompt.volume ?? null,
    source: DATA_SET_SOURCE,
    source_data: dataSetSourceData(prompt, from),
    funnel_stage: prompt.stage,
    status: 'new',
    expires_at: expiresAt,
  }));
  return replaceNewSuggestions(brandId, rows, log, { keep });
}

/**
 * Generates a fresh batch of prompt suggestions for the brand and puts it in
 * place of its undecided ones (replaceNewSuggestions), or, with `append`,
 * on top of them. Shared by the Prompts page's Find New Prompts
 * (routes/prompts.js) and the nightly run (auto-prompt-suggestions.js).
 *
 * @param {string} brandId
 * @param {{ orgId: string, log: import('pino').Logger, plan?: object, language?: string, stage?: string }} opts
 *   `plan`: the organization's, when the caller has it; else it is read.
 *   `language`: the code the suggestions are written in; else the brand's.
 *   `stage`: the funnel stage they are written for, or "balanced"
 *   (suggestion-funnel-stage.js); each row then keeps its stage. Without
 *   it, as before: no stage asked, none kept.
 *   `keeping`: a top-up (suggestion-top-up.js), the undecided suggestions
 *   the brand has. They all stay, and the batch writes only the rest of
 *   the plan's list.
 *   `append`: a new list joins the undecided ones (owner, 2026-12-22): they
 *   all stay, below it, and the batch is the plan's list, up to the room
 *   MAX_WAITING_SUGGESTIONS leaves. With no room, it throws 409 `list_full`
 *   before anything is generated.
 *   `count`: how many the person asked for (SUGGESTION_COUNTS), up to
 *   suggestionCountMax (250 on Enterprise); else the plan's list.
 *   `source`: where the list comes from (SUGGESTION_SOURCES): every source
 *   ('all', the default), the catalog alone ('catalog'), or the categories
 *   and products in `picks` ('picked': { categoryIds, productIds }). From
 *   the catalog, it throws 409 `no_catalog` when there is nothing to write
 *   from, before any model call. One data source alone ('gap', 'gsc', 'ga',
 *   'follow_up', DATA_ONLY_SOURCES): only its candidates, one suggestion
 *   each (SUGGESTIONS_PER_GAP for a gap) up to the list's size; 'fanout': ChatGPT's searches as it ran them,
 *   with no model call (writeFanoutSuggestions); 'data_set': the prompts of
 *   `industry`'s data set that fit the brand (writeDataSetSuggestions). Each
 *   throws 409 `no_source_data` when its source has nothing.
 * @returns {Promise<object[]>} the brand's undecided suggestions now
 */
export async function refreshBrandSuggestions(
  brandId,
  { orgId, log, plan, language, stage, keeping, append = false, count, source, picks, industry },
) {
  // The organization's plan sets the list's size; unread, the full list.
  const orgPlan = plan ?? (await getOrgPlan(orgId).catch(() => null));
  const planList = suggestionTarget(orgPlan);
  const fullList =
    typeof count === 'number' && count > 0
      ? Math.min(count, suggestionCountMax(orgPlan))
      : planList;
  const waitingTexts = append ? await waitingSuggestionTexts(brandId) : [];
  const room = MAX_WAITING_SUGGESTIONS - waitingTexts.length;
  if (append && room <= 0) {
    throw Object.assign(
      new Error(
        `The list holds ${MAX_WAITING_SUGGESTIONS} suggestions: dismiss or track some first.`,
      ),
      { status: 409, code: LIST_FULL },
    );
  }
  const keep = append || typeof keeping === 'number';
  const target = append
    ? Math.min(fullList, room)
    : keep
      ? Math.max(1, fullList - keeping)
      : fullList;
  if (source === FANOUT_SOURCE) {
    return writeFanoutSuggestions(brandId, { log, target, waitingTexts, keep });
  }
  if (source === DATA_SET_SOURCE) {
    return writeDataSetSuggestions(brandId, {
      log,
      target,
      language,
      stage,
      industry,
      waitingTexts,
      keep,
    });
  }
  // The brand's first list also names the Google searches behind its prompts.
  // So does a list written from keywords.
  const keywords =
    source === KEYWORDS_SOURCE ? isDataForSeoConfigured() : await namesKeywords(brandId);
  const {
    suggestions,
    brand,
    gscCandidates,
    gaCandidates,
    followUpCandidates,
    gapCandidates,
    catalogCandidates,
    productCandidates,
    pairCandidates,
    trackedTexts,
  } = await generateSuggestions(brandId, {
    orgId,
    log,
    target,
    language,
    stage,
    plan: orgPlan,
    keep,
    waitingTexts,
    source,
    picks,
    keywords,
  });

  const expiresAt = new Date(Date.now() + SUGGESTION_TTL_HOURS * 60 * 60 * 1000).toISOString();

  // Provenance: a suggestion is 'gsc' only when its sourceQuery matches a
  // provided candidate — a hallucinated sourceQuery degrades to a plain
  // 'llm' row instead of carrying fabricated metrics. Matching is
  // case/whitespace-normalized so a cosmetic LLM rewrite doesn't silently
  // drop real provenance.
  const normalizeQuery = (q) => q.trim().toLowerCase();
  const candidateByQuery = new Map(gscCandidates.map((c) => [normalizeQuery(c.query), c]));
  const candidateByPage = new Map(gaCandidates.map((c) => [normalizeQuery(c.landingPage), c]));
  const candidateByCategory = new Map(
    catalogCandidates.map((c) => [normalizeQuery(c.category), c]),
  );
  const candidateByProduct = new Map(productCandidates.map((c) => [normalizeQuery(c.product), c]));
  const candidateByPair = new Map(pairCandidates.map((c) => [normalizeQuery(c.key), c]));
  const candidateByGap = new Map(gapCandidates.map((c) => [normalizeQuery(c.key), c]));
  const candidateByFollowUp = new Map(followUpCandidates.map((c) => [followUpKey(c.question), c]));
  // A suggestion repeating a prompt the brand has is no suggestion.
  const tracked = new Set(trackedTexts.map(promptKey));
  const topicIds = await brandTopicIds(brandId, log);

  const rows = [];
  /** The rows with the keyword named for each, on a first list. */
  const named = [];
  // From one data source alone, only the suggestions it is behind.
  const onlyRowSource = Object.hasOwn(DATA_ONLY_SOURCES, source) ? DATA_ONLY_SOURCES[source] : null;
  for (const s of suggestions) {
    if (tracked.has(promptKey(s.text))) continue;
    const topicId = topicIds.get(topicKey(s.topic)) ?? null;
    const candidate = s.sourceQuery
      ? candidateByQuery.get(normalizeQuery(s.sourceQuery))
      : undefined;
    // Search Console wins a tie: it is proven demand for a phrasing, while
    // the page is an inference about what would lead there. A suggestion
    // claiming both is claiming something the generators never offered.
    const gaCandidate =
      !candidate && s.sourcePage ? candidateByPage.get(normalizeQuery(s.sourcePage)) : undefined;
    // The catalog only when neither Google source claims it: both are
    // measured demand, the catalog is what the brand sells. A product
    // before its category: it says more of what the prompt is about, and a
    // comparison of two before either.
    const pairCandidate =
      !candidate && !gaCandidate && s.sourcePair
        ? candidateByPair.get(normalizeQuery(s.sourcePair))
        : undefined;
    const productCandidate =
      !candidate && !gaCandidate && !pairCandidate && s.sourceProduct
        ? candidateByProduct.get(normalizeQuery(s.sourceProduct))
        : undefined;
    const catalogCandidate =
      !candidate && !gaCandidate && !pairCandidate && !productCandidate && s.sourceCategory
        ? candidateByCategory.get(normalizeQuery(s.sourceCategory))
        : undefined;
    // ChatGPT's follow-up question last: Google's data and the catalog are
    // the brand's own, a follow-up is what ChatGPT nudges people to ask next.
    const followUpCandidate =
      !candidate &&
      !gaCandidate &&
      !pairCandidate &&
      !productCandidate &&
      !catalogCandidate &&
      s.sourceFollowUp
        ? candidateByFollowUp.get(followUpKey(s.sourceFollowUp))
        : undefined;
    const gapCandidate =
      !candidate &&
      !gaCandidate &&
      !pairCandidate &&
      !productCandidate &&
      !catalogCandidate &&
      !followUpCandidate &&
      s.sourceGap
        ? candidateByGap.get(normalizeQuery(s.sourceGap))
        : undefined;
    const relevance = toRelevance(s.relevance);
    // A gap can lead away from the business: one rated off it is left out.
    if (gapCandidate && !isRelevantGapSuggestion(relevance)) continue;
    rows.push({
      brand_id: brandId,
      suggested_text: s.text,
      topic_name: s.topic,
      topic_id: topicId,
      reason: withoutGapKey(s.reason, gapCandidate),
      // Sanity clamp replacing the removed schema ceiling — one absurd
      // estimate must cap out, not reject the whole generated batch.
      est_volume: Math.min(s.estVolume, 10_000_000),
      relevance,
      source: candidate
        ? 'gsc'
        : gaCandidate
          ? 'ga'
          : catalogCandidate || productCandidate || pairCandidate
            ? 'catalog'
            : followUpCandidate
              ? 'chatgpt'
              : gapCandidate
                ? 'gap'
                : 'llm',
      source_data: candidate
        ? {
            query: candidate.query,
            impressions: candidate.impressions,
            clicks: candidate.clicks,
            avgPosition: candidate.avgPosition,
            badge: candidate.badge,
            competitionIndex: candidate.competitionIndex ?? null,
          }
        : gaCandidate
          ? {
              landingPage: gaCandidate.landingPage,
              kind: gaCandidate.kind,
              rank: gaCandidate.rank,
              sessions: gaCandidate.sessions,
              keyEvents: gaCandidate.keyEvents,
              transactions: gaCandidate.transactions,
              revenue: gaCandidate.revenue,
              aiSessions: gaCandidate.aiSessions,
              aiPlatforms: gaCandidate.aiPlatforms,
              pageTitle: gaCandidate.page?.title ?? null,
            }
          : pairCandidate
            ? pairSourceData(pairCandidate)
            : productCandidate
              ? {
                  product: productCandidate.product,
                  productId: productCandidate.productId,
                  productType: productCandidate.productType,
                  category: productCandidate.category,
                  categoryId: productCandidate.categoryId,
                  cardPrompts: productCandidate.cardPrompts,
                  orders: productCandidate.orders,
                }
              : catalogCandidate
                ? {
                    category: catalogCandidate.category,
                    categoryId: catalogCandidate.categoryId ?? null,
                    products: catalogCandidate.products,
                    priceLow: catalogCandidate.priceLow,
                    priceHigh: catalogCandidate.priceHigh,
                    priceUnder: catalogCandidate.priceUnder,
                    priceTiers: catalogCandidate.priceTiers ?? [],
                    currency: catalogCandidate.currency,
                    // A focus category's, or one whose turn it was (scale PR 24).
                    ...(catalogCandidate.slot ? { slot: catalogCandidate.slot } : {}),
                  }
                : followUpCandidate
                  ? { question: followUpCandidate.question, answers: followUpCandidate.answers }
                  : gapCandidate
                    ? gapSourceData(gapCandidate)
                    : null,
      status: 'new',
      expires_at: expiresAt,
      // Only when a stage was asked: a refresh without one writes its rows
      // as before. "Balanced" keeps the stage the model gave each.
      ...(stage ? { funnel_stage: stage === 'balanced' ? funnelStageOf(s.stage) : stage } : {}),
    });
    if (keywords) named.push({ row: rows.at(-1), keyword: s.keyword });
  }
  if (keywords) await addKeywordSearches(named, { brand, log });

  const written = await replaceNewSuggestions(
    brandId,
    // More are asked for than the list takes when they come from follow-ups.
    onlyRowSource ? rows.filter((row) => row.source === onlyRowSource).slice(0, target) : rows,
    log,
    { keep },
  );
  // The list is written: the catalog's next categories take the next turn.
  await advanceCatalogRotation(brandId, catalogCandidates);
  return written;
}
