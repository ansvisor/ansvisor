import supabaseAdmin from '../config/supabase.js';
import { brandReaders } from './access.js';
import { escapeHtml, senderNameOf } from './chat-schedule-email.js';
import { deliverEmail } from './email.js';
import { DEFAULT_LOCALE, formatNumberIn, translator, uiLanguagesOf } from './i18n.js';

/**
 * "Your export is ready" (00633, scale plan PR 9): to the person who asked,
 * while they still belong to the workspace and reach the brand. The link
 * opens Visibility's exports list in the app, where they sign in and
 * download; the e-mail never carries the file or a link that works without
 * signing in. In their own interface language (LOC-008).
 */

function appOrigin() {
  const raw = process.env.PUBLIC_APP_URL || 'http://localhost:3000';
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/$/, '');
  }
}

/** The app's page that opens the brand's exports list. */
export const exportsUrl = (brandId) =>
  `${appOrigin()}/dashboard/insights?exports=${encodeURIComponent(brandId)}`;

/** A file size in the reader's format: "27 MB", "820 KB". */
export function sizeIn(locale, bytes) {
  const mb = Number(bytes) / (1024 * 1024);
  if (mb >= 1)
    return `${formatNumberIn(locale, mb, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
  return `${formatNumberIn(locale, Math.max(1, Math.round(Number(bytes) / 1024)))} KB`;
}

/**
 * The e-mail's subject and HTML.
 * @param {{ brandName: string, dayFrom: string, dayTo: string, rows: number, bytes: number, format: string, layout?: string, url: string, keepDays: number, locale?: string }} input
 */
export function renderAnswerExportReadyEmail({
  brandName,
  dayFrom,
  dayTo,
  rows,
  bytes,
  format,
  layout,
  url,
  keepDays,
  locale = DEFAULT_LOCALE,
}) {
  const t = translator(locale);
  const details = t('answerExport.details', {
    from: dayFrom,
    to: dayTo,
    rows: formatNumberIn(locale, rows),
    size: sizeIn(locale, bytes),
    format: `${format === 'ndjson' ? 'NDJSON' : 'CSV'}${layout === 'daily' ? ' · ZIP' : ''}`,
  });
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <h1 style="font-size:18px;color:#1C1A17;margin:0 0 8px 0;">${escapeHtml(t('answerExport.title', { brand: brandName }))}</h1>
  <p style="font-size:14px;color:#464442;margin:0 0 16px 0;">${escapeHtml(details)}</p>
  <p style="font-size:14px;color:#464442;margin:0 0 16px 0;">${escapeHtml(t('answerExport.keep', { days: keepDays }))}</p>
  <div style="margin:24px 0;"><a href="${escapeHtml(url)}" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${escapeHtml(t('answerExport.open'))}</a></div>
  <p style="font-size:12px;color:#6E685E;border-top:1px solid #EBE6DE;padding-top:16px;">${escapeHtml(t('answerExport.footer'))}</p>
</div>`;
  return { subject: t('answerExport.subject', { brand: brandName }), html };
}

async function emailOf(id) {
  const { data } = await supabaseAdmin.auth.admin.getUserById(id);
  return data?.user?.email ?? null;
}

/**
 * Send it for a ready export (`job`: the row after processExport). Skipped
 * when no one asked (the person was deleted), they left the workspace or
 * can no longer reach the brand. Resolves to the outcome; never sends twice
 * for one call.
 */
export async function sendAnswerExportReadyEmail(job, { keepDays = 7 } = {}) {
  if (!job?.requested_by) return 'skipped';
  const { data: person, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('id', job.requested_by)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!person) return 'skipped';
  const readers = await brandReaders(job.organization_id, [job.brand_id]);
  if (!readers.get(person.id)?.has(job.brand_id)) return 'skipped';
  const email = await emailOf(person.id);
  if (!email) return 'skipped';

  const { data: brand } = await supabaseAdmin
    .from('brands')
    .select('name')
    .eq('id', job.brand_id)
    .eq('organization_id', job.organization_id)
    .maybeSingle();
  const locale = (await uiLanguagesOf([person.id])).get(person.id) ?? DEFAULT_LOCALE;
  const message = renderAnswerExportReadyEmail({
    brandName: brand?.name ?? '',
    dayFrom: job.day_from,
    dayTo: job.day_to,
    rows: Number(job.row_count) || 0,
    bytes: Number(job.byte_size) || 0,
    format: job.format,
    layout: job.layout,
    url: exportsUrl(job.brand_id),
    keepDays,
    locale,
  });
  // From the white label kit's company when the plan has it, as the scheduled jobs' e-mails.
  return deliverEmail({
    to: [email],
    ...message,
    fromName: await senderNameOf(job.organization_id),
  });
}
