import supabaseAdmin from '../../config/supabase.js';
import { brandSite } from '../catalog/category-pages.js';
import { onBrandDomain } from '../audit/host.js';
import { settlePool } from '../concurrency.js';
import { languageToCode, regionToLocationCode } from '../dataforseo-codes.js';
import { getFanoutSuggestionCandidates } from '../fanout-suggestions.js';
import { getFollowUpSuggestionCandidates } from '../follow-up-suggestions.js';
import { logger } from '../logger.js';
import { PlanLimitError } from '../plan-guard.js';
import { selectInChunks } from '../chunked-in.js';
import { brandFactRows, pageFacts } from './facts.js';
import { MIN_TEXT_CHARS, readPage } from './page.js';
import { CHOSEN, SPARES, rankQuestions, suggestQuestions } from './suggest.js';
import { itemRows } from './store.js';
import { sameQuestion, stemsOf } from './text.js';
import { storedSearches } from './volumes.js';

/**
 * The worker's first job (Content › FAQs, #3867): questions for a brand's
 * queued pages. Each page is read and its questions asked for, then kept as
 * 'measuring'; when all are in, each set is ranked into 10 questions and 5
 * spares. Only what is measured already is used: nothing is looked up. A run that
 * stops halfway goes on with what is kept: a page asked for isn't asked again.
 */

const PAGES_AT_ONCE = 4;
/** Times a set is taken before it fails. */
export const MAX_ATTEMPTS = 3;
const MAX_TAKEN = 400;

/** A short code for what a person can do about it. */
export function errorCode(err) {
  if (err instanceof PlanLimitError) return err.statusCode === 402 ? 'no_plan' : 'ai_budget';
  if (['no_text', 'no_questions', 'no_answers'].includes(err?.code)) return err.code;
  if (err?.name === 'PageFetchError' || err?.code === 'http_error') return 'page_unreadable';
  return 'failed';
}

/** An error a person is told about by its code. */
export const coded = (code) => Object.assign(new Error(code), { code });

export async function brandRow(brandId, db) {
  const { data, error } = await db
    .from('brands')
    .select('id, name, description, industry, language, region, organization_id, is_demo')
    .eq('id', brandId)
    .single();
  if (error) throw new Error(`brands read: ${error.message}`);
  return data;
}

export async function pageRows(ids, db) {
  const { data, error } = await selectInChunks(ids, (chunk) =>
    db.from('faq_pages').select('*').in('id', chunk),
  );
  if (error) throw new Error(`faq_pages read: ${error.message}`);
  return new Map((data ?? []).map((p) => [p.id, p]));
}

/** A set moved on from `from`, unless a person closed it meanwhile. Whether it was. */
export async function moveSet(set, from, fields, db) {
  const { data, error } = await db
    .from('faq_sets')
    .update({ claimed_at: null, ...fields, updated_at: new Date().toISOString() })
    .eq('id', set.id)
    .eq('status', from)
    .select('id');
  if (error) throw new Error(`faq_sets update: ${error.message}`);
  return (data ?? []).length > 0;
}

/** The questions of the brand's other pages, in the works or published: none is suggested twice. */
async function takenQuestions(brandId, exceptPages, db) {
  const { data, error } = await db
    .from('faq_items')
    .select('question, faq_sets!inner(page_id, status)')
    .eq('brand_id', brandId)
    .eq('kind', 'chosen')
    .in('faq_sets.status', ['review', 'approved', 'ready', 'sending', 'sent', 'published'])
    .order('created_at', { ascending: false })
    .limit(MAX_TAKEN);
  if (error) throw new Error(`faq_items read: ${error.message}`);
  return (data ?? []).filter((r) => !exceptPages.has(r.faq_sets.page_id)).map((r) => r.question);
}

/** The published set of a page and its questions: the pinned ones come along, the others aren't asked again. */
async function publishedItems(pageId, db) {
  const { data, error } = await db
    .from('faq_sets')
    .select('id')
    .eq('page_id', pageId)
    .eq('status', 'published')
    .maybeSingle();
  if (error) throw new Error(`faq_sets read: ${error.message}`);
  if (!data) return [];
  return (await itemRows([data.id], { db })).filter((i) => i.kind === 'chosen');
}

const itemRow = (set, item, kind, position) => ({
  set_id: set.id,
  brand_id: set.brand_id,
  kind,
  position,
  question: item.question,
  sources: item.sources ?? [],
  needs_info: item.needs_info === true,
  pinned: item.pinned === true,
  answer: item.answer ?? null,
  answer_state: item.answer_state ?? 'none',
  answer_source: item.answer_source ?? null,
  edited: item.edited === true,
});

async function replaceItems(set, rows, db) {
  const { error } = await db.from('faq_items').delete().eq('set_id', set.id);
  if (error) throw new Error(`faq_items delete: ${error.message}`);
  if (!rows.length) return;
  const { error: added } = await db.from('faq_items').insert(rows);
  if (added) throw new Error(`faq_items insert: ${added.message}`);
}

