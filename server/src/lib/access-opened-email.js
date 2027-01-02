import supabaseAdmin from '../config/supabase.js';
import { deliverEmail } from './email.js';
import { translator, uiLanguagesOf } from './i18n.js';
import { appOrigin, escapeHtml } from './notifications/email-shell.js';

/**
 * "Customer Simulation is open on your account": to the person who asked for
 * early access (00846), once staff opened it, in their own language.
 */

export function renderAccessOpened({ brand, locale }) {
  const t = translator(locale);
  const k = (key, values) => t(`accessOpened.${key}`, values);
  return {
    subject: k('subject'),
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1C1A17;">
  <h1 style="font-size:18px;margin:0 0 8px 0;">${escapeHtml(k('title'))}</h1>
  <p style="font-size:14px;margin:0 0 16px 0;">${escapeHtml(brand ? k('bodyBrand', { brand }) : k('body'))}</p>
  <div style="margin:24px 0;"><a href="${escapeHtml(appOrigin())}/dashboard/simulation" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${escapeHtml(k('button'))}</a></div>
  <p style="font-size:12px;color:#6E685E;margin:0;">${escapeHtml(k('footer'))}</p>
</div>`,
  };
}

/**
 * @param {string} requestId a request to try Customer Simulation
 * @returns {Promise<'sent'|'refused'|'unknown'|'skipped'|'not_found'>}
 */
export async function sendAccessOpened(requestId, deps = {}) {
  const { db = supabaseAdmin, deliver = deliverEmail, languages = uiLanguagesOf } = deps;
  const { data: request, error } = await db
    .from('purchase_requests')
    .select('email, requested_by, kind, brands(name)')
    .eq('id', requestId)
    .maybeSingle();
  if (error) throw new Error(`access request: ${error.message}`);
  if (request?.kind !== 'simulation_access') return 'not_found';
  const locale = (await languages([request.requested_by])).get(request.requested_by);
  return deliver({
    to: [request.email],
    ...renderAccessOpened({ brand: [request.brands].flat()[0]?.name, locale }),
  });
}
