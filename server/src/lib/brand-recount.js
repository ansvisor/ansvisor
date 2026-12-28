/**
 * A brand's stored answers counted again after its names change: its name or
 * its other names (00575), saved in Settings › General. POST
 * /api/brands/:id/recount (brands.js) starts it after such a save.
 *
 * An answer's mentions are counted when it is saved, with the names the brand
 * had then. Renamed ("Lacoste (Eren)" → "Lacoste") or given other names, the
 * brand kept its old counts, and every page that reads them (Overview,
 * Mentions, Citations, Topics, Perception) showed the old figures. So the
 * last RECOUNT_DAYS of answers are counted again by today's parser
 * (mention-recount.js, as backfill-mention-counts.js does), a UTC day of
 * answers at a time; then the brand's rollups are refreshed for the days that
 * changed, a few days per call, and the web app is asked to drop the brand's
 * cached Visibility results (visibility-prewarm.js).
 *
 * In the background: the route answers 202 at once. One at a time per brand
 * on this server: a recount asked while one runs is run once more when it
 * ends, with the names as they are then, so the last save always counts.
 * Idempotent: a row whose counts don't change isn't written, so a recount
 * run twice writes nothing the second time, and one stopped part-way is
 * simply asked again. Never throws: it logs.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { readBrandAliases } from './brand-aliases-read.js';
import { readMergedCompetitors, withMergedNames } from './competitor-aliases.js';
import { recountRow } from './mention-recount.js';
import { addDays, dayChunks, refreshCitationsDaily } from './citations-rollups.js';
import { refreshInsightsDaily, utcDay } from './insights-rollups.js';
import { refreshMentionsDaily, refreshPerceptionSnapshots } from './mentions-rollups.js';
import { refreshLostSnapshot } from './lost-snapshot.js';
import { requestVisibilityCacheDrop } from './visibility-prewarm.js';

/** How many days of answers are counted again, today included. */
export const RECOUNT_DAYS = 90;

/** Answers read per page, within a day. */
export const RECOUNT_PAGE = 200;

/** Rows written side by side. */
const WRITE_CONCURRENCY = 10;

/** Days per rollup refresh call, as the history backfills chunk them. */
export const RECOUNT_ROLLUP_DAYS = 14;

/** A pause between pages, as this shares the database with live pages. */
export const RECOUNT_PAUSE_MS = 100;

/**
 * Counting an answer is work on the thread that serves every request: after
 * each one the thread is free for as long as it took, and at least this long.
 */
export const RECOUNT_ROW_PAUSE_MS = 1;

const ROW_COLUMNS =
  'id, created_at, response, citations, sentiment, mention_count, visibility_score, mention_position, mentioned_entity_count, competitor_mentions';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The inclusive UTC days a recount covers, ending today. */
export function recountRange(today = utcDay(), days = RECOUNT_DAYS) {
  return [addDays(today, -(days - 1)), today];
}

/**
 * The brand's names, domains and competitors, as tracking counts an answer
 * with them. Throws when one can't be read: counted without its domains or
 * competitors, every answer would lose those mentions and positions.
 */
async function brandContext(brandId) {
  const [brandRes, domainsRes, competitorsRes, aliases, merged] = await Promise.all([
    supabaseAdmin.from('brands').select('name').eq('id', brandId).maybeSingle(),
    supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', brandId),
    supabaseAdmin.from('competitors').select('id, name, domain').eq('brand_id', brandId),
    readBrandAliases(brandId),
    readMergedCompetitors(brandId),
  ]);
  for (const res of [brandRes, domainsRes, competitorsRes]) {
    if (res.error) throw new Error(res.error.message);
  }
  if (!brandRes.data) return null;
  return {
    brandInfo: {
      brandName: brandRes.data.name,
      domains: (domainsRes.data ?? []).map((d) => d.domain),
      aliases,
    },
    // With the names merged into each (00543), counted from their merge on.
    competitors: withMergedNames(competitorsRes.data ?? [], merged),
  };
}

/**
 * Counts one UTC day of the brand's answers again, adding what it writes to
 * `tally` as it goes (the rows, and the first and last day written), so a
 * page that fails later still leaves its day in it.
 */
