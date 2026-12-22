import { API_BASE_URL } from '@/config/api';
import type { SendOutcome } from '@/lib/send-outcome';

/** How long asking for the e-mail waits for the API's answer. */
export const TRIAL_EMAIL_TIMEOUT_MS = 15_000;

/** The hybrid trial's billing e-mails (server/src/lib/trial-extension-emails.js). */
export type TrialBillingEmailKind = 'extended' | 'plan_starts';

/**
 * Asks the API to send one of the hybrid trial's billing e-mails to the
 * workspace's admins (POST /api/internal/trial-email, CRON_SECRET auth):
 * `extended` once a card extended the trial (lib/billing/no-card-extend.ts),
 * `plan_starts` 3 days before its charge (lib/billing/trial-ending.ts). It
 * passes what Stripe knows; the API reads the rest by the organization's
 * id, and sends each e-mail once per admin and trial end.
 *
 * Answers as a SendOutcome: accepted when the API sent it; refused when it
 * surely didn't (no secret, a 4xx, nothing to send); unknown when it may
 * have (a 5xx, a timeout). Never throws.
 */
export async function askTrialBillingEmail(input: {
  organizationId: string;
  kind: TrialBillingEmailKind;
  endsAt?: string | null;
  amount?: string | null;
  last4?: string | null;
}): Promise<SendOutcome> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return { result: 'refused', reason: 'no_key' };
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/trial-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cronSecret}` },
      body: JSON.stringify(input),
      cache: 'no-store',
      signal: AbortSignal.timeout(TRIAL_EMAIL_TIMEOUT_MS),
    });
    if (res.status >= 500) return { result: 'unknown', reason: `unknown:${res.status}` };
    if (!res.ok) return { result: 'refused', reason: `refused:${res.status}` };
    const body = (await res.json().catch(() => null)) as {
      sent?: boolean;
      status?: string;
    } | null;
    if (body?.sent === true) return { result: 'accepted', reason: 'accepted' };
    // Resend may have taken a send the API couldn't confirm.
    if (body?.status === 'unknown') return { result: 'unknown', reason: 'unknown:api' };
    return { result: 'refused', reason: `api:${body?.status ?? 'none'}` };
  } catch (err) {
    return { result: 'unknown', reason: `unknown:${(err as Error)?.name ?? 'error'}` };
  }
}
