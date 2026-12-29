/**
 * The Playbook's "Fill your prompt quota" (00785, owner 2026-12-29): the
 * brand's free prompt slots split over its sources (prompt-fill-plan.js) and
 * written in the background as suggestions, which the person reviews before
 * any is tracked. Suggestions already waiting are used first; the rest are
 * written by the generators Find New Prompts uses, on the month's allowance
 * (prompt-writing.js). ChatGPT's searches and follow-ups a new brand hasn't
 * got yet are written after its next daily run (writeLaterParts).
 *
 * A source that finds fewer good prompts than asked leaves slots free: they
 * are never filled with weak ones.
 */

import { randomUUID } from 'crypto';
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { hasFeature, isSubscriptionActive } from '../config/plans.js';
import { BUSINESS_HUB_SOURCE } from './business-hub/topic-prompts.js';
import { getCatalogSuggestionCandidates } from './catalog-suggestions.js';
import { allBrandPromptTexts } from './fanout-suggestions.js';
import { backToReady, begin, claimRound, returnRound } from './keyword-import-start.js';
import {
  brandImports,
  brandTopics,
  isRunning,
  readOffer,
  writeRound,
} from './keyword-import-job.js';
import { assignTopics } from './keyword-topics.js';
import { insertSuggestionRows } from './kept-topic-prompts.js';
import { FILL_SOURCES, LATER_SOURCES, planFill, stageCalls } from './prompt-fill-plan.js';
import {
  FANOUT_SOURCE,
  KEYWORDS_SOURCE,
  LIST_FULL,
  MAX_WAITING_SUGGESTIONS,
  NO_CATALOG,
  NO_SOURCE_DATA,
  refreshBrandSuggestions,
  suggestionCountMax,
} from './prompt-suggestion-refresh.js';
import { WRITING_LIMIT, WRITING_OFF, writePrompts } from './prompt-writing.js';
import { suggestionSourceCounts } from './suggestion-source-counts.js';
import { promptRepeatKey } from './topic-prompts-scale.js';

/** A fill whose writer hasn't moved for this long was cut off (a deploy). */
export const STALE_MS = 15 * 60 * 1000;
/** A brand this new still gets its first ChatGPT searches. */
const YOUNG_MS = 2 * 24 * 3600 * 1000;
/** Daily runs' worth of time a new brand's later parts are waited for. */
const LATER_MS = 4 * 24 * 3600 * 1000;
/** The parts with nothing left to do. */
const DONE_STATES = ['ready', 'empty', 'limit', 'failed', 'reviewed'];

/** The sources asked once for each stage: one stage with nothing new leaves the others. */
const STAGED = ['catalog', 'keywords'];

const isLater = (part) => part.state === 'tomorrow';

/** What a suggestion waiting for a decision counts as in a fill; keywords take the rest. */
export function fillSourceOf(row) {
  if (row.source_data?.own === true) return 'own';
  switch (row.source) {
    case 'catalog':
    case 'gsc':
    case 'fanout':
      return row.source;
    case 'chatgpt':
      return 'follow_up';
    default:
      return 'keywords';
  }
}

/** The brand's suggestions waiting for a decision, the ones about a searched keyword first, then newest. */
async function waitingRows(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('id, source, source_data, suggested_text')
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .neq('source', BUSINESS_HUB_SOURCE)
    .order('generated_at', { ascending: false })
    .limit(MAX_WAITING_SUGGESTIONS);
  if (error) throw error;
  const searched = (row) =>
    Number(row.source === 'keyword_import' || Boolean(row.source_data?.keyword));
  return (data ?? []).sort((a, b) => searched(b) - searched(a));
}

async function readFillBrand(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('site_type')
    .eq('id', brandId)
    .single();
  if (error) throw error;
  return data;
}

