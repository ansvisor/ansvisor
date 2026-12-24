import supabaseAdmin from '../config/supabase.js';
import { escapeHtml, senderNameOf } from './chat-schedule-email.js';
import { deliverEmail } from './email.js';
import { DEFAULT_LOCALE, formatNumberIn, translator, uiLanguagesOf } from './i18n.js';
import { sizeIn } from './answer-export-email.js';

/**
 * "Your data export is ready" (00642, scale plan PR 20): to the Admin who
 * asked, while they are still the workspace's Admin. The link opens
 * Settings › Organization in the app, where they sign in and download; the
 * e-mail never carries the file or a link that works without signing in.
 * In their own interface language (LOC-008).
 */

function appOrigin() {
  const raw = process.env.PUBLIC_APP_URL || 'http://localhost:3000';
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/$/, '');
  }
}

/** The app's page that lists the workspace's exports. */
export const accountExportsUrl = () => `${appOrigin()}/dashboard/settings/organization?exports=1`;

/**
 * The e-mail's subject and HTML.
 * @param {{ orgName: string, brands: number, rows: number, bytes: number, url: string,
 *   keepDays: number, locale?: string }} input
 */
export function renderAccountExportReadyEmail({
  orgName,
  brands,
  rows,
  bytes,
  url,
  keepDays,
  locale = DEFAULT_LOCALE,
}) {
  const t = translator(locale);
  const details = t('accountExport.details', {
    brands: formatNumberIn(locale, brands),
    rows: formatNumberIn(locale, rows),
    size: sizeIn(locale, bytes),
  });
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <h1 style="font-size:18px;color:#1C1A17;margin:0 0 8px 0;">${escapeHtml(t('accountExport.title', { workspace: orgName }))}</h1>
  <p style="font-size:14px;color:#464442;margin:0 0 16px 0;">${escapeHtml(details)}</p>
  <p style="font-size:14px;color:#464442;margin:0 0 16px 0;">${escapeHtml(t('accountExport.keep', { days: keepDays }))}</p>
  <div style="margin:24px 0;"><a href="${escapeHtml(url)}" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${escapeHtml(t('accountExport.open'))}</a></div>
  <p style="font-size:12px;color:#6E685E;border-top:1px solid #EBE6DE;padding-top:16px;">${escapeHtml(t('accountExport.footer'))}</p>
</div>`;
  return { subject: t('accountExport.subject', { workspace: orgName }), html };
}

/**
 * Send it for a ready export (`job`: the row after processExport). Skipped
 * when no one asked, or they are no longer the workspace's Admin.
 */
export async function sendAccountExportReadyEmail(job, { keepDays = 7 } = {}) {
  if (!job?.requested_by) return 'skipped';
  const { data: person, error } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', job.requested_by)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (person?.role !== 'admin') return 'skipped';
  const { data: user } = await supabaseAdmin.auth.admin.getUserById(person.id);
  const email = user?.user?.email ?? null;
  if (!email) return 'skipped';

  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('name')
    .eq('id', job.organization_id)
    .maybeSingle();
  const locale = (await uiLanguagesOf([person.id])).get(person.id) ?? DEFAULT_LOCALE;
  const message = renderAccountExportReadyEmail({
    orgName: org?.name ?? '',
    brands: Array.isArray(job.brand_ids) ? job.brand_ids.length : 0,
    rows: Number(job.row_count) || 0,
    bytes: Number(job.byte_size) || 0,
    url: accountExportsUrl(),
    keepDays,
    locale,
  });
  return deliverEmail({
    to: [email],
    ...message,
    fromName: await senderNameOf(job.organization_id),
  });
}
