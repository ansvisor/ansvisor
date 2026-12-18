import { API_BASE_URL } from '@/config/api';

/** How long inviting waits for the API's answer before saying no e-mail went out. */
export const INVITE_EMAIL_TIMEOUT_MS = 8_000;

/**
 * Ask the API to send a pending invitation's e-mail itself
 * (server/src/lib/invite-email.js): for an address that already has an
 * account, which Supabase's invite mail skips. True when Resend accepted it;
 * false without CRON_SECRET, on any refusal or failure, so the inviter is
 * told to share the link instead. Never throws.
 *
 * Called only for an invitation just created or resent in the caller's own
 * organization (inviteMember, resendInvitation).
 */
export async function sendInviteEmail(invitationId: string): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/invite-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
      body: JSON.stringify({ invitationId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(INVITE_EMAIL_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const body = (await res.json().catch(() => null)) as { sent?: boolean } | null;
    return body?.sent === true;
  } catch (err) {
    console.error('[invite-email] ask failed', err);
    return false;
  }
}
