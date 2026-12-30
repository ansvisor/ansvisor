/**
 * Fill what the answers tracked before 00792 and 00793 don't have yet: where in
 * each answer your brand and its competitors first appear (mention_place,
 * #4241), and whether in a list, a sentence or a table (mention_forms, #4242),
 * read from the stored text by the rules new answers are written with.
 *
 * Run: `node src/scripts/backfill-answer-shape.js [--brand <id>] [--days <n>] [--dry-run]`
 *
 * Every brand by default, one at a time, and a UTC day at a time from the
 * newest back, so the default windows are ready first: --days 60 covers the
 * page's 30 days and the 30 before. Small indexed reads and one-row updates,
 * then that day's Mentions rollups are refreshed; never a long statement.
 *
 * Idempotent and resumable: a day whose rollups have nothing left to read is
 * passed over, so a run stopped anywhere is run again and goes on where it
 * stopped, and a day whose refresh failed is refreshed then. Only these are
 * written: counts, scores and sentiment stay as they are. A name today's rule
 * no longer finds in an answer that counted it is written 'unknown', which no
 * share counts, so its day can finish.
 *
 * --dry-run reads the same answers and writes nothing: it prints how many it
 * would write per brand, and a few of them. Try one brand first:
 *   node src/scripts/backfill-answer-shape.js --brand <id> --days 7 --dry-run
 *
 * Reads never wait for this: until a brand's days are filled, the page says
 * from which day it counts, and compares nothing.
 */
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import supabaseAdmin from '../config/supabase.js';
import { allBrandIds } from '../lib/all-brand-ids.js';
import { UNKNOWN_FORM } from '../lib/answer-forms.js';
import { brandContext } from '../lib/brand-recount.js';
import { addDays, dayChunks, resultDayBound } from '../lib/citations-rollups.js';
import { competitorsAt } from '../lib/merged-names.js';
import { parseResponse } from '../lib/response-parser.js';
import { requestVisibilityCacheDrop } from '../lib/visibility-prewarm.js';

const PAGE = 200;
const CONCURRENCY = 10;
const PAUSE_MS = 100;
/** Answers a dry run prints per brand. */
const SAMPLES = 3;

const ROW_COLUMNS =
  'id, created_at, response, citations, sentiment, mention_count, mention_place, mention_forms, competitor_mentions';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseArgs(argv) {
  const at = (flag) => {
    if (!argv.includes(flag)) return null;
    const value = argv[argv.indexOf(flag) + 1];
    // A flag with nothing after it would quietly run on every brand.
    if (!value || value.startsWith('--')) throw new Error(`${flag} takes a value`);
    return value;
  };
  const days = at('--days');
  if (days !== null && !/^[1-9]\d*$/.test(days)) throw new Error('--days takes a whole number');
  return {
    dryRun: argv.includes('--dry-run'),
    brand: at('--brand'),
    days: days === null ? null : Number(days),
  };
}

/** What a stored answer is missing, or null when there is nothing to write. */
export function shapeUpdate(row, brandInfo, trackedCompetitors) {
  const entries = Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [];
  const ownMissing = row.mention_count > 0 && !(row.mention_place && row.mention_forms);
  const missing = (entry) =>
    entry?.mention_count > 0 && !(entry.mention_place && entry.mention_forms);
  if (!ownMissing && !entries.some(missing)) return null;

  const metrics = parseResponse(
    { text: row.response ?? '', citations: Array.isArray(row.citations) ? row.citations : [] },
    brandInfo,
    row.sentiment ?? 'neutral',
    competitorsAt(trackedCompetitors, row.created_at),
  );
  const next = {};
  if (ownMissing) {
    next.mention_place = metrics.mentionPlace ?? 'unknown';
    next.mention_forms = metrics.mentionForms ?? [UNKNOWN_FORM];
  }
  if (entries.some(missing)) {
    const fresh = new Map(metrics.competitorMentions.map((m) => [m.competitor_id, m]));
    next.competitor_mentions = entries.map((entry) => {
      if (!missing(entry)) return entry;
      const m = fresh.get(entry.competitor_id);
      return {
        ...entry,
        mention_place: m?.mention_place ?? 'unknown',
        mention_forms: m?.mention_forms ?? [UNKNOWN_FORM],
      };
    });
  }
  return next;
}

