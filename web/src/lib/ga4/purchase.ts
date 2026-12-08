import type Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { GA_CLIENT_ID_KEY, ga4MeasurementId } from './config';

/**
 * GA4's `purchase` for a workspace's first paid Stripe invoice, sent from
 * the Stripe webhook over the Measurement Protocol: a card trial that
 * converted, a plan bought after a trial without a card, or a plan bought at
 * once. Google Ads learns from it which ad click became a customer.
 *
 * - Once: the claim (ga4_purchases, 00589: one row per workspace and per
 *   invoice) is written before the event is sent; a webhook Stripe delivers
 *   again finds it and sends nothing.
 * - First paid only: a workspace that paid an earlier invoice (before this
 *   went live) is never sent one for a renewal.
 * - Who: the workspace's first admin, the person who signed up with it; the
 *   GA client id kept at sign-up (lib/signup-event.ts), else `<user id>.0`.
 *   Their user id goes with it, never an e-mail address or a name.
 * - Cloud only, with NEXT_PUBLIC_GA4_MEASUREMENT_ID and GA4_API_SECRET set.
 *   The secret is read here on the server only, and never logged.
 * - Never throws and never holds the webhook up: the webhook runs it after
 *   its answer (after()), and the call has a timeout.
 *
 * Plain module, server only.
 */

const ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const TIMEOUT_MS = 3000;

function log(line: string, level: 'log' | 'warn' = 'log'): void {
  console[level](`[ga4-purchase] ${line}`);
}

type Invoice = Pick<Stripe.Invoice, 'id' | 'customer' | 'amount_paid' | 'currency' | 'created'>;

/** The workspace the customer is, with its plan; null if none. */
async function orgOf(customerId: string): Promise<{ id: string; plan: string | null } | null> {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan')
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  if (error) throw new Error(`org read failed: ${error.code ?? 'error'}`);
  return (data as { id: string; plan: string | null } | null) ?? null;
}

/** Whether the customer paid an invoice before this one. */
async function paidBefore(customerId: string, invoice: Invoice): Promise<boolean> {
  const earlier = await stripe.invoices.list({
    customer: customerId,
    status: 'paid',
    created: { lt: invoice.created },
    limit: 20,
  });
  return earlier.data.some((inv) => inv.id !== invoice.id && inv.amount_paid > 0);
}

/** The workspace's first admin, the person who signed up with it; null if none. */
async function firstAdminOf(orgId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('role', 'admin')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`admin read failed: ${error.code ?? 'error'}`);
  return (data as { id: string } | null)?.id ?? null;
}

/** The GA client id kept with the account at sign-up, else `<user id>.0`. */
async function clientIdOf(userId: string): Promise<string> {
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const kept = data?.user?.app_metadata?.[GA_CLIENT_ID_KEY];
  return typeof kept === 'string' && /^\d{1,20}\.\d{1,20}$/.test(kept) ? kept : `${userId}.0`;
}

/** Claim the workspace's purchase event for this invoice: true if this call got it. */
async function claim(orgId: string, invoiceId: string): Promise<boolean> {
  const { error } = await supabaseAdmin
    .from('ga4_purchases')
    .insert({ organization_id: orgId, invoice_id: invoiceId });
  if (!error) return true;
  // Already claimed: for this workspace, or for this invoice.
  if (error.code === '23505') return false;
  throw new Error(`claim failed: ${error.code ?? 'error'}`);
}

/** The Measurement Protocol body: exported for its test. */
export function purchaseBody(input: {
  clientId: string;
  userId: string;
  invoice: Pick<Invoice, 'id' | 'amount_paid' | 'currency'>;
  plan: string | null;
}): Record<string, unknown> {
  return {
    client_id: input.clientId,
    user_id: input.userId,
    events: [
      {
        name: 'purchase',
        params: {
          transaction_id: input.invoice.id,
          value: input.invoice.amount_paid / 100,
          currency: (input.invoice.currency || 'usd').toUpperCase(),
          items: [{ item_name: input.plan || 'plan' }],
        },
      },
    ],
  };
}

/**
 * Send GA4's purchase for a paid invoice if it is the workspace's first.
 * Never throws.
 */
export async function sendGa4Purchase(invoice: Invoice): Promise<void> {
  const measurementId = ga4MeasurementId();
  const secret = process.env.GA4_API_SECRET?.trim();
  if (!measurementId || !secret) return;
  const inv$ = `invoice=${invoice.id}`;
  try {
    const customerId =
      typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
    if (!invoice.id || !customerId || !(invoice.amount_paid > 0)) return;
    const org = await orgOf(customerId);
    if (!org) return log(`skip: no_org ${inv$}`, 'warn');
    if (await paidBefore(customerId, invoice)) return;
    const userId = await firstAdminOf(org.id);
    if (!userId) return log(`skip: no_person ${inv$}`, 'warn');
    if (!(await claim(org.id, invoice.id))) return;

    const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(measurementId)}&api_secret=${encodeURIComponent(secret)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        purchaseBody({ clientId: await clientIdOf(userId), userId, invoice, plan: org.plan }),
      ),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) log(`sent ${inv$}`);
    else log(`ga4_${res.status} ${inv$} (claim kept)`, 'warn');
  } catch (err) {
    // Never the secret, should a message ever carry the URL.
    const message = err instanceof Error ? err.message.split(secret).join('***') : 'error';
    log(`failed: ${message.slice(0, 200)} ${inv$} (webhook goes on)`, 'warn');
  }
}
