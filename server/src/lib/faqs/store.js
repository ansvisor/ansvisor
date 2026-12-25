import { z } from 'zod';
import supabaseAdmin from '../../config/supabase.js';
import { FAQ_REOPEN_DAYS, MAX_OPEN_FAQ_PAGES } from '../../config/faqs.js';
import { selectInChunks } from '../chunked-in.js';
import { brandSite } from '../catalog/category-pages.js';
import { onBrandDomain } from '../audit/host.js';
import { healthGuard } from '../content-health.js';
import { readBrandStandards } from '../content-rules.js';
import { settlePool } from '../concurrency.js';
import { logger } from '../logger.js';
import { readPage } from './page.js';
import { getFaqAllowance, getFaqPagesLeft } from '../plan-guard.js';
import { MAX_FACT_CHARS, writeFromFact } from './answer.js';
import { answered, faqBlock, fileName, manyBlocks } from './render.js';
import { FaqsError, PAGE_SIZE, ensurePages, listPages } from './page-list.js';
import { draftTargets, shopifyProducts } from './send.js';
import { CHOSEN } from './suggest.js';
import { MAX_ANSWER_CHARS, clip, questionText } from './text.js';

/**
 * The FAQ sets of a brand's pages as people see and change them (Content ›
 * FAQs, #3867). Every id here comes from a request, so each is read with the
 * brand the caller was checked for: another brand's is "not found".
 */

/** Pages one run takes. */
export const MAX_PAGES = 50;
/** A page's set in the works, by status. */
export const WORKING = ['queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent'];
const ACTIVE = [...WORKING, 'failed', 'published'];

const SET_COLUMNS =
  'id, page_id, status, error, heading, target, external, approved_at, written_at, downloaded_at, sent_at, published_at, created_at';

const fail = (what, error) => new Error(`${what}: ${error.message}`);
const notFound = () => new FaqsError(404, 'not_found', 'Not found.');

export async function setRows(brandId, { statuses = ACTIVE, ids = null, db = supabaseAdmin } = {}) {
  const build = (chunk) => {
    let query = db
      .from('faq_sets')
      .select(
        `${SET_COLUMNS}, faq_pages!inner(id, url, name, page_type, product_id, existing_count)`,
      )
      .eq('brand_id', brandId)
      .in('status', statuses);
    if (chunk) query = query.in('id', chunk);
    return query.order('created_at', { ascending: true }).order('id').limit(1000);
  };
  const { data, error } = ids ? await selectInChunks(ids, build) : await build(null);
  if (error) throw fail('faq_sets read', error);
  return data ?? [];
}

export async function itemRows(setIds, { db = supabaseAdmin } = {}) {
  // 40 sets of 15 stay under a read's 1,000 rows.
  const { data, error } = await selectInChunks(
    setIds,
    (chunk) =>
      db
        .from('faq_items')
        .select('*')
        .in('set_id', chunk)
        .order('position')
        .order('id')
        .limit(1000),
    40,
  );
  if (error) throw fail('faq_items read', error);
  return data ?? [];
}

const itemOut = (row) => ({
  id: row.id,
  kind: row.kind,
  position: row.position,
  question: row.question,
  sources: row.sources ?? [],
  needsInfo: row.needs_info,
  pinned: row.pinned,
  answer: row.answer,
  answerState: row.answer_state,
  answerSource: row.answer_source,
  edited: row.edited,
});

export const setOut = (row, items = []) => ({
  id: row.id,
  status: row.status,
  error: row.error,
  heading: row.heading,
  target: row.target,
  externalUrl: row.external?.url ?? null,
  jsonLdSent: row.external?.jsonLd ?? null,
  approvedAt: row.approved_at,
  writtenAt: row.written_at,
  downloadedAt: row.downloaded_at,
  sentAt: row.sent_at,
  publishedAt: row.published_at,
  page: {
    id: row.faq_pages.id,
    url: row.faq_pages.url,
    name: row.faq_pages.name,
    type: row.faq_pages.page_type,
    existing: row.faq_pages.existing_count,
  },
  items: items.filter((i) => i.set_id === row.id && i.kind !== 'removed').map(itemOut),
});

/** The brand's sets with their questions, oldest first; one published and one in the works a page at most. */
export async function readSets(brandId, { ids = null, statuses, db = supabaseAdmin } = {}) {
  const rows = await setRows(brandId, { ids, statuses, db });
  const items = await itemRows(
    rows.map((r) => r.id),
    { db },
  );
  return rows.map((row) => setOut(row, items));
}

