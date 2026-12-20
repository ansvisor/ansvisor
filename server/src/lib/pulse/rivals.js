import supabaseAdmin from '../../config/supabase.js';

/**
 * Who passed you and whom you passed last week (value-prop plan item 9).
 *
 * A weekly pulse (metrics.js, windowDays 7) already compares each tracked
 * competitor's 7-day visibility score with the brand's, against the 7 days
 * before: one below you then and above you now is a `competitor_crossed`
 * warning, one the other way a `competitor_overtaken` highlight. Both are
 * week-over-week, so never a one-day swing. This puts them side by side for
 * the e-mails, the widest gap first.
 */

/** A competitor's id from a pulse item's key (`competitor_crossed:<id>`). */
const idOf = (key) => String(key ?? '').slice(String(key ?? '').indexOf(':') + 1) || null;

const named = (item) => typeof item.competitorName === 'string' && item.competitorName.trim();

/**
 * @param {{ highlights?: object[], warnings?: object[] } | null | undefined} metrics
 * @returns {{ passedYou: Array<{ id: string, name: string, theirs: number, yours: number }>,
 *   youPassed: Array<{ id: string, name: string, theirs: number, yours: number }> }}
 */
export function weekRivals(metrics) {
  const rival = (item) => ({
    id: idOf(item.key),
    name: item.competitorName.trim(),
    theirs: Number(item.competitorRate ?? 0),
    yours: Number(item.brandRate ?? 0),
  });
  const passedYou = (metrics?.warnings ?? [])
    .filter((w) => w.type === 'competitor_crossed' && named(w))
    .map(rival)
    .sort((a, b) => b.theirs - b.yours - (a.theirs - a.yours));
  const youPassed = (metrics?.highlights ?? [])
    .filter((h) => h.type === 'competitor_overtaken' && named(h))
    .map(rival)
    .sort((a, b) => b.yours - b.theirs - (a.yours - a.theirs));
  return { passedYou, youPassed };
}

/**
 * The open "Recover ground lost to …" action for a competitor that passed the
 * brand (rule R07, from its competitor_crossed signal); null when there is none
 * yet. Both ids come from our own rows, never from a model.
 */
export async function recoverActionId(brandId, competitorId) {
  if (!competitorId) return null;
  const { data, error } = await supabaseAdmin
    .from('signals')
    .select('action_id')
    .eq('brand_id', brandId)
    .eq('dedup_key', `competitor_crossed:${competitorId}`)
    .in('status', ['new', 'acknowledged'])
    .not('action_id', 'is', null)
    .order('last_detected_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.action_id ?? null;
}
