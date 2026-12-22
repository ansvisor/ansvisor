/**
 * Backfill the Mentions Perception rollups (00231) from the answers' terms
 * already written (00161).
 *
 * Run: `node src/scripts/backfill-mention-terms-daily.js`
 *
 * Order on a deploy: 00231, then the server, then this, then 00237 (the read
 * that moves onto the rollups and doesn't fall back to the terms).
 *
 * Options via env:
 *   - MENTION_TERMS_BACKFILL_PAUSE   milliseconds between refresh calls
 *                                    (default 250)
 *   - MENTION_TERMS_BACKFILL_BRAND   limit the run to one brand id
 *
 * Covers every brand with terms. Idempotent and restartable:
 * `refresh_mention_terms_daily` is delete + insert per day range, a week per
 * call (MENTION_TERMS_ROLLUP_CHUNK_DAYS, about 5–8 s on the largest brand),
 * with a pause between calls because this shares the instance with live
 * dashboards. No answer text is read.
 */

import 'dotenv/config';
import supabaseAdmin from '../config/supabase.js';
import { allBrandIds } from '../lib/all-brand-ids.js';
import { refreshMentionTermsHistory, refreshPerceptionSnapshots } from '../lib/mentions-rollups.js';

const PAUSE_MS = Number.parseInt(process.env.MENTION_TERMS_BACKFILL_PAUSE ?? '250', 10);
const ONLY_BRAND = process.env.MENTION_TERMS_BACKFILL_BRAND ?? null;

async function main() {
  let brands;
  if (ONLY_BRAND) {
    const { data, error } = await supabaseAdmin.from('brands').select('id').eq('id', ONLY_BRAND);
    if (error) throw new Error(error.message);
    brands = data ?? [];
  } else {
    // Every brand: a plain select would stop at the API's 1,000 rows without saying so.
    brands = (await allBrandIds(supabaseAdmin)).map((id) => ({ id }));
  }

  let done = 0;
  let failed = 0;
  for (const brand of brands ?? []) {
    try {
      const chunks = await refreshMentionTermsHistory(brand.id, { pauseMs: PAUSE_MS });
      // The Perception tab's precomputed view (00241) reads the rebuilt rollups.
      if (chunks > 0) await refreshPerceptionSnapshots(brand.id);
      done++;
      console.log(
        chunks === 0
          ? `[${done}/${brands.length}] ${brand.id} — no terms, skipped`
          : `[${done}/${brands.length}] ${brand.id} — ${chunks} week(s)`,
      );
    } catch (err) {
      failed++;
      console.error(`FAILED ${brand.id}: ${err.message}`);
    }
  }
  console.log(`Backfill complete: ${done} brand(s), ${failed} failure(s).`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
