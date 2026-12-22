import supabaseAdmin from '../config/supabase.js';
import { deliverEmailWithId } from './email.js';
import { DEFAULT_LOCALE, translator, uiLanguagesOf } from './i18n.js';

/**
 * "You're invited to join {workspace} on Ansvisor": the invite e-mail for an
 * address that already has an Ansvisor account. Supabase's own invite mail
 * (inviteUserByEmail, web/src/lib/actions/team.ts) goes only to addresses it
 * can create a user for, so someone who signed up before got nothing and
 * couldn't join. This one links straight to the invitation page, which signs
 * them in and checks the address before they join. Sent through Resend
 * (email.js), a silent no-op where it isn't configured.
 */

/** The dashboard's origin, for the e-mail's link. */
function appOrigin() {
  const raw = process.env.PUBLIC_APP_URL || 'http://localhost:3000';
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/$/, '');
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * @param {{ workspace: string, inviter: string|null, token: string, locale?: string }} invite
 *   `inviter`: who sent it, by name or address; null when unknown.
 *   `locale`: the inviter's interface language (LOC-008), English when none.
 * @returns {{ subject: string, html: string }}
 */
export function renderInviteEmail({ workspace, inviter, token, locale = DEFAULT_LOCALE }) {
  const t = translator(locale);
  const url = `${appOrigin()}/invite/${encodeURIComponent(token)}`;
  const name = escapeHtml(workspace);
  const body = inviter
    ? t('invite.bodyBy', { inviter: escapeHtml(inviter), workspace: name })
    : t('invite.body', { workspace: name });

  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <h1 style="font-size:18px;color:#1C1A17;margin:0 0 8px 0;">${t('invite.title', { workspace: name })}</h1>
  <p style="font-size:14px;color:#1C1A17;margin:0 0 16px 0;">${body}</p>
  <div style="margin:24px 0;">
    <a href="${escapeHtml(url)}" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${t('invite.button')}</a>
  </div>
  <p style="font-size:12px;color:#6E685E;border-top:1px solid #EBE6DE;padding-top:16px;">
    ${t('invite.footer')}
  </p>
</div>`;

  return { subject: t('invite.subject', { workspace }), html };
}

/**
 * Send a pending invitation's e-mail. Says what became of it: 'sent',
 * 'refused' or 'unknown' (deliverEmailWithId), 'skipped' where e-mail isn't
 * configured, or 'not_pending' for an invitation that is gone, used,
 * cancelled or expired.
 *
 * @param {string} invitationId
 * @returns {Promise<'sent'|'refused'|'unknown'|'skipped'|'not_pending'>}
 */
export async function sendInviteEmail(invitationId) {
  const { data: invitation, error } = await supabaseAdmin
    .from('invitations')
    .select('id, organization_id, email, token, invited_by, status, expires_at')
    .eq('id', invitationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (
    !invitation ||
    invitation.status !== 'pending' ||
    Date.parse(invitation.expires_at) < Date.now()
  ) {
    return 'not_pending';
  }

  const [{ data: org }, { data: inviter }, locales] = await Promise.all([
    supabaseAdmin
      .from('organizations')
      .select('name')
      .eq('id', invitation.organization_id)
      .maybeSingle(),
    supabaseAdmin
      .from('profiles')
      .select('full_name, organization_id')
      .eq('id', invitation.invited_by)
      .maybeSingle(),
    uiLanguagesOf([invitation.invited_by]),
  ]);
  // The inviter's name only while they are still in the workspace.
  const inviterName =
    inviter?.organization_id === invitation.organization_id && inviter.full_name?.trim()
      ? inviter.full_name.trim()
      : null;

  const { subject, html } = renderInviteEmail({
    workspace: org?.name?.trim() || 'Ansvisor',
    inviter: inviterName,
    token: invitation.token,
    locale: locales.get(invitation.invited_by) ?? DEFAULT_LOCALE,
  });
  const { status } = await deliverEmailWithId({ to: [invitation.email], subject, html });
  return status;
}
