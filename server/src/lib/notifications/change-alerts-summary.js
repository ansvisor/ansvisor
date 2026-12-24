import supabaseAdmin from '../../config/supabase.js';
import { SUMMARY_ITEMS } from './change-alerts-email.js';

/**
 * Change alerts (00691) in the weekly and monthly summaries, the read (the
 * lines are change-alerts-email.js's changeLines): the brand's and
 * its competitors' sharp changes found over the period, the biggest few each
 * on its own line, worded as the change alerts e-mail words them, and the
 * rest counted. They state the change; they suggest no action.
 */

/** A database without 00691 yet: no changes. */
const MISSING = new Set(['42P01', 'PGRST205']);

/** Biggest first; the brand's own before a competitor's of the same size. */
const byWeight = (a, b) =>
  Math.abs(b.change) - Math.abs(a.change) ||
  Number(a.competitorId !== null) - Number(b.competitorId !== null);

/**
 * The brand's changes found from `from` to `to` (days, both included):
 * how many, the biggest SUMMARY_ITEMS, and the competitors' names. Changes
 * of a competitor no longer tracked are left out. Null with none.
 *
 * @returns {Promise<{ total: number, top: object[], competitors: Map<string, string> } | null>}
 */
export async function readChanges({ brandId, organizationId, from, to }) {
  const { data, error } = await supabaseAdmin
    .from('brand_change_alerts')
    .select(
      'day, platform, competitor_id, metric, time_window, current_value, baseline_value, change, current_answers',
    )
    .eq('brand_id', brandId)
    .eq('organization_id', organizationId)
    .gte('day', from)
    .lte('day', to);
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`brand_change_alerts: ${error.message}`);
  }
  const rows = data ?? [];
  if (rows.length === 0) return null;
  const ids = [...new Set(rows.map((row) => row.competitor_id).filter(Boolean))];
  const competitors = new Map();
  if (ids.length) {
    const { data: rivals, error: rivalsError } = await supabaseAdmin
      .from('competitors')
      .select('id, name')
      .eq('brand_id', brandId)
      .in('id', ids);
    if (rivalsError) throw new Error(`competitors: ${rivalsError.message}`);
    for (const rival of rivals ?? []) competitors.set(String(rival.id), rival.name);
  }
  const changes = rows
    .filter((row) => !row.competitor_id || competitors.has(String(row.competitor_id)))
    .map((row) => ({
      day: row.day,
      platform: row.platform,
      competitorId: row.competitor_id ? String(row.competitor_id) : null,
      metric: row.metric,
      window: row.time_window,
      current: Number(row.current_value),
      baseline: Number(row.baseline_value),
      change: Number(row.change),
      currentAnswers: Number(row.current_answers),
    }));
  if (changes.length === 0) return null;
  return {
    total: changes.length,
    top: [...changes].sort(byWeight).slice(0, SUMMARY_ITEMS),
    competitors,
  };
}
