import { Router } from 'express';
import { z } from 'zod';
import { assertBrandAccess } from '../lib/access.js';
import { logContentWritten } from '../lib/activity-usage.js';
import {
  ADD_SIZE,
  CHECK_SIZE,
  FaqsError,
  MAX_ADDRESS,
  PAGE_SIZES,
  PAGE_TYPES,
} from '../lib/faqs/page-list.js';
import {
  MAX_PAGES,
  addPage,
  addPages,
  addSpare,
  answerFromFact,
  approveSets,
  countQuestions,
  downloadSets,
  editAnswer,
  discardSet,
  editQuestion,
  itemById,
  pagesWithState,
  pinQuestion,
  readSets,
  removeQuestion,
  sendTargets,
  setCounts,
  startSends,
  startSets,
} from '../lib/faqs/store.js';
import { MAX_CHECKS, checkLive, pageResults } from '../lib/faqs/live.js';
import { MAX_FACT_CHARS } from '../lib/faqs/answer.js';
import { MAX_ANSWER_CHARS, MAX_QUESTION_CHARS } from '../lib/faqs/text.js';
import { wakeFaqWorker } from '../lib/faqs/worker.js';
import { PlanLimitError } from '../lib/plan-guard.js';
import {
  contentFaqCheckLimiter,
  contentFaqEditLimiter,
  contentFaqRunLimiter,
} from '../middleware/rate-limiter.js';
import { assertWriter } from './catalog.js';

/**
 * Content › FAQs (#3867, lib/faqs): buyers' questions suggested for many of a
 * brand's pages at once and approved by a person. Members read; admins and
 * managers change. What takes long runs in the background (worker.js): these
 * answer at once and `status` says where it stands.
 *
 *   - GET  /api/content-faqs/pages?brandId&type&faq=none&search&offset&pageSize:
 *     the pages to pick from, each with where its FAQs stand, and how many
 *     there are of each kind;
 *   - POST /api/content-faqs/pages { brandId, url, type? }: an address added;
 *   - POST /api/content-faqs/pages/list { brandId, urls, type? }: a pasted list
 *     of them, each checked on its own;
 *   - POST /api/content-faqs/pages/check { brandId, urls }: how many
 *     questions these pages answer already, read live, no AI;
 *   - GET  /api/content-faqs/status?brandId: how many sets stand at each step;
 *   - GET  /api/content-faqs/sets?brandId&status=a,b: the sets with their questions;
 *   - POST /api/content-faqs/sets { brandId, pages }: questions asked for, those
 *     suggested already given back;
 *   - POST /api/content-faqs/sets/:id/discard { brandId }: a page's questions put aside;
 *   - PATCH /api/content-faqs/questions/:id { question }: a question reworded;
 *   - POST /api/content-faqs/questions/:id/remove: taken out, a spare takes its place;
 *   - POST /api/content-faqs/questions/:id/add: a spare added;
 *   - POST /api/content-faqs/sets/approve { brandId, ids }: these pages'
 *     questions approved, counted toward the month's content allowance (3
 *     pages use one); their answers are written in the background;
 *   - PATCH /api/content-faqs/answers/:id { answer }: an answer changed;
 *   - POST /api/content-faqs/answers/:id/write { fact }: an answer written
 *     from what the person says;
 *   - POST /api/content-faqs/sets/download { brandId, ids }: the answers as HTML;
 *   - POST /api/content-faqs/sets/send { brandId, ids }: the answers put in
 *     the site's draft, in the background; nothing is published;
 *   - GET  /api/content-faqs/targets?brandId: where each page's answers can go
 *     as a draft;
 *   - POST /api/content-faqs/sets/check { brandId, ids }: the live pages read
 *     now, for a FAQ the person has published;
 *   - POST /api/content-faqs/questions/:id/pin { pinned }: a published question
 *     kept when the FAQ is written again;
 *   - GET  /api/content-faqs/results?brandId&setId: what the page earned after.
 */

const router = Router();
const MAY = 'change FAQs';

function fail(req, res, err, what) {
  if (err instanceof FaqsError) {
    return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
  }
  if (err instanceof PlanLimitError) {
    return res.status(err.statusCode).json({ error: err.message, code: 'plan_limit' });
  }
  if (err?.status === 403 || err?.status === 404) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name, message: err?.message } }, what);
  return res.status(500).json({ error: 'Failed to update the FAQs', code: 'failed' });
}