/** A page of the Pages step, each with where its FAQs stand. */
export async function pagesWithState(brandId, options = {}) {
  const { db = supabaseAdmin } = options;
  const sets = await setRows(brandId, { db });
  const byPage = new Map();
  for (const set of sets) {
    const at = byPage.get(set.page_id) ?? {};
    if (set.status === 'published') at.published = set;
    else if (WORKING.includes(set.status) || !at.working) at.working = set;
    byPage.set(set.page_id, at);
  }
  const list = await listPages(brandId, { ...options, setPages: new Set(byPage.keys()), db });
  return {
    ...list,
    rows: list.rows.map((row) => {
      const { working, published } = byPage.get(row.id) ?? {};
      return {
        ...row,
        status: working?.status ?? published?.status ?? null,
        setId: working?.id ?? published?.id ?? null,
        publishedSetId: published?.id ?? null,
      };
    }),
  };
}

/** How many sets stand at each step, for the page's stepper and its polling. */
export async function setCounts(brandId, { db = supabaseAdmin } = {}) {
  const rows = await setRows(brandId, { db });
  const counts = {};
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return counts;
}

/**
 * Asks for questions for these pages: a new set each, taken by the worker. A
 * page with a set in the works keeps it, its questions never suggested twice,
 * and one discarded lately gets its questions back. The workspace has
 * MAX_OPEN_FAQ_PAGES waiting at most, all of these or none (start_faq_sets,
 * 00709). A published FAQ stays, and its pinned questions come along
 * (suggest-run.js).
 */
export async function startSets(brandId, pages, { userId, db = supabaseAdmin } = {}) {
  if (!pages.length || pages.length > MAX_PAGES) {
    throw new FaqsError(400, 'too_many', `Pick 1 to ${MAX_PAGES} pages.`, { limit: MAX_PAGES });
  }
  const rows = await ensurePages(brandId, pages, { userId, db });
  const { data, error } = await db.rpc('start_faq_sets', {
    p_brand_id: brandId,
    p_page_ids: rows.map((r) => r.id),
    p_user_id: userId ?? null,
    p_limit: MAX_OPEN_FAQ_PAGES,
    p_reopen_since: new Date(Date.now() - FAQ_REOPEN_DAYS * 86_400_000).toISOString(),
  });
  if (error) throw fail('start_faq_sets', error);
  if (data.full) {
    throw new FaqsError(409, 'open_limit', 'Too many pages wait for approval already.', {
      limit: MAX_OPEN_FAQ_PAGES,
      remaining: Math.max(0, MAX_OPEN_FAQ_PAGES - data.open),
    });
  }
  return { started: data.started, reopened: data.reopened, busy: data.busy };
}

