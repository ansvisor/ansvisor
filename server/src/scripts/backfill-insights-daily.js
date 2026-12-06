/**
 * Backfill the Insights daily rollups (00066) from historical prompt_results,
 * by hand. The deployed server does the same on start
 * (lib/insights-backfill.js), so this is for a redo or a single brand.
 *
 * Run: `node src/scripts/backfill-insights-daily.js`
 *
 * Options via env:
 *   - INSIGHTS_BACKFILL_CHUNK_DAYS   days recomputed per refresh call
 *                                    (default 31)
 *   - INSIGHTS_BACKFILL_PAUSE        milliseconds between refresh calls
 *                                    (default 250)
 *   - INSIGHTS_BACKFILL_BRAND        limit the run to one brand id
 *   - INSIGHTS_BACKFILL_ALL=1        redo every brand, filled or not
 *
 * Ends by counting insights_prompt_daily rows the refresh has not rewritten
 * since 00587 (exit code 1 while any remain): Overview's cards and topic
 * views read the columns those rows are missing.
 */

import 'dotenv/config';
import supabaseAdmin from '../config/supabase.js';
import { BACKFILL_CHUNK_DAYS, backfillInsightsDaily } from '../lib/insights-backfill.js';

const CHUNK_DAYS = Number.parseInt(
  process.env.INSIGHTS_BACKFILL_CHUNK_DAYS ?? String(BACKFILL_CHUNK_DAYS),
  10,
);
const PAUSE_MS = Number.parseInt(process.env.INSIGHTS_BACKFILL_PAUSE ?? '250', 10);
const ONLY_BRAND = process.env.INSIGHTS_BACKFILL_BRAND ?? null;
const REDO_ALL = process.env.INSIGHTS_BACKFILL_ALL === '1';

async function main() {
  const { done, failed } = await backfillInsightsDaily({
    onlyBrand: ONLY_BRAND,
    redoAll: REDO_ALL,
    chunkDays: CHUNK_DAYS,
    pauseMs: PAUSE_MS,
    onBrand: (res) => {
      const at = `[${res.index}/${res.total}] ${res.brandId}`;
      if (res.error) console.error(`FAILED ${res.brandId}: ${res.error.message}`);
      else if (res.filled) console.log(`${at} — already filled, skipped`);
      else if (res.skipped) console.log(`${at} — no results, skipped`);
      else console.log(`${at} — ${res.firstDay}..${res.lastDay} in ${res.chunks} chunk(s)`);
    },
  });
  console.log(`Backfill complete: ${done} brand(s), ${failed} failure(s).`);
  if (failed > 0) process.exitCode = 1;

  // 00164, 00131 and 00587 added measures to insights_prompt_daily as
  // nullable columns: a row no refresh has rewritten since reads as NULL.
  // citation_links is the newest, so a row with it has all the others.
  const unfilled = supabaseAdmin
    .from('insights_prompt_daily')
    .select('brand_id', { count: 'exact', head: true })
    .is('citation_links', null);
  const { count, error: countError } = ONLY_BRAND
    ? await unfilled.eq('brand_id', ONLY_BRAND)
    : await unfilled;
  if (countError) throw new Error(countError.message);
  console.log(`insights_prompt_daily rows not yet rewritten: ${count ?? 0}`);
  if ((count ?? 0) > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
