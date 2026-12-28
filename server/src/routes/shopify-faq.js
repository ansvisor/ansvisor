import { Router } from 'express';
import { z } from 'zod';
import { assertBrandAccess } from '../lib/access.js';
import { logContentWritten } from '../lib/activity-usage.js';
import { PlanLimitError } from '../lib/plan-guard.js';
import {
  FaqError,
  MAX_ANSWER_CHARS,
  MAX_QUESTION_CHARS,
  deleteFaqRow,
  draftProductFaq,
  faqRowById,
  listProductFaqs,
  productFaq,
  publishProductFaq,
  updateFaqRow,
} from '../lib/shopify/faq.js';
import { catalogCategoryLimiter, catalogLimiter } from '../middleware/rate-limiter.js';
import { assertWriter } from './catalog.js';

/**
 * A Shopify store's product FAQ (#3811, lib/shopify/faq.js): the questions
 * the theme extension shows on its product pages. Members read them; admins
 * and managers draft, edit, approve and remove them. An approved question
 * changed here is written to the store at once; `publish` says whether the
 * store has it (or why not), and POST …/publish tries again.
 *
 *   - GET /api/catalog/shopify/faq?brandId=…&search=…&offset=…: a page of
 *     the brand's Shopify products with their questions;
 *   - POST /api/catalog/shopify/faq/draft { brandId, productId }: new drafts
 *     for a product, written by AI on the workspace's AI budget;
 *   - POST /api/catalog/shopify/faq/publish { brandId, productId }: its
 *     approved questions written to the store again;
 *   - PATCH /api/catalog/shopify/faq/:id { question?, answer?, status? }: a
 *     question edited, approved ('approved') or taken off ('draft');
 *   - DELETE /api/catalog/shopify/faq/:id: a question removed.
 */

const router = Router();

function fail(req, res, err, what) {
  if (err instanceof FaqError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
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
  return res.status(500).json({ error: 'Failed to update the product FAQ', code: 'failed' });
}

const listQuery = z.object({
  brandId: z.guid(),
  search: z.string().max(200).optional().default(''),
  offset: z.coerce.number().int().min(0).max(100_000).optional().default(0),
});

router.get('/', async (req, res) => {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    await assertBrandAccess(parsed.data.brandId, req.user.id);
    return res.json(
      await listProductFaqs(parsed.data.brandId, {
        search: parsed.data.search,
        offset: parsed.data.offset,
      }),
    );
  } catch (err) {
    return fail(req, res, err, 'shopify faq list error');
  }
});

const productBody = z.object({ brandId: z.guid(), productId: z.guid() }).strict();

router.post('/draft', catalogLimiter, async (req, res) => {
  const parsed = productBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    const { orgId } = await assertWriter(parsed.data.brandId, req.user.id, 'write product FAQs');
    const product = await draftProductFaq(parsed.data.brandId, parsed.data.productId, {
      orgId,
      userId: req.user.id,
    });
    const { brandId } = parsed.data;
    void logContentWritten({ orgId, brandId, actorId: req.user.id, kind: 'faqs' });
    return res.json({ product, publish: null });
  } catch (err) {
    return fail(req, res, err, 'shopify faq draft error');
  }
});

router.post('/publish', catalogCategoryLimiter, async (req, res) => {
  const parsed = productBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    await assertWriter(parsed.data.brandId, req.user.id, 'publish product FAQs');
    const publish = await publishProductFaq(parsed.data.brandId, parsed.data.productId);
    const product = await productFaq(parsed.data.brandId, parsed.data.productId);
    return res.json({ product, publish });
  } catch (err) {
    return fail(req, res, err, 'shopify faq publish error');
  }
});

const patchBody = z
  .object({
    question: z
      .string()
      .max(MAX_QUESTION_CHARS * 2)
      .optional(),
    answer: z
      .string()
      .max(MAX_ANSWER_CHARS * 2)
      .optional(),
    status: z.enum(['draft', 'approved']).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0);

router.patch('/:id', catalogCategoryLimiter, async (req, res) => {
  const parsed = patchBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid', code: 'invalid' });
  try {
    const row = await faqRowById(req.params.id);
    await assertWriter(row.brand_id, req.user.id, 'change product FAQs');
    const { republish } = await updateFaqRow(row, parsed.data, { userId: req.user.id });
    const publish = republish ? await publishProductFaq(row.brand_id, row.product_id) : null;
    return res.json({ product: await productFaq(row.brand_id, row.product_id), publish });
  } catch (err) {
    return fail(req, res, err, 'shopify faq update error');
  }
});

router.delete('/:id', catalogCategoryLimiter, async (req, res) => {
  try {
    const row = await faqRowById(req.params.id);
    await assertWriter(row.brand_id, req.user.id, 'change product FAQs');
    const { republish } = await deleteFaqRow(row);
    const publish = republish ? await publishProductFaq(row.brand_id, row.product_id) : null;
    return res.json({ product: await productFaq(row.brand_id, row.product_id), publish });
  } catch (err) {
    return fail(req, res, err, 'shopify faq delete error');
  }
});

export default router;
