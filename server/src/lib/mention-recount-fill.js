/**
 * Stored answers counted again after the way mentions are counted changes.
 *
 * On the deployed server's start, every brand whose answers were last counted
 * with an older version than MENTION_COUNT_VERSION has its last 90 days
 * counted again (brand-recount.js: a day of answers at a time, only changed
 * rows written, then its rollups refreshed), one brand after another, in the
 * background. Without it every trend would show a step on the day of the
 * change, and the change alerts would take it for a real one.
 *
 * Resumable: a brand is noted in mention_recounts (00757) once it is done, so
 * a restart goes on with the rest, and with every brand done a start costs
 * two reads. A brand that failed is tried again on the next start.
 *
 * Raise the version in the PR that changes what response-parser.js counts.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { recountBrand } from './brand-recount.js';

/**
 * 1: a mention counted once, AI Mode's sources left out, sites by their first part.
 * 2: a site's first part that opens a page's name ("Acme Istanbul Flats").
 */
export const MENTION_COUNT_VERSION = 2;

/** A pause between brands, as this shares the database with live pages. */
export const BRAND_PAUSE_MS = 1000;

/** Rows a read returns at most. */
const PAGE = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every row of a small table's columns, a page at a time. */
async function readAll(table, columns, key) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .select(columns)
      .order(key, { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return out;
  }
}

/**
 * Counts every brand not at `version` again. Resolves to
 * `{ brands, done, written, failed }`.
 */
export async function recountOldMentions({
  version = MENTION_COUNT_VERSION,
  pauseMs = BRAND_PAUSE_MS,
} = {}) {
  // Read first: without the table (00757 not applied) no brand is touched, as
  // each start would count them all again.
  const counted = new Map(
    (await readAll('mention_recounts', 'brand_id, version', 'brand_id')).map((row) => [
      row.brand_id,
      row.version,
    ]),
  );
  const brands = await readAll('brands', 'id', 'id');
  const waiting = brands.filter(({ id }) => (counted.get(id) ?? 0) < version);

  const res = { brands: waiting.length, done: 0, written: 0, failed: 0 };
  for (const { id } of waiting) {
    // Null when it failed part-way or the brand is gone; both are logged there.
    const recount = await recountBrand(id);
    if (recount && recount.refreshed !== false) {
      const { error } = await supabaseAdmin
        .from('mention_recounts')
        .upsert(
          { brand_id: id, version, counted_at: new Date().toISOString() },
          { onConflict: 'brand_id' },
        );
      if (error) logger.warn({ err: error, brandId: id }, '[mention-recount-fill] not noted');
      res.done += 1;
      res.written += recount.written;
    } else {
      res.failed += 1;
    }
    if (pauseMs) await sleep(pauseMs);
  }
  return res;
}

/** The recount in progress, if any. */
let inFlight = null;

/** Starts the recount in the background. Never overlaps with itself, never throws. */
export function recountOldMentionsOnStart(options) {
  if (inFlight) return inFlight;
  inFlight = recountOldMentions(options)
    .then((res) => {
      if (res.brands > 0) logger.info(res, '[mention-recount-fill] complete');
      return res;
    })
    .catch((err) => {
      logger.error({ err }, '[mention-recount-fill] stopped');
      return null;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
