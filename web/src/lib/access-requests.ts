import { ACCESS_AGAIN_DAYS, type AccessKind } from '@/lib/purchase-requests';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Whether the signed-in person's workspace already asked to try an area in
 * early access: its request waits, or was dealt with lately, as the API has it
 * (server lib/purchase-requests.js). Read with the service role: the table is
 * the servers' only. False when it can't be read: the API keeps no second one.
 * Server only; plain module.
 */
export async function askedForAccess(kind: AccessKind, now = Date.now()): Promise<boolean> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .maybeSingle();
    if (!profile?.organization_id) return false;
    const { data, error } = await supabaseAdmin
      .from('purchase_requests')
      .select('done_at')
      .eq('organization_id', profile.organization_id)
      .eq('kind', kind);
    if (error) throw new Error(error.message);
    const since = now - ACCESS_AGAIN_DAYS * 86_400_000;
    return (data ?? []).some((one) => !one.done_at || Date.parse(one.done_at) > since);
  } catch (err) {
    console.error('[access-requests] Could not read', err);
    return false;
  }
}