/** A route: its input checked, its errors answered. */
const handle = (schema, from, what, run) => async (req, res) => {
  const parsed = schema.safeParse(req[from] ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    return res.json(await run(parsed.data, req));
  } catch (err) {
    return fail(req, res, err, `content faqs ${what} error`);
  }
};

const brandId = z.guid();
const pageUrl = z.string().min(1).max(MAX_ADDRESS);
const pageType = z.enum(PAGE_TYPES);

const listQuery = z.object({
  brandId,
  type: pageType.optional(),
  search: z.string().max(200).optional().default(''),
  /** 'none': only the pages known to have no FAQ. */
  faq: z.enum(['none']).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional().default(0),
  pageSize: z.coerce
    .number()
    .refine((n) => PAGE_SIZES.includes(n))
    .optional()
    .default(PAGE_SIZES[0]),
});

router.get(
  '/pages',
  handle(listQuery, 'query', 'pages', async (input, req) => {
    await assertBrandAccess(input.brandId, req.user.id);
    return pagesWithState(input.brandId, {
      type: input.type ?? null,
      noFaq: input.faq === 'none',
      search: input.search,
      offset: input.offset,
      pageSize: input.pageSize,
    });
  }),
);

const addBody = z.object({ brandId, url: pageUrl, type: pageType.optional() }).strict();

router.post(
  '/pages',
  contentFaqEditLimiter,
  handle(addBody, 'body', 'add page', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    const page = { url: input.url, type: input.type };
    return { page: await addPage(input.brandId, page, { userId: req.user.id }) };
  }),
);

// One too long to be an address is refused on its own, not with the whole list.
const addListBody = z
  .object({
    brandId,
    urls: z.array(z.string().max(10_000)).min(1).max(ADD_SIZE),
    type: pageType.optional(),
  })
  .strict();

router.post(
  '/pages/list',
  contentFaqEditLimiter,
  handle(addListBody, 'body', 'add pages', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    return addPages(input.brandId, input.urls, { type: input.type, userId: req.user.id });
  }),
);

const checkBody = z.object({ brandId, urls: z.array(pageUrl).min(1).max(CHECK_SIZE) }).strict();

router.post(
  '/pages/check',
  contentFaqCheckLimiter,
  handle(checkBody, 'body', 'check pages', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    return { counts: await countQuestions(input.brandId, input.urls) };
  }),
);

router.get(
  '/status',
  handle(z.object({ brandId }), 'query', 'status', async (input, req) => {
    await assertBrandAccess(input.brandId, req.user.id);
    return { counts: await setCounts(input.brandId) };
  }),
);

const STATUSES = [
  'queued',
  'measuring',
  'review',
  'approved',
  'ready',
  'sending',
  'sent',
  'published',
  'failed',
];
const setsQuery = z.object({
  brandId,
  status: z
    .string()
    .max(200)
    .transform((value) => value.split(','))
    .pipe(z.array(z.enum(STATUSES)).min(1)),
});

router.get(
  '/sets',
  handle(setsQuery, 'query', 'sets', async (input, req) => {
    await assertBrandAccess(input.brandId, req.user.id);
    return { sets: await readSets(input.brandId, { statuses: input.status }) };
  }),
);

const startBody = z
  .object({
    brandId,
    pages: z
      .array(z.object({ url: pageUrl, type: pageType.optional() }).strict())
      .min(1)
      .max(MAX_PAGES),
  })
  .strict();

router.post(
  '/sets',
  contentFaqRunLimiter,
  handle(startBody, 'body', 'start', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    const result = await startSets(input.brandId, input.pages, {
      userId: req.user.id,
    });
    if (result.started) wakeFaqWorker();
    return result;
  }),
);

const idsBody = z.object({ brandId, ids: z.array(z.guid()).min(1).max(MAX_PAGES) }).strict();

router.post(
  '/sets/approve',
  contentFaqRunLimiter,
  handle(idsBody, 'body', 'approve', async (input, req) => {
    const { orgId } = await assertWriter(input.brandId, req.user.id, MAY);
    const result = await approveSets(input.brandId, input.ids, { orgId, userId: req.user.id });
    if (result.approved) wakeFaqWorker();
    // The answers are written now: how many pages' (#3891).
    void logContentWritten({
      orgId,
      brandId: input.brandId,
      actorId: req.user.id,
      kind: 'faqs',
      count: result.approved,
    });
    return result;
  }),
);

