import supabaseAdmin from '../../config/supabase.js';

/**
 * The Monday summary's proof line (Proof Engine PR 5): a brand's change the
 * impact ledger first proved last week — its first Improved verdict with
 * Medium or High confidence, as Reports counts them, measured that week —
 * the one with the largest effect, and how many there were. Read from the
 * ledger (ship_events, impact_measurements, 00421); nothing is measured here.
 */

/** Most of a brand's Improved changes measured in a week read for the line. */
const READ_MAX = 50;

const COUNTED = new Set(['medium', 'high']);

const numberOr = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/**
 * A measurement's first verdict that counts: the first checkpoint entry
 * (oldest first, as the job keeps them) that is Improved with Medium or High
 * confidence; null with none.
 */
export function firstProof(entries) {
  if (!Array.isArray(entries)) return null;
  return (
    entries.find(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        entry.outcome === 'improved' &&
        COUNTED.has(entry.confidence) &&
        numberOr(entry.effect) !== null,
    ) ?? null
  );
}

/**
 * The brand's changes first proven in [since, until), the largest effect
 * first; empty for none. The monthly summary reads a month of them.
 *
 * @returns {Promise<Array<{ title: string, actionId: string | null,
 *   metric: 'visibility' | 'citations', effect: number, low: number | null, high: number | null }>>}
 */
export async function readProven(brandId, since, until, db = supabaseAdmin) {
  const { data, error } = await db
    .from('ship_events')
    .select(
      'title, action_id, impact_measurements!inner(outcome, confidence, checkpoints_json, measured_at)',
    )
    .eq('brand_id', brandId)
    .eq('impact_measurements.outcome', 'improved')
    .in('impact_measurements.confidence', [...COUNTED])
    .gte('impact_measurements.measured_at', since)
    .limit(READ_MAX);
  if (error) throw new Error(`proven changes: ${error.message}`);
  const start = Date.parse(since);
  const end = Date.parse(until);
  const proven = [];
  for (const row of data ?? []) {
    const measurement = Array.isArray(row.impact_measurements)
      ? row.impact_measurements[0]
      : row.impact_measurements;
    const proof = firstProof(measurement?.checkpoints_json);
    const at = Date.parse(proof?.measured_at ?? '');
    // Proven before the window, and only measured again in it, isn't its news.
    if (!proof || !(at >= start && at < end)) continue;
    proven.push({
      title: row.title,
      actionId: row.action_id ?? null,
      metric: proof.metric === 'citations' ? 'citations' : 'visibility',
      effect: proof.effect,
      low: numberOr(proof.interval_low),
      high: numberOr(proof.interval_high),
    });
  }
  return proven.sort((a, b) => b.effect - a.effect);
}

/**
 * The brand's change first proven in [since, until), with the largest
 * effect, and how many were; null for none.
 *
 * @returns {Promise<null | { count: number, title: string, actionId: string | null,
 *   metric: 'visibility' | 'citations', effect: number, low: number | null, high: number | null }>}
 */
export async function readProvenWeek(brandId, since, until, db = supabaseAdmin) {
  const proven = await readProven(brandId, since, until, db);
  if (proven.length === 0) return null;
  return { count: proven.length, ...proven[0] };
}
