import supabaseAdmin from '../../config/supabase.js';

/**
 * The free page's day of answers and its limits (00707), and the comparisons
 * of two sites kept for their links (00712). Service-role only.
 */

const fail = (what, error) => {
  throw new Error(`readiness ${what}: ${error.message}`);
};

export function readinessStore(db = supabaseAdmin) {
  return {
    /** What this check is answered with (00707 readiness_claim). */
    async claim(domain, visitor, limits) {
      const { data, error } = await db.rpc('readiness_claim', {
        p_domain: domain,
        p_visitor: visitor,
        p_hourly: limits.hourly,
        p_daily: limits.daily,
        p_at_once: limits.atOnce,
        p_lease_seconds: limits.leaseSeconds,
      });
      if (error) fail('claim', error);
      return data;
    },

    /** Stores the answer, while the read is still the claim's. */
    async finish(domain, claim, { status, result }) {
      const { error } = await db
        .from('readiness_checks')
        .update({ status, result })
        .eq('domain', domain)
        .eq('claim', claim)
        .eq('status', 'reading');
      if (error) fail('finish', error);
    },

    /** The domain's stored answer, or null while it is being read. */
    async answer(domain) {
      const { data, error } = await db
        .from('readiness_checks')
        .select('status, result, claim, created_at')
        .eq('domain', domain)
        .maybeSingle();
      if (error) fail('answer', error);
      return data && data.status !== 'reading' ? data : null;
    },

    /** What a comparison of two sites is answered with (00712 readiness_compare_claim). */
    async claimPair(sites, visitor, limits) {
      const { data, error } = await db.rpc('readiness_compare_claim', {
        p_sites: sites,
        p_visitor: visitor,
        p_hourly: limits.hourly,
        p_daily: limits.daily,
        p_at_once: limits.atOnce,
        p_lease_seconds: limits.leaseSeconds,
      });
      if (error) fail('claimPair', error);
      return data;
    },

    /** Keeps what a comparison showed; null when it can't be kept today. */
    async keepComparison({ site, rival, siteClaim, rivalClaim, result }, daily) {
      const { data, error } = await db.rpc('readiness_compare_keep', {
        p_site: site,
        p_rival: rival,
        p_site_claim: siteClaim,
        p_rival_claim: rivalClaim,
        p_result: result,
        p_daily: daily,
      });
      if (error) fail('keepComparison', error);
      return data;
    },

    /** A kept comparison by its id, or null. */
    async comparison(id) {
      const { data, error } = await db.rpc('readiness_comparison', { p_id: id });
      if (error) fail('comparison', error);
      return data;
    },

    async purge() {
      const { error } = await db.rpc('readiness_purge');
      if (error) fail('purge', error);
    },
  };
}
