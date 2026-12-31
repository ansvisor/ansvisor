import supabaseAdmin from '../../config/supabase.js';
import { DEFAULT_LOCALE, translate, translator } from '../i18n.js';
import { adminsOf, appOrigin, escapeHtml, keyWhy, sendToAdmins } from './own-key.js';

/**
 * Tells the Admins that a customer simulation on the workspace's own AI key
 * stopped (00826): the key failed, or the month's spending limit is reached. A
 * notice in each Admin's Inbox and an e-mail by their "Notify me when an agent
 * needs me", once a run. It names no brand and no amount.
 */

/**
 * @param {{ provider: string, reason: 'limit' | 'invalid' | 'no_credit' | 'model' | 'unreadable',
 *   workspace: string, locale?: string }} input
 * @returns {{ subject: string, html: string }}
 */
export function renderSimulationStoppedEmail({
  provider,
  reason,
  workspace,
  locale = DEFAULT_LOCALE,
}) {
  const t = translator(locale);
  const url = `${appOrigin()}/dashboard/simulation`;
  const title = t('simulationStopped.title');
  const why = reason === 'limit' ? t('simulationStopped.limit') : keyWhy(provider, reason, locale);
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;">
  <h1 style="font-size:18px;color:#1C1A17;margin:0 0 8px 0;">${title}</h1>
  <p style="font-size:14px;color:#1C1A17;margin:0 0 16px 0;">${escapeHtml(why)} ${t('simulationStopped.body', { workspace: escapeHtml(workspace) })}</p>
  <p style="font-size:14px;color:#1C1A17;margin:0 0 16px 0;">${t('simulationStopped.fix')}</p>
  <div style="margin:24px 0;">
    <a href="${escapeHtml(url)}" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${t('simulationStopped.button')}</a>
  </div>
  <p style="font-size:12px;color:#6E685E;border-top:1px solid #EBE6DE;padding-top:16px;">
    ${t('ownKey.footer')}
  </p>
</div>`;
  return { subject: title, html };
}

/** What went out: { notices, emails }. */
export async function notifySimulationStopped({ orgId, runId, provider, reason }) {
  const admins = await adminsOf(orgId);
  if (!admins.length) return { notices: 0, emails: 0 };
  const { data: written, error } = await supabaseAdmin
    .from('chat_notices')
    .upsert(
      admins.map((admin) => ({
        organization_id: orgId,
        user_id: admin.id,
        kind: 'simulation_stopped',
        payload: { provider, reason },
        dedupe_key: `simulation_stopped:${runId}`,
      })),
      { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
    )
    .select('user_id');
  if (error) throw new Error(error.message);
  const told = new Set((written ?? []).map((row) => row.user_id));
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('name')
    .eq('id', orgId)
    .maybeSingle();
  const emails = await sendToAdmins({
    admins,
    told,
    context: { orgId, notice: 'simulation_stopped' },
    render: (locale) =>
      renderSimulationStoppedEmail({
        provider,
        reason,
        workspace: org?.name ?? translate(locale, 'ownKey.fallbackWorkspace'),
        locale,
      }),
  });
  return { notices: told.size, emails };
}