/** Retry transient network failures: thrown, or an error with no code. */
async function withRetry(fn, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await fn();
      if (result?.error && !result.error.code && attempt < 4) {
        console.warn(`  retry ${attempt}/3 after error in ${label}: ${result.error.message}`);
        await sleep(attempt * 2000);
        continue;
      }
      return result;
    } catch (err) {
      if (attempt >= 4) throw err;
      console.warn(`  retry ${attempt}/3 after error in ${label}: ${err.message}`);
      await sleep(attempt * 2000);
    }
  }
}

/** Whether a day's rollups still hold mentions whose place or form wasn't read. */
export async function dayNeedsFilling(db, brandId, day) {
  for (const table of ['mentions_prompt_daily', 'mentions_competitor_daily']) {
    const { data, error } = await withRetry(
      () =>
        db
          .from(table)
          .select('day')
          .eq('brand_id', brandId)
          .eq('day', day)
          .gt('mention_answers', 0)
          .or('place_read.eq.0,form_read.eq.0')
          .limit(1),
      'rollup probe',
    );
    if (error) throw new Error(error.message);
    if (data?.length) return true;
  }
  return false;
}

/** One brand's day: every answer read a page at a time, the missing ones written. */
export async function fillDay(db, brandId, day, context, { dryRun, pauseMs = PAUSE_MS }, totals) {
  let after = null;
  for (;;) {
    const { data: rows, error } = await withRetry(() => {
      let query = db
        .from('prompt_results')
        .select(ROW_COLUMNS)
        .eq('brand_id', brandId)
        .gte('created_at', `${day}T00:00:00Z`)
        .lt('created_at', `${addDays(day, 1)}T00:00:00Z`);
      if (after) query = query.gt('id', after);
      return query.order('id', { ascending: true }).limit(PAGE);
    }, 'answers');
    if (error) throw new Error(error.message);
    if (!rows?.length) break;
    after = rows[rows.length - 1].id;
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
      await Promise.all(
        rows.slice(i, i + CONCURRENCY).map(async (row) => {
          const next = shapeUpdate(row, context.brandInfo, context.competitors);
          if (!next) return;
          if (dryRun) {
            if (totals.samples.length < SAMPLES) {
              const own = next.mention_place && [next.mention_place, ...next.mention_forms];
              totals.samples.push(`${row.id}: ${own ? own.join(', ') : 'competitors only'}`);
            }
          } else {
            const { error: writeError } = await withRetry(
              () => db.from('prompt_results').update(next).eq('id', row.id).eq('brand_id', brandId),
              'update',
            );
            if (writeError) throw new Error(writeError.message);
          }
          totals.written++;
        }),
      );
    }
    if (rows.length < PAGE) break;
    await sleep(pauseMs);
  }
  if (dryRun) return;
  const { error } = await withRetry(
    () => db.rpc('refresh_mentions_daily', { p_brand_id: brandId, p_day_from: day, p_day_to: day }),
    'rollup refresh',
  );
  if (error) throw new Error(error.message);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const brands = opts.brand ? [opts.brand] : await allBrandIds(supabaseAdmin);
  console.log(`[answer-shape] ${brands.length} brand(s)${opts.dryRun ? ' (dry run)' : ''}`);
  let failed = 0;
  for (const brandId of brands) {
    const totals = { written: 0, days: 0, samples: [] };
    try {
      const context = await brandContext(brandId);
      const [first, last] = await Promise.all([
        resultDayBound(brandId, true),
        resultDayBound(brandId, false),
      ]);
      if (!context || !first || !last) continue;
      const since = opts.days ? addDays(last, -(opts.days - 1)) : first;
      for (const [day] of dayChunks(since > first ? since : first, last, 1).reverse()) {
        if (!(await dayNeedsFilling(supabaseAdmin, brandId, day))) continue;
        await fillDay(supabaseAdmin, brandId, day, context, opts, totals);
        totals.days++;
        await sleep(PAUSE_MS);
      }
      if (totals.written && !opts.dryRun) await requestVisibilityCacheDrop(brandId);
    } catch (err) {
      // The next brand still runs; this one goes on from here next time.
      failed++;
      console.error(`  ${brandId} failed: ${err.message}`);
    }
    console.log(
      `  ${brandId}: ${totals.written} answer(s) ${opts.dryRun ? 'to write' : 'written'} over ${totals.days} day(s)`,
    );
    for (const line of totals.samples) console.log(`    ${line}`);
  }
  console.log(`[answer-shape] done${failed ? `, ${failed} brand(s) failed: run it again` : ''}`);
  return failed ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error('[answer-shape] failed:', err);
      process.exit(1);
    },
  );
}
