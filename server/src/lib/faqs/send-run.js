import supabaseAdmin from '../../config/supabase.js';
import { settlePool } from '../concurrency.js';
import { logger } from '../logger.js';
import { answered } from './render.js';
import { draftTargets, sendErrorCode, sendFaq, shopifyProducts } from './send.js';
import { SendError } from './merge.js';
import { itemRows } from './store.js';
import { moveSet, pageRows } from './suggest-run.js';

/**
 * The worker's third job (Content › FAQs, #3867): the brand's sets being
 * sent, each put in its site's draft. One at a time: a site's own limits, and
 * two pages can be the same item. A send that fails goes back to its answers
 * with why, and isn't tried again on its own: a person sends it.
 */

/** What Ansvisor put on this page before, as it was sent (external.sent), this set's own too. */
async function earlierItems(set, db) {
  const { data, error } = await db
    .from('faq_sets')
    .select('external, sent_at')
    .eq('page_id', set.page_id)
    .not('sent_at', 'is', null);
  if (error) throw new Error(`faq_sets read: ${error.message}`);
  return (data ?? []).flatMap((s) => (Array.isArray(s.external?.sent) ? s.external.sent : []));
}

export const sendFailed = (set, error, { db = supabaseAdmin } = {}) =>
  moveSet(set, 'sending', { status: 'ready', attempts: 0, error }, db);

export async function runSends(sets, { db = supabaseAdmin, send = sendFaq } = {}) {
  if (!sets.length) return;
  const brandId = sets[0].brand_id;
  const pages = await pageRows(
    sets.map((s) => s.page_id),
    db,
  );
  const targets = await draftTargets(brandId, { db });
  const products = await shopifyProducts(
    brandId,
    [...pages.values()].map((p) => p.product_id).filter(Boolean),
    targets.shopify,
    { db },
  );
  await settlePool(sets, 1, async (set) => {
    try {
      const items = answered(await itemRows([set.id], { db }));
      if (!items.length) throw new SendError('nothing_ready');
      const { target, external } = await send(
        pages.get(set.page_id),
        { heading: set.heading, items, earlierItems: await earlierItems(set, db) },
        { targets, products, userId: set.approved_by, db },
      );
      await moveSet(
        set,
        'sending',
        {
          status: 'sent',
          attempts: 0,
          error: null,
          target,
          external: { ...external, sent: items },
          sent_at: new Date().toISOString(),
        },
        db,
      );
    } catch (err) {
      const error = sendErrorCode(err);
      if (error === 'failed') {
        logger.warn(
          { err: { name: err?.name, code: err?.code }, set: set.id },
          '[faqs] send failed',
        );
      }
      await sendFailed(set, error, { db });
    }
  });
}
