import type { User } from '@supabase/supabase-js';

/** Addresses that are always a Google account: they sign in with Google, no password needed. */
const GOOGLE_MAIL = /@(gmail|googlemail)\.com$/i;

/**
 * Whether accepting this invitation must set the account's password: only
 * for an account the invite e-mail itself created, which has no password and
 * no other way in yet (owner, 2026-12-18). Its sign-in is e-mail only, it was
 * invited, and it carries this invitation's token (inviteMember passes it as
 * the new user's metadata). Someone signed in with Google, or with an account
 * of their own from before (which may have a password), just accepts:
 * setting a password there would replace theirs. A Gmail address never needs
 * one either: "Sign in with Google" always works for it, and Supabase links
 * that sign-in to the same account. A company address may not be Google's,
 * so it sets a password.
 */
export function inviteNeedsPassword(
  user: Pick<User, 'app_metadata' | 'user_metadata' | 'invited_at' | 'email'>,
  token: string,
): boolean {
  if (GOOGLE_MAIL.test(user.email?.trim() ?? '')) return false;
  const meta = user.app_metadata ?? {};
  const providers: unknown[] = Array.isArray(meta.providers)
    ? meta.providers
    : meta.provider
      ? [meta.provider]
      : [];
  const emailOnly = providers.length > 0 && providers.every((p) => p === 'email');
  return emailOnly && Boolean(user.invited_at) && user.user_metadata?.invitation_token === token;
}
