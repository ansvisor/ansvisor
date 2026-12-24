import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * A brand's data version for the Visibility result cache: a few indexed
 * one-row lookups whose answers change whenever what the Visibility reads
 * return can change, so a cached result is keyed to the data it was read
 * from and a new tracking result simply misses.
 *
 *   - the brand's latest answer (prompt_results, idx_prompt_results_brand_created):
 *     a run's answers, a prompt analyzed the moment it was added, a webhook's
 *   - its latest completed run (tracking_runs_brand_completed_idx): the stamp
 *     moves the 24h window and folds the run's days into the daily rollups
 *   - its latest Perception snapshot (mentions_perception_snapshots, by brand):
 *     rewritten after a run, dropped when competitors or the name change; in
 *     the Perception read's key only, so the snapshot, written a while after
 *     the stamp, doesn't send every other read back to the database
 *   - its latest sentiment correction (idx_sentiment_overrides_brand): the
 *     correction rewrites that day's rollups in the same transaction
 *
 * The daily rollups are refreshed only after the run's stamp (and a first
 * run's while its answers land), so for SETTLE_MS after the latest answer or
 * stamp the brand is "settling": reads go live and nothing is stored, so a
 * result read before the rollups caught up is never kept under the new
 * version. A pre-warm the API server asks for once those rollups are
 * refreshed carries its word for it (settle-signal.ts) and may store sooner.
 *
 * Read with the service role, only after the caller's access check.
 */

/** How long after the latest answer or run stamp nothing is stored. */
export const SETTLE_MS = 15 * 60 * 1000;

/** How long a brand's version is reused within one server instance. */
export const VERSION_MEMO_MS = 10 * 1000;

export interface DataVersion {
  /** The key part every read takes: the answers, the run stamp and the corrections. */
  version: string;
  /** The Perception snapshot's, which only the Perception read takes. */
  perception: string;
  /** False while the rollups may still be catching up (SETTLE_MS). */
  settled: boolean;
  /** The brand's latest answer and latest run stamp, for a pre-warm's settle signal (settle-signal.ts). */
  resultAt: string | null;
  completedAt: string | null;
}

interface Markers {
  resultAt: string | null;
  completedAt: string | null;
  perceptionAt: string | null;
  overrideAt: string | null;
}

const memo = new Map<string, { at: number; markers: Promise<Markers> }>();

/** For tests: forget every memoized version. */
export function resetDataVersionMemo(): void {
  memo.clear();
}

/** Forget one brand's memoized version, so the next read looks again (a pre-warm after a stamp). */
export function forgetDataVersion(brandId: string): void {
  memo.delete(brandId);
}

async function latest(
  query: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  column: string,
): Promise<string | null> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const value = (data as Record<string, unknown> | null)?.[column];
  return typeof value === 'string' ? value : null;
}

function readMarkers(admin: SupabaseClient, brandId: string): Promise<Markers> {
  const newest = (table: string, column: string) =>
    admin
      .from(table)
      .select(column)
      .eq('brand_id', brandId)
      .order(column, { ascending: false })
      .limit(1)
      .maybeSingle();
  return Promise.all([
    latest(newest('prompt_results', 'created_at'), 'created_at'),
    latest(
      admin
        .from('tracking_runs')
        .select('completed_at')
        .eq('brand_id', brandId)
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      'completed_at',
    ),
    latest(newest('mentions_perception_snapshots', 'computed_at'), 'computed_at'),
    latest(newest('sentiment_overrides', 'created_at'), 'created_at'),
  ]).then(([resultAt, completedAt, perceptionAt, overrideAt]) => ({
    resultAt,
    completedAt,
    perceptionAt,
    overrideAt,
  }));
}

const settledSince = (at: string | null, now: number) => {
  if (!at) return true;
  const t = Date.parse(at);
  return Number.isNaN(t) || now - t >= SETTLE_MS;
};

/** The brand's data version. Throws when a lookup fails; the caller then reads live. */
export async function readDataVersion(
  admin: SupabaseClient,
  brandId: string,
  now: number = Date.now(),
): Promise<DataVersion> {
  let entry = memo.get(brandId);
  if (!entry || now - entry.at > VERSION_MEMO_MS) {
    const fresh = { at: now, markers: readMarkers(admin, brandId) };
    entry = fresh;
    memo.set(brandId, fresh);
    // A failed lookup is not reused.
    fresh.markers.catch(() => {
      if (memo.get(brandId) === fresh) memo.delete(brandId);
    });
    // Bounded: one entry a brand, dropped once stale.
    if (memo.size > 1000) {
      for (const [id, e] of memo) if (now - e.at > VERSION_MEMO_MS) memo.delete(id);
    }
  }
  const m = await entry.markers;
  return {
    version: [m.resultAt, m.completedAt, m.overrideAt].map((v) => v ?? '-').join('|'),
    perception: m.perceptionAt ?? '-',
    settled: settledSince(m.resultAt, now) && settledSince(m.completedAt, now),
    resultAt: m.resultAt,
    completedAt: m.completedAt,
  };
}
