import { sendInviteEmail } from '@/lib/invite-email';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * Where Supabase's invite e-mail sends the invitee: /auth/confirm, which
 * verifies the e-mail's OTP (signing a new invitee in) and then forwards to
 * the invitation page. The live Invite User template appends
 * `&token_hash=…&type=invite` to `{{ .RedirectTo }}`, so it must already
 * carry a query string: the bare /invite/{token} link (#3320) arrived as
 * /invite/{token}&token_hash=…, an invitation that doesn't exist. The
 * invitation page still repairs such links (app/[locale]/invite/[token]).
 */
export function inviteEmailRedirect(appUrl: string, token: string): string {
  return `${appUrl}/auth/confirm?next=${encodeURIComponent(`/invite/${token}`)}`;
}

/**
 * E-mail an invitation; true when one went out. Supabase's invite mail goes
 * only to BRAND-NEW addresses: for one already registered it answers with an
 * error (in `error`, it doesn't throw), so that person got nothing and
 * couldn't join. Then the API sends our own invite e-mail, with the same
 * link (sendInviteEmail). False when neither went out, so the UI tells the
 * inviter to share the link. Logs the invitation and organization ids, never
 * the address (PII in persistent logs).
 */
export async function emailInvitation(
  invitationId: string,
  email: string,
  redirectTo: string,
  token: string,
  organizationId: string,
): Promise<boolean> {
  let supabaseError: unknown = null;
  try {
    const { error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: { invitation_token: token },
    });
    supabaseError = error ?? null;
  } catch (err) {
    supabaseError = err;
  }
  if (!supabaseError) return true;
  const sent = await sendInviteEmail(invitationId);
  if (!sent) {
    console.warn(
      `[invite] invite email not sent (invitation=${invitationId}, org=${organizationId})`,
      supabaseError,
    );
  }
  return sent;
}
