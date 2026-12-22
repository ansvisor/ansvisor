import supabaseAdmin from '../config/supabase.js';
import { getPlan, hasFeature, isCloud, isSubscriptionActive } from '../config/plans.js';

/** Rows a read pages through at a time (PostgREST's default ceiling). */
const PAGE = 1000;

/**
 * The brands the nightly run looks at: the active ones (a paused brand,
 * is_active = false, is the person's own stop: it should not spend Cloro or
 * LLM credits daily), never a demo brand (00380), whose answers are the
 * sample the demo generator writes. Their plan and prompts are checked
 * after, brand by brand. Returns the query's own { data, error }.
 *
 * With each brand's time zone (00627): on the cloud a brand that has one
 * runs at about 03:00 there (local-tracking.js), not in the 02:00 UTC batch.
 */
export function listDailyTrackingBrands() {
  return supabaseAdmin
    .from('brands')
    .select('id, organization_id, tracking_time_zone')
    .eq('is_active', true)
    .eq('is_demo', false);
}

/**
 * The brands with a daily tracking time zone (00627), for the hourly
 * scheduler: active, not demo, as the nightly run reads them, with when each
 * last started its daily run. Every page of them. Throws when a page can't
 * be read: the hour starts nothing, and the next hour reads them again.
 *
 * @returns {Promise<{ id: string, organization_id: string, tracking_time_zone: string, daily_tracking_at: string | null }[]>}
 */
export async function listZonedTrackingBrands() {
  const brands = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('id, organization_id, tracking_time_zone, daily_tracking_at')
      .eq('is_active', true)
      .eq('is_demo', false)
      .not('tracking_time_zone', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`zoned brands: ${error.message}`);
    brands.push(...(data ?? []));
    if (!data || data.length < PAGE) return brands;
  }
}

/**
 * Claim the brand's daily run for `now` (brands.daily_tracking_at, 00627):
 * set only while the column still holds what the scheduler read, so of two
 * servers, or two hours, that read the same brand, one starts it. Returns
 * whether this one did; a failed write claims nothing.
 *
 * @param {{ id: string, daily_tracking_at: string | null }} brand as read
 * @param {Date} now
 * @returns {Promise<boolean>}
 */
export async function claimDailyRun(brand, now) {
  let query = supabaseAdmin
    .from('brands')
    .update({ daily_tracking_at: now.toISOString() })
    .eq('id', brand.id);
  query = brand.daily_tracking_at
    ? query.eq('daily_tracking_at', brand.daily_tracking_at)
    : query.is('daily_tracking_at', null);
  const { data, error } = await query.select('id');
  if (error) throw new Error(`claim daily run: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * Give back a claim whose run couldn't be queued: the column goes back to
 * what it held, unless something has claimed it since, so the next hour in
 * the brand's window tries again.
 *
 * @param {{ id: string, daily_tracking_at: string | null }} brand as read before the claim
 * @param {Date} claimedAt the claim's `now`
 */
export async function releaseDailyRun(brand, claimedAt) {
  const { error } = await supabaseAdmin
    .from('brands')
    .update({ daily_tracking_at: brand.daily_tracking_at ?? null })
    .eq('id', brand.id)
    .eq('daily_tracking_at', claimedAt.toISOString());
  if (error) throw new Error(`release daily run: ${error.message}`);
}

/**
 * Whether a brand's daily run should start: its workspace has an active or
 * trialing plan (every brand off the cloud) with daily monitoring, and the
 * brand has active prompts. `orgPlanCache` keeps each workspace's plan for
 * one pass. Shared by the 02:00 UTC batch and the hourly scheduler of the
 * brands with a time zone (lib/local-tracking.js), and by the tracking
 * health check (health/tracking-health.js), so a brand the run skips on
 * purpose is never reported as late.
 */
export async function dailyRunEligible(brand, orgPlanCache) {
  if (!(brand.organization_id in orgPlanCache)) {
    if (!isCloud()) {
      orgPlanCache[brand.organization_id] = getPlan('self_hosted');
    } else {
      const { data: org } = await supabaseAdmin
        .from('organizations')
        .select('plan, subscription_status')
        .eq('id', brand.organization_id)
        .single();
      // Skip orgs without an active or trialing Stripe subscription.
      // Previously this fell back to starter limits, which silently kept
      // running daily monitoring (and Cloro / AI provider spend) for
      // unsubscribed signups.
      if (!isSubscriptionActive(org?.subscription_status)) {
        orgPlanCache[brand.organization_id] = null;
      } else {
        orgPlanCache[brand.organization_id] = getPlan(org.plan);
      }
    }
  }

  const plan = orgPlanCache[brand.organization_id];
  if (!plan) return false; // unsubscribed → skip silently
  if (!hasFeature(plan, 'daily_monitoring')) return false;

  const { count } = await supabaseAdmin
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
    .eq('prompt_sets.brand_id', brand.id)
    .eq('is_active', true);

  return (count || 0) > 0;
}
