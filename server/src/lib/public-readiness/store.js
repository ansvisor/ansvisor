import supabaseAdmin from '../../config/supabase.js';

/** The free page's day of answers and its limits (00707), service-role only. */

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
        .select('status, result')
        .eq('domain', domain)
        .maybeSingle();
      if (error) fail('answer', error);
      return data && data.status !== 'reading' ? data : null;
    },

    async purge() {
      const { error } = await db.rpc('readiness_purge');
      if (error) fail('purge', error);
    },
  };
}
