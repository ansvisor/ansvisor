'use server';

import { API_BASE_URL } from '@/config/api';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stripe } from '@/lib/stripe';
import {
  billsStill,
  deletionKind,
  emailConfirms,
  type DeletionKind,
} from '@/lib/account/delete-account';

export type DeleteAccountResult =
  | { deleted: true; pending: boolean }
  | {
      error: string;
      code: 'unauthorized' | 'email_mismatch' | 'last_admin' | 'billing' | 'failed';
    };

async function signedInPerson() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .single();
  return {
    supabase,
    user,
    orgId: (profile?.organization_id as string | null | undefined) ?? null,
  };
}

/** The workspace's people, read with the service client inside the person's own workspace. */
async function membersOf(orgId: string) {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('organization_id', orgId);
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; role: string | null }[];
}

/** What Delete account would do for the signed-in person, for the card to say it. */
export async function getAccountDeletionKind(): Promise<DeletionKind | null> {
  const me = await signedInPerson();
  if (!me) return null;
  if (!me.orgId) return 'alone';
  return deletionKind(await membersOf(me.orgId), me.user.id);
}

/**
 * Deletes the signed-in person's account, once they typed its e-mail (see
 * lib/account/delete-account.ts for what goes). Open while the workspace is
 * read-only: leaving needs no purchase.
 */
export async function deleteMyAccount(confirmEmail: string): Promise<DeleteAccountResult> {
  const me = await signedInPerson();
  if (!me) return { error: 'Not signed in', code: 'unauthorized' };
  if (!emailConfirms(confirmEmail, me.user.email)) {
    return { error: "The e-mail doesn't match your account", code: 'email_mismatch' };
  }

  const kind = me.orgId ? deletionKind(await membersOf(me.orgId), me.user.id) : 'alone';
  if (kind === 'last_admin') {
    return { error: 'Make someone else an Admin first', code: 'last_admin' };
  }

  if (kind === 'leave' || !me.orgId) {
    // As removeMember does: the person's author stays, but no longer as them.
    if (me.orgId) {
      const { error: authorError } = await supabaseAdmin
        .from('content_authors')
        .update({ user_id: null })
        .eq('organization_id', me.orgId)
        .eq('user_id', me.user.id);
      if (authorError) return { error: authorError.message, code: 'failed' };
    }
    const { error } = await supabaseAdmin.auth.admin.deleteUser(me.user.id);
    if (error) return { error: error.message, code: 'failed' };
    return { deleted: true, pending: false };
  }

  // The workspace's only person: stop the billing first, so a workspace that
  // is gone is never charged again; then the server deletes the data.
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('stripe_subscription_id, subscription_status')
    .eq('id', me.orgId)
    .single();
  if (org?.stripe_subscription_id && billsStill(org.subscription_status)) {
    try {
      await stripe.subscriptions.cancel(org.stripe_subscription_id);
    } catch (err) {
      // Already gone at Stripe: nothing left to bill.
      if ((err as { code?: string })?.code !== 'resource_missing') {
        return { error: 'The subscription could not be cancelled', code: 'billing' };
      }
    }
  }

  const {
    data: { session },
  } = await me.supabase.auth.getSession();
  if (!session) return { error: 'Not signed in', code: 'unauthorized' };
  const res = await fetch(`${API_BASE_URL}/api/account/workspace`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const body = (await res.json().catch(() => ({}))) as { pending?: boolean; error?: string };
  if (!res.ok) return { error: body.error || 'Failed to delete the account', code: 'failed' };
  return { deleted: true, pending: Boolean(body.pending) };
}