/** A page's suggested questions put aside: the page can be asked for again. */
export async function discardSet(brandId, id, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('faq_sets')
    .update({ status: 'discarded', updated_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .eq('id', id)
    .in('status', ['review', 'failed'])
    .select('id');
  if (error) throw fail('faq_sets discard', error);
  if (!data?.length) {
    throw new FaqsError(409, 'not_in_review', 'These questions were approved already.');
  }
}

/** A person's own page added to the list. */
export async function addPage(brandId, page, { userId, db = supabaseAdmin } = {}) {
  const [row] = await ensurePages(brandId, [page], { userId, added: true, db });
  if (!row.added) {
    const { error } = await db.from('faq_pages').update({ added: true }).eq('id', row.id);
    if (error) throw fail('faq_pages update', error);
  }
  return { id: row.id, url: row.url, name: row.name, type: row.page_type };
}

/**
 * How many questions these pages answer already, read from the live pages
 * without a model (the list's "2 questions"), and kept. One that can't be
 * read has no count.
 */
export async function countQuestions(brandId, urls, { db = supabaseAdmin, read = readPage } = {}) {
  const rows = await ensurePages(
    brandId,
    urls.slice(0, PAGE_SIZE).map((url) => ({ url })),
    { db },
  );
  const site = await brandSite(db, brandId);
  const allowUrl = (url) => onBrandDomain(url.toString(), site);
  const counts = {};
  await settlePool(rows, 5, async (row) => {
    let count = null;
    try {
      count = (await read(row.url, { allowUrl })).questions.length;
    } catch (err) {
      logger.debug?.({ code: err?.code }, '[faqs] page not counted');
    }
    counts[row.url] = count;
    if (count === null) return;
    const { error } = await db
      .from('faq_pages')
      .update({ existing_count: count, checked_at: new Date().toISOString() })
      .eq('id', row.id);
    if (error) throw fail('faq_pages count', error);
  });
  return counts;
}

/** A question with its set, of a brand the caller checks; "not found" for a bad id. */
export async function itemById(id, { db = supabaseAdmin } = {}) {
  const parsed = z.guid().safeParse(id);
  if (!parsed.success) throw notFound();
  const { data, error } = await db
    .from('faq_items')
    .select('*, faq_sets!inner(id, status, page_id)')
    .eq('id', parsed.data)
    .maybeSingle();
  if (error) throw fail('faq_items read', error);
  if (!data) throw notFound();
  return data;
}

/** Whether a set's questions may be changed: before they are approved. */
const inReview = (item) => {
  if (item.faq_sets.status !== 'review') {
    throw new FaqsError(409, 'not_in_review', 'These questions were approved already.');
  }
};

async function updateItem(id, fields, db) {
  const { error } = await db
    .from('faq_items')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw fail('faq_items update', error);
}

/** A question's words changed by a person: what was measured was for the old ones, so its sources go. */
export async function editQuestion(item, value, { db = supabaseAdmin } = {}) {
  inReview(item);
  const question = questionText(value);
  if (!question) {
    throw new FaqsError(400, 'invalid_question', 'A question ends in a question mark.');
  }
  if (question === item.question) return;
  await updateItem(item.id, { question, sources: [{ type: 'you' }] }, db);
}

/**
 * A question taken out of the ones to publish. A spare takes its place when
 * there is one; else there is one fewer.
 */
export async function removeQuestion(item, { db = supabaseAdmin } = {}) {
  inReview(item);
  if (item.kind !== 'chosen') return;
  const items = (await itemRows([item.set_id], { db })).filter((i) => i.kind === 'spare');
  await updateItem(item.id, { kind: 'removed' }, db);
  if (items.length) await updateItem(items[0].id, { kind: 'chosen', position: item.position }, db);
}

/** A spare added to the ones to publish, while there is room. */
export async function addSpare(item, { db = supabaseAdmin } = {}) {
  inReview(item);
  if (item.kind !== 'spare') return;
  const chosen = (await itemRows([item.set_id], { db })).filter((i) => i.kind === 'chosen');
  if (chosen.length >= CHOSEN) {
    throw new FaqsError(409, 'full', `A page publishes ${CHOSEN} questions at most.`, {
      limit: CHOSEN,
    });
  }
  const position = chosen.reduce((max, i) => Math.max(max, i.position + 1), 0);
  await updateItem(item.id, { kind: 'chosen', position: Math.min(position, 99) }, db);
}

/** A published question kept, or not, when the page's FAQ is written again. */
export async function pinQuestion(item, pinned, { db = supabaseAdmin } = {}) {
  if (item.faq_sets.status !== 'published' || item.kind !== 'chosen') {
    throw new FaqsError(409, 'not_published', 'Only a published question can be kept.');
  }
  await updateItem(item.id, { pinned }, db);
}

/**
 * A person approves these pages' questions: the worker writes their answers,
 * and they count toward the month's content allowance, all or none.
 */
export async function approveSets(
  brandId,
  ids,
  { orgId, userId, db = supabaseAdmin, allowance = getFaqAllowance } = {},
) {
  const { limit, perContent, since, periodEnd } = await allowance(orgId);
  const { data, error } = await db.rpc('approve_faq_sets', {
    p_brand_id: brandId,
    p_set_ids: ids,
    p_user_id: userId,
    p_since: since,
    p_limit: limit,
    p_pages_per_content: perContent,
  });
  if (error) throw fail('approve_faq_sets', error);
  if (data === -1) {
    const remaining = await getFaqPagesLeft(orgId);
    throw new FaqsError(403, 'faq_limit', 'The month’s content allowance isn’t enough.', {
      limit,
      remaining,
      periodEnd,
    });
  }
  return { approved: data ?? 0 };
}

/** Whether a set's answers may be changed: once they are written, until its FAQ is published. */
const answersOpen = (item) => {
  if (!['ready', 'sent'].includes(item.faq_sets.status) || item.kind !== 'chosen') {
    throw new FaqsError(409, 'not_ready', 'These answers can’t be changed now.');
  }
};

/** An answer a person wrote or changed; an empty one leaves the question out of what is sent. */
export async function editAnswer(item, value, { db = supabaseAdmin } = {}) {
  answersOpen(item);
  const answer = clip(value, MAX_ANSWER_CHARS);
  await updateItem(
    item.id,
    answer
      ? {
          answer,
          answer_state: 'ready',
          answer_source: item.answer_source ?? 'you',
          edited: true,
        }
      : { answer: null, answer_state: 'needed', answer_source: null, edited: true },
    db,
  );
}

/** A question answered from the fact a person gives; it counts toward nothing. */
export async function answerFromFact(
  item,
  value,
  { orgId, userId, db = supabaseAdmin, write = writeFromFact } = {},
) {
  answersOpen(item);
  const fact = clip(value, MAX_FACT_CHARS);
  if (!fact) throw new FaqsError(400, 'invalid_fact', 'Write what the answer is.');
  const [{ data: brand, error }, { data: page, error: unread }, { bannedPhrases }] =
    await Promise.all([
      db
        .from('brands')
        .select('id, name, description, industry, language')
        .eq('id', item.brand_id)
        .single(),
      db.from('faq_pages').select('name, url').eq('id', item.faq_sets.page_id).single(),
      readBrandStandards(item.brand_id),
    ]);
  if (error || unread) throw fail('faq fact read', error ?? unread);
  const answer = await write(
    {
      question: item.question,
      fact,
      page,
      brandName: brand.name,
      language: brand.language,
      banned: bannedPhrases,
    },
    {
      orgId,
      userId,
      guard: healthGuard(brand, { texts: [brand.name, brand.description, fact].filter(Boolean) }),
    },
  );
  await updateItem(item.id, { answer, answer_state: 'ready', answer_source: 'you' }, db);
}

/** The sets with answers to download. */
const DOWNLOADABLE = ['ready', 'sending', 'sent', 'published'];

/**
 * The answers of these sets as one HTML file: what a reader sees and its
 * FAQPage data, a page after another. Marks them downloaded, so the live
 * page is looked at (published by hand).
 */
export async function downloadSets(brandId, ids, { db = supabaseAdmin } = {}) {
  const rows = await setRows(brandId, { ids, statuses: DOWNLOADABLE, db });
  const items = await itemRows(
    rows.map((r) => r.id),
    { db },
  );
  const pages = rows
    .map((row) => ({
      id: row.id,
      name: row.faq_pages.name,
      url: row.faq_pages.url,
      heading: row.heading,
      items: answered(items.filter((i) => i.set_id === row.id)),
    }))
    .filter((p) => p.items.length);
  if (!pages.length) throw new FaqsError(404, 'nothing_ready', 'No answers to download.');
  const { error } = await db
    .from('faq_sets')
    .update({ downloaded_at: new Date().toISOString() })
    .eq('brand_id', brandId)
    .in(
      'id',
      pages.map((p) => p.id),
    );
  if (error) throw fail('faq_sets update', error);
  return pages.length === 1
    ? { name: fileName(pages[0].name), html: faqBlock(pages[0].heading, pages[0].items) }
    : { name: fileName('all-pages'), html: manyBlocks(pages) };
}

/**
 * Asks for these pages' answers to be put in their site's draft. A page with
 * no answer isn't sent; one sent already is written over its own draft.
 */
export async function startSends(brandId, ids, { db = supabaseAdmin } = {}) {
  const rows = await setRows(brandId, { ids, statuses: ['ready', 'sent'], db });
  const items = await itemRows(
    rows.map((r) => r.id),
    { db },
  );
  const full = rows.filter((r) => answered(items.filter((i) => i.set_id === r.id)).length);
  if (!full.length) throw new FaqsError(409, 'nothing_ready', 'No answers to send.');
  const { data, error } = await db
    .from('faq_sets')
    .update({
      status: 'sending',
      error: null,
      attempts: 0,
      claimed_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('brand_id', brandId)
    .in(
      'id',
      full.map((r) => r.id),
    )
    .in('status', ['ready', 'sent'])
    .select('id');
  if (error) throw fail('faq_sets update', error);
  return { sending: (data ?? []).length };
}

/**
 * Where each page's answers can go as a draft: 'shopify' for a product of
 * the brand's store, else the connected site that takes drafts, or null
 * (download only). By set.
 */
export async function sendTargets(brandId, { db = supabaseAdmin } = {}) {
  const [rows, targets] = await Promise.all([
    setRows(brandId, { statuses: ['approved', 'ready', 'sending', 'sent'], db }),
    draftTargets(brandId, { db }),
  ]);
  const products = await shopifyProducts(
    brandId,
    rows.map((r) => r.faq_pages.product_id).filter(Boolean),
    targets.shopify,
    { db },
  );
  const cms = targets.connections[0]?.provider ?? null;
  return Object.fromEntries(
    rows.map((r) => [r.id, products.has(r.faq_pages.product_id) ? 'shopify' : cms]),
  );
}
