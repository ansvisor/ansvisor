import supabaseAdmin from '../../config/supabase.js';
import { lastRuns, runRows } from './results.js';
import { unitId } from './unit.js';

/**
 * The latest finished run against the one before it: only the same prompt in
 * the same country on the same platform, read by the same personas under the same rules, so that
 * a difference comes from the AI answers. Stored results only.
 *
 * The caller has checked that the person may see the brand.
 */

/** Fewer points than this are never called a change. */
const LEAST = 5;

const COLUMNS =
  'id, prompt_id, prompt_text, region, platform, stage, shares, range_low, range_high, customers, engine_version, coefficients, readers:summary->audience';

const keyOf = (r) => `${r.platform} ${unitId(r.prompt_id ?? r.prompt_text, r.region)}`;
const rulesOf = (r) =>
  JSON.stringify([r.stage, r.readers, r.customers, r.engine_version, r.coefficients]);

/** Whether the two likely ranges are apart; a result without one can't tell. */
const apart = (a, b) =>
  [a, b].every((r) => r.range_low !== null && r.range_high !== null) &&
  (a.range_low > b.range_high || b.range_low > a.range_high);

/**
 * `results` has the latest run's predictions by id: `was`, the share before;
 * `change`, in whole points, 0 where the difference could be chance. One that
 * can't be compared is null. Null when there is no run before the latest.
 *
 * @param {{ id: string }} brand
 */
export async function readComparison(brand, { db = supabaseAdmin } = {}) {
  const [latest, before] = await lastRuns(brand, 2, db);
  if (!before) return null;
  const [rows, earlier] = await Promise.all(
    [latest, before].map((run) => runRows(brand, run.id, COLUMNS, db)),
  );
  const had = new Map(earlier.map((r) => [keyOf(r), r]));
  const shareOf = (r) => r.shares[brand.id] ?? 0;
  return {
    runId: latest.id,
    finishedAt: before.finished_at,
    results: Object.fromEntries(
      rows.map((row) => {
        const old = had.get(keyOf(row));
        if (!old || rulesOf(old) !== rulesOf(row)) return [row.id, null];
        const points = Math.round(shareOf(row)) - Math.round(shareOf(old));
        const clear = Math.abs(points) >= LEAST && apart(row, old);
        return [row.id, { was: shareOf(old), change: clear ? points : 0 }];
      }),
    ),
  };
}
