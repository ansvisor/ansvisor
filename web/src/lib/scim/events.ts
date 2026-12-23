import type { ScimContext } from '@/lib/scim/auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** A line in the SCIM sync log (00674's scim_events; Admins read it). Never an e-mail address. */
export async function logScimEvent(
  ctx: ScimContext,
  event: string,
  extra: {
    outcome?: 'ok' | 'skipped' | 'failed';
    reason?: string;
    identityId?: string | null;
    groupId?: string | null;
    userId?: string | null;
    detail?: Record<string, unknown>;
  } = {},
) {
  const { error } = await supabaseAdmin.from('scim_events').insert({
    organization_id: ctx.organizationId,
    event,
    outcome: extra.outcome ?? 'ok',
    reason: extra.reason ?? null,
    identity_id: extra.identityId ?? null,
    group_id: extra.groupId ?? null,
    user_id: extra.userId ?? null,
    detail: extra.detail ?? {},
  });
  if (error) console.error('[scim] could not log', event, error.message);
}
