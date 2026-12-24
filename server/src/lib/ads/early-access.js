import supabaseAdmin from '../../config/supabase.js';
import { deliverEmail } from '../email.js';
import { escapeHtml, feedbackRecipients } from '../cancel-feedback.js';
import { logAdsActivity } from './activity.js';

/**
 * Ads' early access (owner, 2026-12-05): while Ads is off (ADS_ENABLED), the
 * cloud's Ads page says what it brings and asks "Contact us". A request is
 * logged once per person in the workspace (ads_activity_log,
 * `early_access.requested`) and e-mailed to the team, the addresses that get
 * cancellation answers (CANCEL_FEEDBACK_EMAILS), with replies going to the
 * person. Asked again, nothing is logged or sent.
 */

export const EARLY_ACCESS_EVENT = 'early_access.requested';

/** Whether this person already asked in this workspace. */
async function alreadyAsked(orgId, userId) {
  const { data, error } = await supabaseAdmin
    .from('ads_activity_log')
    .select('id')
    .eq('organization_id', orgId)
    .eq('actor_user_id', userId)
    .eq('event', EARLY_ACCESS_EVENT)
    .limit(1);
  if (error) throw new Error(`ads activity read failed: ${error.message}`);
  return Boolean(data?.length);
}

/** The workspace and the person, for the team's e-mail; what can't be read stays empty. */
async function readWho(orgId, userId) {
  const [org, profile] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('name, plan, subscription_status')
      .eq('id', orgId)
      .maybeSingle(),
    supabaseAdmin.from('profiles').select('full_name, role').eq('id', userId).maybeSingle(),
  ]);
  return { org: org.data ?? null, profile: profile.data ?? null };
}

/** The e-mail to the team: who asked, their workspace, plan and brand. */
export function buildEarlyAccessEmail({ org, brand, user }) {
  const orgName = org?.name || 'A workspace';
  const subject = `${orgName} asks for Ads early access`;
  const who = user.name ? `${user.name} <${user.email ?? ''}>` : (user.email ?? 'Unknown');
  const rows = [
    ['Workspace', orgName],
    ['Plan', [org?.plan, org?.subscription_status].filter(Boolean).join(' · ') || '—'],
    ['Brand', brand?.name || '—'],
    ['Who', user.role ? `${who} (${user.role})` : who],
  ];
  const cell = 'padding:6px 12px 6px 0;vertical-align:top;font-size:14px;';
  const html = `<!doctype html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1C1A17;">
<p style="margin:0 0 16px;font-size:16px;font-weight:600;">${escapeHtml(subject)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
${rows
  .map(
    ([label, value]) =>
      `<tr><td style="${cell}color:#464442;white-space:nowrap;">${escapeHtml(label)}</td><td style="${cell}">${escapeHtml(value)}</td></tr>`,
  )
  .join('\n')}
</table>
<p style="margin:16px 0 0;font-size:12px;color:#464442;">They asked from the Ads page (ChatGPT Ads first). Reply to this e-mail to answer them.</p>
</body></html>`;
  return { subject, html };
}

/**
 * Logs the request and tells the team, the first time this person asks.
 * @returns {Promise<{ logged: boolean }>}
 */
export async function requestEarlyAccess({ orgId, brand, user, log }) {
  if (await alreadyAsked(orgId, user.id)) return { logged: false };
  await logAdsActivity({
    orgId,
    brandId: brand.id,
    actor: { userId: user.id },
    event: EARLY_ACCESS_EVENT,
    target: { platform: 'chatgpt' },
  });
  const recipients = feedbackRecipients();
  if (recipients.length) {
    const { org, profile } = await readWho(orgId, user.id);
    const { subject, html } = buildEarlyAccessEmail({
      org,
      brand,
      user: { name: profile?.full_name, email: user.email, role: profile?.role },
    });
    const status = await deliverEmail({
      to: recipients,
      subject,
      html,
      replyTo: user.email || undefined,
    });
    if (status !== 'sent') log?.warn?.({ status }, '[ads] early access request not e-mailed');
  }
  return { logged: true };
}
