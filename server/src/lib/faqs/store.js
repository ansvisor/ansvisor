import { z } from 'zod';
import supabaseAdmin from '../../config/supabase.js';
import { selectInChunks } from '../chunked-in.js';
import { brandSite } from '../catalog/category-pages.js';
import { onBrandDomain } from '../audit/host.js';
import { settlePool } from '../concurrency.js';
import { logger } from '../logger.js';
import { readPage } from './page.js';
import { FaqsError, PAGE_SIZE, ensurePages, listPages } from './page-list.js';
import { CHOSEN } from './suggest.js';
import { questionText } from './text.js';

/**
 * The FAQ sets of a brand's pages as people see and change them (Content ›
 * FAQs, #3867). Every id here comes from a request, so each is read with the
 * brand the caller was checked for: another brand's is "not found".
 */

/** Pages one run takes. */
export const MAX_PAGES = 50;
/** A page's set in the works, by status. */
export const WORKING = ['queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent'];
/** Being worked on right now: nothing may change it. */
export const BUSY = ['queued', 'measuring', 'approved', 'sending'];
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
 * Asks for questions for these pages: a new set each, taken by the worker.
 * One being worked on is left as it is, and so is one with questions or
 * answers a person hasn't sent, unless they ask for new ones (`again`). A
 * published FAQ stays, and its pinned questions come along (suggest-run.js).
 */
export async function startSets(
  brandId,
  pages,
  { userId, again = false, db = supabaseAdmin } = {},
) {
  if (!pages.length || pages.length > MAX_PAGES) {
    throw new FaqsError(400, 'too_many', `Pick 1 to ${MAX_PAGES} pages.`, { limit: MAX_PAGES });
  }
  const rows = await ensurePages(brandId, pages, { userId, db });
  const pageIds = rows.map((r) => r.id);
  const { data: before, error } = await db
    .from('faq_sets')
    .select('id, page_id, status')
    .eq('brand_id', brandId)
    .in('page_id', pageIds)
    .in('status', [...WORKING, 'failed']);
  if (error) throw fail('faq_sets read', error);
  const kept = (s) => (again ? BUSY : WORKING).includes(s.status);
  const busy = new Set((before ?? []).filter(kept).map((s) => s.page_id));
  const done = (before ?? []).filter((s) => !kept(s)).map((s) => s.id);
  if (done.length) {
    const { error: closed } = await db
      .from('faq_sets')
      .update({ status: 'discarded', updated_at: new Date().toISOString() })
      .eq('brand_id', brandId)
      .in('id', done)
      .not('status', 'in', `(${BUSY.join(',')})`);
    if (closed) throw fail('faq_sets close', closed);
  }
  const ids = [];
  for (const pageId of pageIds.filter((id) => !busy.has(id))) {
    const { data, error: made } = await db
      .from('faq_sets')
      .insert({ brand_id: brandId, page_id: pageId, created_by: userId })
      .select('id')
      .maybeSingle();
    // Someone else asked for the page in the same moment: theirs goes on.
    if (made?.code === '23505') continue;
    if (made) throw fail('faq_sets insert', made);
    ids.push(data.id);
  }
  return { started: ids.length, busy: busy.size };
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
  await updateItem(item.id, { question, sources: [{ type: 'you' }], keyword: null }, db);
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
