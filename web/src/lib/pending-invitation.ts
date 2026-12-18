import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * The newest pending, unexpired invitation to this address, by its token;
 * null when there is none or it can't be read. Someone invited to a
 * workspace who signs in without opening the invite link would otherwise
 * land in onboarding and set up a brand of their own (owner, 2026-12-18):
 * the onboarding layout sends them to the invitation instead.
 *
 * Keyed by the signed-in person's own address (from their session), never
 * by anything they send, so the admin client reads only their invitations.
 * Invitations store the address lower-cased (inviteMember).
 */
export async function pendingInvitationToken(
  email: string | null | undefined,
): Promise<string | null> {
  const address = email?.trim().toLowerCase();
  if (!address) return null;
  // A lookup that fails never keeps anyone from onboarding.
  try {
    const { data, error } = await supabaseAdmin
      .from('invitations')
      .select('token')
      .eq('email', address)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.token as string | undefined) ?? null;
  } catch (err) {
    console.error('[pending-invitation] read failed', err);
    return null;
  }
}