/** One page read and its questions kept, still to rank. */
async function suggestFor(set, ctx) {
  const { db, brand, pages, site, factRows, searches, followUps, google, taken } = ctx;
  // The budget ended on a page before: this one is left for the person to ask again.
  if (ctx.spent) throw ctx.spent;
  const page = pages.get(set.page_id);
  let read = null;
  let unread = null;
  try {
    read = await ctx.read(page.url, { allowUrl: (url) => onBrandDomain(url.toString(), site) });
  } catch (err) {
    unread = err;
  }
  const facts = await pageFacts(page, factRows, { title: read?.title, db });
  // A product whose page can't be read is still described by its catalog.
  if ((read?.text ?? '').length < MIN_TEXT_CHARS && facts.catalog.length < MIN_TEXT_CHARS) {
    throw unread ?? coded('no_text');
  }
  if (read) {
    const { error } = await db
      .from('faq_pages')
      .update({ existing_count: read.questions.length, checked_at: new Date().toISOString() })
      .eq('id', page.id);
    if (error) throw new Error(`faq_pages update: ${error.message}`);
  }
  const before = await publishedItems(page.id, db);
  const pinned = before.filter((i) => i.pinned);
  const found = await ctx.suggest(
    {
      page,
      title: read?.title,
      text: read?.text ?? '',
      facts: [facts.catalog, facts.brand].filter(Boolean).join('\n'),
      searches,
      followUps,
      google,
      answered: [...(read?.questions ?? []), ...before.map((i) => i.question)],
      taken,
      brandName: brand.name,
      language: brand.language,
    },
    { orgId: brand.organization_id, userId: set.created_by ?? undefined },
  );
  if (!found.length) throw coded('no_questions');
  await replaceItems(
    set,
    [
      ...pinned.map((i, n) => itemRow(set, i, 'chosen', n)),
      ...found.map((i, n) => itemRow(set, i, 'spare', Math.min(pinned.length + n, 99))),
    ],
    db,
  );
  // Still this worker's: it ranks the page with the rest of the run.
  const now = new Date().toISOString();
  return moveSet(
    set,
    'queued',
    { status: 'measuring', attempts: 1, error: null, claimed_at: now },
    db,
  );
}

/**
 * Sets ranked into their 10 and 5, one after another, so that no question
 * goes to two pages of the run: the first page keeps it.
 */
async function rankSets(sets, { db, taken }) {
  const items = await itemRows(
    sets.map((s) => s.id),
    { db },
  );
  const seen = taken.map((q) => stemsOf(q));
  for (const set of sets) {
    const own = items.filter((i) => i.set_id === set.id);
    const pinned = own.filter((i) => i.pinned);
    const ranked = rankQuestions(own.filter((i) => !i.pinned)).filter(
      (i) => !seen.some((s) => sameQuestion(s, i.question)),
    );
    const room = Math.max(CHOSEN - pinned.length, 0);
    const chosen = [...pinned, ...ranked.slice(0, room)];
    const spares = ranked.slice(room, room + SPARES);
    if (!chosen.length) {
      await moveSet(set, 'measuring', { status: 'failed', error: 'no_questions' }, db);
      continue;
    }
    for (const item of chosen) seen.push(stemsOf(item.question));
    await replaceItems(
      set,
      [
        ...chosen.map((i, n) => itemRow(set, i, 'chosen', n)),
        ...spares.map((i, n) => itemRow(set, i, 'spare', chosen.length + n)),
      ],
      db,
    );
    await moveSet(set, 'measuring', { status: 'review', attempts: 0, error: null }, db);
  }
}

/**
 * One brand's claimed sets ('queued' and 'measuring') taken to review. Each
 * page fails on its own.
 */
export async function runSuggestions(
  sets,
  {
    db = supabaseAdmin,
    read = readPage,
    suggest = suggestQuestions,
    searchesOf = storedSearches,
    fanouts = getFanoutSuggestionCandidates,
    followUpsOf = getFollowUpSuggestionCandidates,
  } = {},
) {
  if (!sets.length) return;
  const brandId = sets[0].brand_id;
  const brand = await brandRow(brandId, db);
  const queued = sets.filter((s) => s.status === 'queued');
  const measuring = sets.filter((s) => s.status === 'measuring');
  const taken = await takenQuestions(brandId, new Set(sets.map((s) => s.page_id)), db);

  if (queued.length) {
    const [pages, site, factRows, searches, followUps, google] = await Promise.all([
      pageRows(
        queued.map((s) => s.page_id),
        db,
      ),
      brandSite(db, brandId),
      brandFactRows(brandId, { db }),
      // Measured sources add to the page's own; their read failing leaves it those.
      fanouts(brandId, { trackedTexts: [] }).catch((err) => {
        logger.warn({ err: { message: err?.message }, brandId }, '[faqs] searches not read');
        return [];
      }),
      followUpsOf(brandId, [], { limit: 500 }),
      searchesOf(brandId, {
        locationCode: regionToLocationCode(brand.region),
        languageCode: languageToCode(brand.language),
        db,
      }).catch((err) => {
        logger.warn({ err: { message: err?.message }, brandId }, '[faqs] volumes not read');
        return [];
      }),
    ]);
    const ctx = {
      db,
      brand,
      pages,
      site,
      factRows,
      searches,
      followUps,
      google,
      taken,
      read,
      suggest,
      spent: null,
    };
    const outcomes = await settlePool(queued, PAGES_AT_ONCE, (set) =>
      suggestFor(set, ctx).catch((err) => {
        if (err instanceof PlanLimitError) ctx.spent = err;
        throw err;
      }),
    );
    for (const [i, outcome] of outcomes.entries()) {
      if (outcome.status === 'fulfilled') {
        if (outcome.value) measuring.push(queued[i]);
        continue;
      }
      const error = errorCode(outcome.reason);
      if (error === 'failed') {
        logger.warn(
          {
            err: { name: outcome.reason?.name, message: outcome.reason?.message },
            set: queued[i].id,
          },
          '[faqs] questions failed',
        );
        // Tried again on the next tick, up to MAX_ATTEMPTS.
        if (queued[i].attempts < MAX_ATTEMPTS) {
          await moveSet(queued[i], 'queued', {}, db);
          continue;
        }
      }
      await moveSet(queued[i], 'queued', { status: 'failed', error }, db);
    }
  }
  if (measuring.length) await rankSets(measuring, { db, taken });
}
