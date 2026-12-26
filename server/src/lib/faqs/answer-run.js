import supabaseAdmin from '../../config/supabase.js';
import { onBrandDomain } from '../audit/host.js';
import { brandSite } from '../catalog/category-pages.js';
import { settlePool } from '../concurrency.js';
import { healthGuard } from '../content-health.js';
import { readBrandStandards } from '../content-rules.js';
import { logger } from '../logger.js';
import { PlanLimitError, releaseFaqPage } from '../plan-guard.js';
import { writeAnswers } from './answer.js';
import { brandFactRows, pageFacts } from './facts.js';
import { MIN_TEXT_CHARS, readPage } from './page.js';
import { itemRows } from './store.js';
import { MAX_ATTEMPTS, brandRow, coded, errorCode, moveSet, pageRows } from './suggest-run.js';

/**
 * The worker's second job (Content › FAQs, #3867): the answers of a brand's
 * approved sets. A page counts toward the month's content allowance once
 * approved (approve_faq_sets, 00710), and no more when no answer came of it; its
 * questions then wait for approval again, as they were.
 */

const PAGES_AT_ONCE = 4;

/** What an answer may state about health, for this brand and page. */
export const guardFor = (brand, { html = '', facts = {} } = {}) =>
  healthGuard(brand, {
    html,
    texts: [brand.name, brand.description, facts.catalog, facts.brand].filter(Boolean),
  });

async function answerFor(set, ctx) {
  const { db, brand, pages, site, factRows, standards } = ctx;
  // The budget ended on a page before: this one waits for approval again.
  if (ctx.spent) throw ctx.spent;
  const page = pages.get(set.page_id);
  const chosen = (await itemRows([set.id], { db })).filter((i) => i.kind === 'chosen');
  // A pinned question came with its answer.
  const open = chosen.filter((i) => i.answer_state !== 'ready');
  let heading = set.heading;
  let written = 0;
  if (open.length) {
    let read = null;
    let unread = null;
    try {
      read = await ctx.read(page.url, { allowUrl: (url) => onBrandDomain(url.toString(), site) });
    } catch (err) {
      unread = err;
    }
    const facts = await pageFacts(page, factRows, { title: read?.title, db });
    if ((read?.text ?? '').length < MIN_TEXT_CHARS && !facts.catalog && !facts.brand) {
      throw unread ?? coded('no_text');
    }
    const result = await ctx.write(
      {
        page,
        text: read?.text ?? '',
        catalog: facts.catalog,
        brand: facts.brand,
        questions: open.map((i) => i.question),
        brandName: brand.name,
        language: brand.language,
        standards: standards.block,
        banned: standards.bannedPhrases,
      },
      {
        orgId: brand.organization_id,
        userId: set.approved_by ?? undefined,
        guard: guardFor(brand, { html: read?.html, facts }),
      },
    );
    heading = result.heading || heading;
    for (const [i, item] of open.entries()) {
      const answer = result.answers[i];
      if (answer) written += 1;
      const { error } = await db
        .from('faq_items')
        .update({
          answer: answer?.answer ?? null,
          answer_source: answer?.source ?? null,
          answer_state: answer ? 'ready' : 'needed',
          updated_at: new Date().toISOString(),
        })
        .eq('id', item.id);
      if (error) throw new Error(`faq_items update: ${error.message}`);
    }
  }
  if (!written) await ctx.release(set.id, { db });
  await moveSet(
    set,
    'approved',
    {
      status: 'ready',
      heading: heading || null,
      written_at: new Date().toISOString(),
      attempts: 0,
      error: null,
    },
    db,
  );
}

/** An approved set whose answers didn't come: back to approval, and it counts no more. */
export async function answersFailed(
  set,
  error,
  { db = supabaseAdmin, release = releaseFaqPage } = {},
) {
  if (await moveSet(set, 'approved', { status: 'review', attempts: 0, error }, db)) {
    await release(set.id, { db });
  }
}

export async function runAnswers(
  sets,
  { db = supabaseAdmin, read = readPage, write = writeAnswers, release = releaseFaqPage } = {},
) {
  if (!sets.length) return;
  const brandId = sets[0].brand_id;
  const [brand, pages, site, factRows, standards] = await Promise.all([
    brandRow(brandId, db),
    pageRows(
      sets.map((s) => s.page_id),
      db,
    ),
    brandSite(db, brandId),
    brandFactRows(brandId, { db }),
    readBrandStandards(brandId),
  ]);
  const ctx = { db, brand, pages, site, factRows, standards, read, write, release, spent: null };
  const outcomes = await settlePool(sets, PAGES_AT_ONCE, (set) =>
    answerFor(set, ctx).catch((err) => {
      if (err instanceof PlanLimitError) ctx.spent = err;
      throw err;
    }),
  );
  for (const [i, outcome] of outcomes.entries()) {
    if (outcome.status === 'fulfilled') continue;
    const err = outcome.reason;
    const error = errorCode(err);
    if (error === 'failed') {
      logger.warn(
        { err: { name: err?.name, message: err?.message }, set: sets[i].id },
        '[faqs] answers failed',
      );
      if (sets[i].attempts < MAX_ATTEMPTS) {
        await moveSet(sets[i], 'approved', {}, db);
        continue;
      }
    }
    await answersFailed(sets[i], error, { db, release });
  }
}
