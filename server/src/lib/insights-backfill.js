/**
 * Backfill the Insights daily rollups (00066) from historical prompt_results.
 *
 * Two callers:
 *   - the deployed server, on start (fillInsightsRollupsOnStart): so columns
 *     a migration adds to the rollups (00587's first_place_answers and
 *     citation_links, which Overview's Named first and Citation share cards
 *     read) fill for the whole history without anyone running a script
 *   - `node src/scripts/backfill-insights-daily.js`, by hand
 *
 * Covers every brand with results, including cancelled orgs, deliberately:
 * the read path switches for everyone at once, and a reactivated account
 * whose history was skipped would open an empty dashboard.
 *
 * Idempotent and restartable. `refresh_insights_daily` is delete + insert
 * per day range, one refresh per brand at a time (an advisory lock), so an
 * interrupted run can simply be started again. A brand whose rollups are all
 * rewritten since the newest columns (00587) is skipped, so a restart picks
 * up where the last run stopped; at worst it redoes the chunks of the brand
 * it was on. Chunked by calendar month so no single call parses more than
 * ~31 days of competitor jsonb, with a pause between calls because this
 * shares the instance with live dashboards.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { refreshInsightsDaily, utcDay } from './insights-rollups.js';

/** Days recomputed per refresh call. */
export const BACKFILL_CHUNK_DAYS = 31;

/** Pause between refresh calls on start: slower than by hand, as dashboards are live. */
export const START_PAUSE_MS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return utcDay(d.toISOString());
}

/** UTC day of a brand's first/last result, or null when it has none. */
async function resultDayBound(brandId, ascending) {
  const { data, error } = await supabaseAdmin
    .from('prompt_results')
    .select('created_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending })
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.created_at ? utcDay(data[0].created_at) : null;
}

/** Whether the brand has a row in `table`, optionally one still NULL in `column`. */
async function hasRow(table, brandId, nullColumn) {
  let query = supabaseAdmin.from(table).select('brand_id').eq('brand_id', brandId);
  if (nullColumn) query = query.is(nullColumn, null);
  const { data, error } = await query.limit(1);
  if (error) throw new Error(error.message);
  return (data?.length ?? 0) > 0;
}

/**
 * A brand is done when it has rollups and none was written before 00587
 * (citation_links NULL). A brand with no rollups at all is not known to be.
 * citation_links is the newest column, so a row with it has all the others.
 */
async function brandIsFilled(brandId) {
  if (!(await hasRow('insights_brand_daily', brandId))) return false;
  for (const table of ['insights_brand_daily', 'insights_prompt_daily']) {
    if (await hasRow(table, brandId, 'citation_links')) return false;
  }
  return true;
}

/**
 * Refresh one brand's whole history, month by month, unless it is already
 * filled (or `redoAll`). Throws when a refresh fails.
 */
export async function backfillBrand(
  brandId,
  { chunkDays = BACKFILL_CHUNK_DAYS, pauseMs = 250, redoAll = false } = {},
) {
  if (!redoAll && (await brandIsFilled(brandId))) return { chunks: 0, skipped: true, filled: true };
  const firstDay = await resultDayBound(brandId, true);
  if (!firstDay) return { chunks: 0, skipped: true };
  const lastDay = await resultDayBound(brandId, false);

  let chunks = 0;
  for (let from = firstDay; from <= lastDay; from = addDays(from, chunkDays)) {
    const end = addDays(from, chunkDays - 1);
    const to = end < lastDay ? end : lastDay;
    const ok = await refreshInsightsDaily(brandId, from, to);
    if (!ok) throw new Error(`refresh failed for ${brandId} ${from}..${to}`);
    chunks++;
    await sleep(pauseMs);
  }
  return { chunks, skipped: false, firstDay, lastDay };
}

/**
 * Backfill every brand (or `onlyBrand`), one after another. A brand that
 * fails is counted and the rest go on. `onBrand` hears each brand's outcome.
 * Resolves to { brands, done, filled, failed }.
 */
export async function backfillInsightsDaily({
  onlyBrand = null,
  redoAll = false,
  chunkDays = BACKFILL_CHUNK_DAYS,
  pauseMs = 250,
  onBrand = () => {},
} = {}) {
  const query = supabaseAdmin.from('brands').select('id');
  const { data: brands, error } = onlyBrand ? await query.eq('id', onlyBrand) : await query;
  if (error) throw new Error(error.message);

  let done = 0;
  let filled = 0;
  let failed = 0;
  for (const brand of brands ?? []) {
    try {
      const res = await backfillBrand(brand.id, { chunkDays, pauseMs, redoAll });
      done++;
      if (!res.skipped) filled++;
      onBrand({ brandId: brand.id, index: done + failed, total: brands.length, ...res });
    } catch (err) {
      failed++;
      onBrand({ brandId: brand.id, index: done + failed, total: brands.length, error: err });
    }
  }
  return { brands: brands?.length ?? 0, done, filled, failed };
}

/** The fill in progress, if any. */
let startFillInFlight = null;

/**
 * On the deployed server's start: fill the rollups of every brand a
 * migration's new columns left empty, in the background. Once every brand
 * is filled it costs a few one-row reads per brand and refreshes nothing.
 * Never overlaps with itself and never throws: a brand that failed is
 * picked up on the next start, and the nightly sweep keeps the recent days
 * filled meanwhile.
 */
export function fillInsightsRollupsOnStart({ pauseMs = START_PAUSE_MS } = {}) {
  if (startFillInFlight) return startFillInFlight;
  startFillInFlight = backfillInsightsDaily({
    pauseMs,
    onBrand: ({ brandId, error }) => {
      if (error) logger.warn({ err: error, brandId }, '[insights-backfill] brand failed');
    },
  })
    .then((res) => {
      if (res.filled + res.failed > 0) logger.info(res, '[insights-backfill] start fill complete');
      return res;
    })
    .catch((err) => {
      logger.error({ err }, '[insights-backfill] start fill crashed');
      return null;
    })
    .finally(() => {
      startFillInFlight = null;
    });
  return startFillInFlight;
}