async function firstAnswerAt(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_results')
    .select('created_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.created_at ?? null;
}

/**
 * The split the person starts from, for `free` slots (planFill).
 */
export async function readFillPlan(brandId, { free, plan }) {
  const [brand, categories, counts, first, waiting] = await Promise.all([
    readFillBrand(brandId),
    getCatalogSuggestionCandidates(brandId, { plan }).then((list) => list.length),
    suggestionSourceCounts(brandId),
    firstAnswerAt(brandId),
    waitingRows(brandId),
  ]);
  const kept = (source) => waiting.filter((row) => fillSourceOf(row) === source).length;
  // Waiting ones were left out of the counts.
  const has = (count, source) => (count === null ? null : count + kept(source));
  return planFill({
    free,
    store: brand.site_type === 'ecommerce' || categories > 0,
    categories,
    young: !first || Date.now() - Date.parse(first) < YOUNG_MS,
    has: {
      gsc: has(counts.gsc, 'gsc'),
      fanout: has(counts.fanout, 'fanout'),
      follow_up: has(counts.followUp, 'follow_up'),
    },
  });
}

/** Saves the parts as they stand; false when a newer fill took the brand's place. */
async function saveFill(brandId, runId, fields) {
  const { data, error } = await supabaseAdmin
    .from('prompt_fills')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('run_id', runId)
    .select('brand_id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

async function readFill(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_fills')
    .select('*')
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export const isWriting = (fill, now = Date.now()) =>
  fill?.status === 'writing' && now - Date.parse(fill.updated_at) < STALE_MS;

/**
 * The person's own prompts as suggestions, under the brand's topic each fits:
 * the ids of the ones written and of any already waiting. One the brand
 * tracks is left out.
 */
async function keepOwnPrompts(brandId, texts, waiting) {
  const [tracked, topics] = await Promise.all([allBrandPromptTexts(brandId), brandTopics(brandId)]);
  const seen = new Set(tracked.map(promptRepeatKey));
  const waitingIds = new Map(waiting.map((row) => [promptRepeatKey(row.suggested_text), row.id]));
  const ids = [];
  const fresh = [];
  for (const text of texts) {
    const key = promptRepeatKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (waitingIds.has(key)) ids.push(waitingIds.get(key));
    else fresh.push(text);
  }
  const assigned = fresh.length
    ? assignTopics(
        fresh.map((text) => ({ label: text, keywords: [{ text }], few: true })),
        topics,
      )
    : [];
  const rows = await insertSuggestionRows(
    fresh.map((text, i) => ({
      brand_id: brandId,
      suggested_text: text,
      // Only a topic the brand has: a whole prompt is no topic's name.
      topic_id: assigned[i]?.id ?? null,
      topic_name: assigned[i]?.id ? assigned[i].name : null,
      source: 'llm',
      source_data: { own: true },
      status: 'new',
    })),
  );
  return [...ids, ...rows.map((row) => row.id)];
}

/** Prompts for the brand's own keyword list, when one has groups left: the ids written. */
async function writeFromKeywordList(brandId, orgId, want) {
  const imports = await brandImports(brandId);
  const imp = imports.find((i) => i.status === 'ready');
  if (!imp || imports.some(isRunning)) return;
  const offer = await readOffer(imp);
  const most = Math.min(want, offer.prompts);
  const groups = offer.groups
    .filter((g) => g.ticked)
    .slice(0, Math.floor(most / imp.prompts_per_group));
  if (!groups.length) return;
  const round = await claimRound(imp);
  if (!round) return;
  if (!(await begin(imp, 'ready', 'writing'))) {
    await returnRound(round);
    return;
  }
  let started = false;
  try {
    await writePrompts(
      {
        orgId,
        brandId,
        source: 'keywords',
        prompts: groups.length * imp.prompts_per_group,
      },
      async (granted) => {
        started = true;
        const written = await writeRound({ ...imp, status: 'writing' }, { groups, most: granted });
        return { value: null, written };
      },
    );
  } finally {
    if (!started) {
      await returnRound(round);
      await backToReady(imp);
    }
  }
}

/** The calls that write a source's prompts. */
function callsFor(source, want, store) {
  if (source === 'catalog') {
    return stageCalls(want, store).map((c) => ({ ...c, from: 'catalog' }));
  }
  if (source === 'keywords') {
    return stageCalls(want, store).map((c) => ({ ...c, from: KEYWORDS_SOURCE }));
  }
  if (source === 'fanout') return [{ count: want, from: FANOUT_SOURCE }];
  // Search Console gives a few at a time: asked again while it has more.
  return Array.from({ length: 4 }, () => ({ count: want, stage: 'balanced', from: source }));
}

/**
 * Writes one part: the suggestions waiting for it first, then new ones, saved
 * as they come. `taken`: the suggestions another part has. Never throws: a
 * part ends 'ready', 'empty', 'limit' (the month's allowance) or 'failed'.
 */
async function writePart(part, { brandId, orgId, plan, store, own, taken, save, log }) {
  const add = (ids) => {
    for (const id of ids) {
      if (part.ids.length >= part.want) return;
      if (taken.has(id)) continue;
      taken.add(id);
      part.ids.push(id);
    }
  };
  const addWaiting = async () =>
    add(
      (await waitingRows(brandId)).filter((r) => fillSourceOf(r) === part.source).map((r) => r.id),
    );
  try {
    if (part.source === 'own') {
      add(await keepOwnPrompts(brandId, own, await waitingRows(brandId)));
    } else {
      await addWaiting();
      if (part.source === 'keywords' && part.ids.length < part.want) {
        await save();
        await writeFromKeywordList(brandId, orgId, part.want - part.ids.length);
        await addWaiting();
      }
      const missing = part.want - part.ids.length;
      const max = suggestionCountMax(plan);
      for (const call of missing > 0 ? callsFor(part.source, missing, store) : []) {
        let left = Math.min(call.count, part.want - part.ids.length);
        while (left > 0) {
          await save();
          const had = part.ids.length;
          const prompts = Math.min(left, max);
          await writePrompts({ orgId, brandId, source: 'find', prompts }, async (granted) => {
            const known = new Set((await waitingRows(brandId)).map((r) => r.id));
            const list = await refreshBrandSuggestions(brandId, {
              orgId,
              log,
              plan,
              stage: call.stage,
              count: granted,
              source: call.from,
              append: true,
            });
            const fresh = list.filter((row) => !known.has(row.id)).map((row) => row.id);
            add(fresh);
            return { value: null, written: fresh.length };
          });
          // Nothing new: asking the same again brings nothing either.
          if (part.ids.length === had) break;
          left -= prompts;
        }
        if (left > 0 && !STAGED.includes(part.source)) break;
      }
    }
    part.state = part.ids.length ? 'ready' : 'empty';
  } catch (err) {
    const out = [NO_SOURCE_DATA, NO_CATALOG, LIST_FULL].includes(err?.code);
    const limit = [WRITING_LIMIT, WRITING_OFF].includes(err?.code) || err?.status === 429;
    if (!out && !limit)
      log.error({ err, brandId, source: part.source }, '[prompt-fill] not written');
    part.state = limit ? 'limit' : part.ids.length ? 'ready' : out ? 'empty' : 'failed';
  }
}

/** Writes the parts `due`, one after the other, and leaves the fill ready for review. */
async function writeParts(fill, due, { orgId, plan, own = [], log }) {
  const { brand_id: brandId, run_id: runId, parts } = fill;
  const taken = new Set(parts.flatMap((p) => p.ids));
  let current = true;
  const save = async (status = 'writing') => {
    current = await saveFill(brandId, runId, { status, parts });
    // A newer fill took its place: this one stops, and what it wrote stays suggested.
    if (!current) throw Object.assign(new Error('replaced'), { code: LIST_FULL });
  };
  try {
    const [brand, categories] = await Promise.all([
      readFillBrand(brandId),
      getCatalogSuggestionCandidates(brandId, { plan }),
    ]);
    const store = brand.site_type === 'ecommerce' || categories.length > 0;
    for (const part of due) {
      part.state = 'writing';
      await save();
      await writePart(part, { brandId, orgId, plan, store, own, taken, save, log });
      if (!current) return;
    }
  } catch (err) {
    if (!current) return;
    log.error({ err, brandId }, '[prompt-fill] stopped');
  }
  for (const part of due) if (!DONE_STATES.includes(part.state)) part.state = 'failed';
}

/** 'ready' when a part has prompts to review, else 'done'. */
const settledStatus = (parts) =>
  parts.some((p) => p.state !== 'reviewed' && p.ids.length > 0) ? 'ready' : 'done';

/**
 * Starts a fill: `mix` is how many each source gives, `own` the person's own
 * prompts. Resolves once it is saved; it is written in the background. 409
 * `writing` while another one is. Later parts wait for the next daily run.
 *
 * @returns {Promise<{ fill: object, written: Promise<void> }>}
 */
export async function startFill(
  brandId,
  { orgId, userId, plan, mix, own = [], later = [], log = logger },
) {
  if (isWriting(await readFill(brandId))) {
    throw Object.assign(new Error('The last list is still being written.'), {
      status: 409,
      code: 'writing',
    });
  }
  const parts = FILL_SOURCES.filter((source) => mix[source] > 0).map((source) => ({
    source,
    want: mix[source],
    state: LATER_SOURCES.includes(source) && later.includes(source) ? 'tomorrow' : 'waiting',
    ids: [],
  }));
  const now = new Date().toISOString();
  const { data: fill, error } = await supabaseAdmin
    .from('prompt_fills')
    .upsert({
      brand_id: brandId,
      run_id: randomUUID(),
      created_by: userId,
      status: 'writing',
      parts,
      created_at: now,
      updated_at: now,
    })
    .select()
    .single();
  if (error) throw error;
  const due = fill.parts.filter((p) => !isLater(p));
  const written = finish(fill, due, { orgId, plan, own, log });
  return { fill, written };
}

async function finish(fill, due, options) {
  await writeParts(fill, due, options);
  await saveFill(fill.brand_id, fill.run_id, {
    status: settledStatus(fill.parts),
    parts: fill.parts,
  }).catch((err) => options.log.error({ err, brandId: fill.brand_id }, '[prompt-fill] not saved'));
}

/** The person has decided on the list: its parts are reviewed, and the later ones still come. */
export async function reviewFill(brandId, runId) {
  const fill = await readFill(brandId);
  if (!fill || fill.run_id !== runId || isWriting(fill)) return false;
  const parts = fill.parts.map((p) => (isLater(p) ? p : { ...p, state: 'reviewed', ids: [] }));
  return saveFill(brandId, runId, { status: 'done', parts });
}

/**
 * Writes the parts a new brand's fill left for its next daily run: ChatGPT's
 * searches and follow-ups, now that its prompts have answers. A source with
 * still nothing is tried again on the next runs, for LATER_MS. Never throws.
 *
 * @param {string} brandId
 * @param {{ orgId: string, plan: object, subscriptionStatus?: string | null, log: import('pino').Logger, stopped?: () => unknown, now?: number }} opts
 *   `stopped`: whether the night's writing is held back (the AI budget, staff's switch); the next run tries again.
 */
export async function writeLaterParts(
  brandId,
  { orgId, plan, subscriptionStatus, log, stopped = () => false, now = Date.now() },
) {
  try {
    const fill = await readFill(brandId);
    const due = (fill?.parts ?? []).filter(isLater);
    if (!due.length || isWriting(fill, now)) return { written: 0 };
    if (!hasFeature(plan, 'prompt_suggestions') || !isSubscriptionActive(subscriptionStatus)) {
      return { written: 0 };
    }
    if (await stopped()) return { written: 0 };
    await writeParts(fill, due, { orgId, plan, log });
    const retry = now - Date.parse(fill.created_at) < LATER_MS;
    for (const part of due) if (retry && !part.ids.length) part.state = 'tomorrow';
    await saveFill(brandId, fill.run_id, { status: settledStatus(fill.parts), parts: fill.parts });
    const written = due.reduce((sum, p) => sum + p.ids.length, 0);
    log.info({ brandId, written }, '[prompt-fill] later parts written');
    return { written };
  } catch (err) {
    log.error({ err, brandId }, '[prompt-fill] later parts failed');
    return { written: 0 };
  }
}