router.post(
  '/sets/download',
  contentFaqEditLimiter,
  handle(idsBody, 'body', 'download', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    return downloadSets(input.brandId, input.ids);
  }),
);

router.post(
  '/sets/send',
  contentFaqRunLimiter,
  handle(idsBody, 'body', 'send', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, 'send FAQs to the site');
    const result = await startSends(input.brandId, input.ids);
    if (result.sending) wakeFaqWorker();
    return result;
  }),
);

router.get(
  '/targets',
  handle(z.object({ brandId }), 'query', 'targets', async (input, req) => {
    await assertBrandAccess(input.brandId, req.user.id);
    return { targets: await sendTargets(input.brandId) };
  }),
);

const liveBody = z.object({ brandId, ids: z.array(z.guid()).min(1).max(MAX_CHECKS) }).strict();

router.post(
  '/sets/check',
  contentFaqRunLimiter,
  handle(liveBody, 'body', 'check live', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    return checkLive(input.brandId, input.ids);
  }),
);

router.get(
  '/results',
  handle(z.object({ brandId, setId: z.guid() }), 'query', 'results', async (input, req) => {
    await assertBrandAccess(input.brandId, req.user.id);
    return pageResults(input.brandId, input.setId);
  }),
);

router.post(
  '/sets/:id/discard',
  contentFaqEditLimiter,
  handle(z.object({ brandId }).strict(), 'body', 'discard', async (input, req) => {
    await assertWriter(input.brandId, req.user.id, MAY);
    const id = z.guid().safeParse(req.params.id);
    if (!id.success) throw new FaqsError(404, 'not_found', 'Not found.');
    await discardSet(input.brandId, id.data);
    return { ok: true };
  }),
);

/** The question a request names, once the person may change its own brand's FAQs. */
async function ownItem(req) {
  const item = await itemById(req.params.id);
  const { orgId } = await assertWriter(item.brand_id, req.user.id, MAY);
  return Object.assign(item, { orgId });
}

/** The set a changed question is in, as it now stands. */
async function setOf(item) {
  const [set] = await readSets(item.brand_id, { ids: [item.set_id] });
  return { set: set ?? null };
}

const none = z.object({}).strict();
const questionBody = z
  .object({
    question: z
      .string()
      .min(1)
      .max(MAX_QUESTION_CHARS * 2),
  })
  .strict();

router.patch(
  '/questions/:id',
  contentFaqEditLimiter,
  handle(questionBody, 'body', 'edit question', async (input, req) => {
    const item = await ownItem(req);
    await editQuestion(item, input.question);
    return setOf(item);
  }),
);
router.post(
  '/questions/:id/remove',
  contentFaqEditLimiter,
  handle(none, 'body', 'remove question', async (_input, req) => {
    const item = await ownItem(req);
    await removeQuestion(item);
    return setOf(item);
  }),
);
router.post(
  '/questions/:id/add',
  contentFaqEditLimiter,
  handle(none, 'body', 'add question', async (_input, req) => {
    const item = await ownItem(req);
    await addSpare(item);
    return setOf(item);
  }),
);

const pinBody = z.object({ pinned: z.boolean() }).strict();

router.post(
  '/questions/:id/pin',
  contentFaqEditLimiter,
  handle(pinBody, 'body', 'pin question', async (input, req) => {
    const item = await ownItem(req);
    await pinQuestion(item, input.pinned);
    return setOf(item);
  }),
);

const answerBody = z.object({ answer: z.string().max(MAX_ANSWER_CHARS * 2) }).strict();

router.patch(
  '/answers/:id',
  contentFaqEditLimiter,
  handle(answerBody, 'body', 'edit answer', async (input, req) => {
    const item = await ownItem(req);
    await editAnswer(item, input.answer);
    return setOf(item);
  }),
);

const factBody = z
  .object({
    fact: z
      .string()
      .min(1)
      .max(MAX_FACT_CHARS * 2),
  })
  .strict();

router.post(
  '/answers/:id/write',
  contentFaqRunLimiter,
  handle(factBody, 'body', 'write answer', async (input, req) => {
    const item = await ownItem(req);
    await answerFromFact(item, input.fact, { orgId: item.orgId, userId: req.user.id });
    return setOf(item);
  }),
);

export default router;