async function recountDay(brandId, day, { brandInfo, competitors }, tally, pauseMs) {
  // Offset pages over a stable order: a write never changes which rows the
  // filter selects.
  for (let offset = 0; ; offset += RECOUNT_PAGE) {
    const { data: rows, error } = await supabaseAdmin
      .from('prompt_results')
      .select(ROW_COLUMNS)
      .eq('brand_id', brandId)
      .gte('created_at', `${day}T00:00:00Z`)
      .lt('created_at', `${addDays(day, 1)}T00:00:00Z`)
      .not('response', 'is', null)
      .order('id', { ascending: true })
      .range(offset, offset + RECOUNT_PAGE - 1);
    if (error) throw new Error(error.message);
    const changes = [];
    for (const row of rows ?? []) {
      const started = performance.now();
      const next = recountRow(row, brandInfo, competitors);
      if (next) changes.push({ id: row.id, next });
      // Never a page in one go: 200 answers held every other request for up to a minute.
      await sleep(Math.max(RECOUNT_ROW_PAUSE_MS, performance.now() - started));
    }
    for (let i = 0; i < changes.length; i += WRITE_CONCURRENCY) {
      await Promise.all(
        changes.slice(i, i + WRITE_CONCURRENCY).map(async ({ id, next }) => {
          const { error: writeError } = await supabaseAdmin
            .from('prompt_results')
            .update(next)
            .eq('id', id)
            .eq('brand_id', brandId);
          if (writeError) throw new Error(writeError.message);
          tally.written += 1;
          tally.first ??= day;
          tally.last = day;
        }),
      );
    }
    if (!rows || rows.length < RECOUNT_PAGE) break;
    if (pauseMs) await sleep(pauseMs);
  }
}

/**
 * The rollups every Visibility page reads, for the days given, a few days per
 * call: Insights (and the Topics sums kept with them, 00536), Citations,
 * Mentions (and their terms), then the Perception views and Lost this week's
 * stored view (00595). Resolves to whether all of them refreshed; never throws.
 */
async function refreshRecountedDays(brandId, dayFrom, dayTo) {
  let ok = true;
  for (const [from, to] of dayChunks(dayFrom, dayTo, RECOUNT_ROLLUP_DAYS)) {
    ok = (await refreshInsightsDaily(brandId, from, to)) && ok;
    ok = (await refreshCitationsDaily(brandId, from, to)) && ok;
    ok = (await refreshMentionsDaily(brandId, from, to)) && ok;
  }
  await refreshPerceptionSnapshots(brandId);
  await refreshLostSnapshot(brandId);
  return ok;
}

/**
 * Counts the brand's last `days` of answers again and refreshes what reads
 * them. Resolves to `{ written, dayFrom, dayTo, refreshed }` (`refreshed`
 * null when no row changed, so nothing was refreshed), or null when the brand
 * is gone or the recount failed (logged). Never throws.
 *
 * @param {string} brandId
 * @param {{ today?: string, days?: number, pauseMs?: number }} [options]
 */
export async function recountBrand(
  brandId,
  { today = utcDay(), days = RECOUNT_DAYS, pauseMs = RECOUNT_PAUSE_MS } = {},
) {
  const started = Date.now();
  const [dayFrom, dayTo] = recountRange(today, days);
  const tally = { written: 0, first: null, last: null };
  let failed = false;
  try {
    const context = await brandContext(brandId);
    if (!context) return null;
    for (const [day] of dayChunks(dayFrom, dayTo, 1)) {
      await recountDay(brandId, day, context, tally, pauseMs);
    }
  } catch (err) {
    failed = true;
    logger.error({ err, brandId }, '[brand-recount] recount failed part-way');
  }
  // Only the days whose answers changed (none: the rollups are as they were),
  // also when the recount stopped part-way, so what it wrote shows.
  const { written } = tally;
  const refreshed =
    written > 0 ? await refreshRecountedDays(brandId, tally.first, tally.last) : null;
  if (written > 0) requestVisibilityCacheDrop(brandId);
  logger.info(
    { brandId, written, dayFrom, dayTo, refreshed, failed, ms: Date.now() - started },
    '[brand-recount] answers counted again',
  );
  return failed ? null : { written, dayFrom, dayTo, refreshed };
}

/** Per brand on this server: the recount running, and whether to run it again. */
const running = new Map();

/**
 * Starts a recount of the brand's answers in the background, or, while one
 * runs, asks for one more once it ends. Returns at once: `started` false
 * when it was queued behind the running one; `done` settles when the brand
 * has no recount left to run (for tests), and never rejects.
 *
 * @param {string} brandId
 * @param {Parameters<typeof recountBrand>[1]} [options]
 * @returns {{ started: boolean, done: Promise<void> }}
 */
export function startBrandRecount(brandId, options) {
  const current = running.get(brandId);
  if (current) {
    current.again = true;
    return { started: false, done: current.done };
  }
  const state = { again: false, done: null };
  running.set(brandId, state);
  state.done = (async () => {
    try {
      do {
        state.again = false;
        await recountBrand(brandId, options);
      } while (state.again);
    } finally {
      running.delete(brandId);
    }
  })();
  return { started: true, done: state.done };
}

/** For tests: forget the recounts running. */
export function resetBrandRecounts() {
  running.clear();
}
