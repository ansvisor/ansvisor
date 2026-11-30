import { answered, notSent, threw, type SendOutcome } from '@/lib/send-outcome';

const TIMEOUT_MS = 5000;

/**
 * A short plain-text e-mail to the team about something billing couldn't fix
 * by itself (a first-month discount missing from a subscription), through
 * Resend's HTTP API. Optional: sent only when BILLING_ALERT_EMAIL,
 * RESEND_API_KEY and RESEND_FROM_EMAIL are all set. Never throws and never
 * blocks the customer: the caller has logged the problem already. The body
 * names Stripe ids only, never a customer's e-mail or name.
 *
 * Plain module, server only.
 */
export async function sendBillingAlert(subject: string, text: string): Promise<SendOutcome> {
  const to = process.env.BILLING_ALERT_EMAIL;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey) return notSent('no_key');
  if (!to || !from) return notSent('no_email');
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return answered(res);
  } catch (err) {
    return threw(err);
  }
}
