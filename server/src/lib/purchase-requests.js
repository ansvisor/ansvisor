import supabaseAdmin from '../config/supabase.js';
import { MANAGER_ROLES } from './access.js';
import { deliverEmail } from './email.js';
import { formatLocale, resolveLocale, translator } from './i18n.js';
import { logger } from './logger.js';
import { appOrigin, escapeHtml } from './notifications/email-shell.js';

/**
 * A customer asks to buy more than their plan holds (00816). The request is
 * kept for the staff Requests page and e-mailed to the team; a reply to that
 * e-mail goes to the person who asked. It buys nothing by itself.
 *
 * Asking to try an area in early access (00846) goes the same way.
 *
 * The caller has checked that the person may ask for the brand.
 */

/** What can be asked for. */
export const REQUEST_KINDS = ['simulation_questions'];
/** An area in early access someone asks to try: no amount, no period. */
export const ACCESS_KINDS = ['simulation_access', 'ads_access'];
/** Asked again while the last one waits, or this long after it was dealt with: nothing new. */
export const ACCESS_AGAIN_DAYS = 30;
export const REQUEST_PERIODS = ['month', 'year'];
export const MAX_AMOUNT = 1_000_000;
export const MAX_NOTE = 1000;
/** Requests a workspace may send in 24 hours, so nobody floods the team. */
export const DAILY_LIMIT = 5;
/** Whom it is e-mailed to until staff set their own list. */
const DEFAULT_RECIPIENTS = ['support@ansvisor.com'];

const PLANS = {
  starter: 'Starter',
  growth: 'Growth',
  enterprise: 'Enterprise',
  agency_10: 'Agency 10',
  agency_25: 'Agency 25',
};

const refuse = (code, status) => Object.assign(new Error(code), { code, status });

/**
 * @param {object} input
 * @param {{ id: string, name: string }} input.brand
 * @param {string} input.orgId
 * @param {{ id: string, email?: string }} input.user
 * @param {{ kind: string, amount: number, period: string, note?: string | null }} input.wants
 * @returns {Promise<{ email: string, sending: Promise<void> }>} kept; `sending` settles, never
 *   rejecting, once the team's e-mail is out
 */
export async function requestPurchase({ brand, orgId, user, wants }, deps = {}) {
  const { db = supabaseAdmin, deliver = deliverEmail, now = Date.now() } = deps;
  if (!user.email) throw refuse('no_email', 400);

  const { data: recent, error: countError } = await db
    .from('purchase_requests')
    .select('id')
    .eq('organization_id', orgId)
    .gte('created_at', new Date(now - 86_400_000).toISOString());
  if (countError) throw new Error(`purchase requests: not counted: ${countError.message}`);
  if (recent.length >= DAILY_LIMIT) throw refuse('too_many', 429);

  const { data: row, error } = await db
    .from('purchase_requests')
    .insert({
      organization_id: orgId,
      brand_id: brand.id,
      requested_by: user.id,
      email: user.email,
      kind: wants.kind,
      amount: wants.amount,
      period: wants.period,
      note: wants.note || null,
    })
    .select('id')
    .single();
  if (error) throw new Error(`purchase requests: not kept: ${error.message}`);

  // The request is kept either way: staff see it on their page.
  const sending = tellTeam(
    { id: row.id, brand, orgId, userId: user.id, email: user.email, wants },
    db,
    deliver,
  ).catch((err) => logger.error({ err, requestId: row.id }, 'purchase request e-mail error'));
  return { email: user.email, sending };
}

/**
 * Asks for a workspace to try an area in early access. Kept and e-mailed once:
 * `kept` is false where its last request still waits or was dealt with lately.
 *
 * @param {object} input
 * @param {{ id: string, name: string }} input.brand
 * @param {string} input.orgId
 * @param {{ id: string, email?: string }} input.user
 * @param {'simulation_access' | 'ads_access'} input.kind
 * @returns {Promise<{ email: string, kept: boolean, sending: Promise<void> }>} as requestPurchase
 */
export async function requestAccess({ brand, orgId, user, kind }, deps = {}) {
  const { db = supabaseAdmin, deliver = deliverEmail, now = Date.now() } = deps;
  if (!user.email) throw refuse('no_email', 400);

  const { data: before, error: readError } = await db
    .from('purchase_requests')
    .select('id, done_at')
    .eq('organization_id', orgId)
    .eq('kind', kind);
  if (readError) throw new Error(`access requests: not read: ${readError.message}`);
  const since = now - ACCESS_AGAIN_DAYS * 86_400_000;
  if (before.some((one) => !one.done_at || Date.parse(one.done_at) > since))
    return { email: user.email, kept: false, sending: Promise.resolve() };

  const { data: row, error } = await db
    .from('purchase_requests')
    .insert({
      organization_id: orgId,
      brand_id: brand.id,
      requested_by: user.id,
      email: user.email,
      kind,
    })
    .select('id')
    .single();
  if (error) throw new Error(`access requests: not kept: ${error.message}`);

  const sending = tellTeam(
    { id: row.id, brand, orgId, userId: user.id, email: user.email, wants: { kind } },
    db,
    deliver,
  ).catch((err) => logger.error({ err, requestId: row.id }, 'access request e-mail error'));
  return { email: user.email, kept: true, sending };
}

async function tellTeam({ id, brand, orgId, userId, email, wants }, db, deliver) {
  const [{ data: org }, { data: settings, error }, { data: person }] = await Promise.all([
    db
      .from('organizations')
      .select('name, plan, contract_plan, subscription_status, trial_without_card')
      .eq('id', orgId)
      .maybeSingle(),
    db.from('purchase_request_settings').select('recipients, locale').maybeSingle(),
    db.from('profiles').select('full_name, role').eq('id', userId).maybeSingle(),
  ]);
  if (error) logger.warn({ err: error }, 'purchase request recipients unreadable');
  const to = settings?.recipients?.length ? settings.recipients : DEFAULT_RECIPIENTS;
  const message = renderRequest(
    { account: org?.name ?? '', org, person, brand: brand.name, email, ...wants },
    resolveLocale(settings?.locale),
  );
  if ((await deliver({ to, replyTo: email, ...message })) !== 'sent') return;
  const { error: markError } = await db
    .from('purchase_requests')
    .update({ emailed_at: new Date().toISOString() })
    .eq('id', id);
  if (markError) throw new Error(markError.message);
}

/** The team's e-mail: who asks, for which account and brand, and how many of what or what to try. */
export function renderRequest(
  { account, org, person, brand, email, kind, amount, period, note },
  locale,
) {
  const t = translator(locale);
  const k = (key, values) => t(`purchaseRequest.${key}`, values);
  const access = ACCESS_KINDS.includes(kind);
  const what = access
    ? null
    : k(`wants.${kind}.${period}`, {
        amount: new Intl.NumberFormat(formatLocale(locale)).format(amount),
      });
  const role = MANAGER_ROLES.includes(person?.role) ? k(`roles.${person.role}`) : null;
  const who = person?.full_name?.trim();
  const plan = PLANS[org?.contract_plan] ?? PLANS[org?.plan];
  const trial = org?.subscription_status === 'trialing' || org?.trial_without_card === true;
  const rows = [
    ...(who ? [['person', role ? `${who} (${role})` : who]] : []),
    ['email', email],
    ['account', account],
    ['brand', brand],
    ...(plan ? [['plan', trial ? k('onTrial', { plan }) : plan]] : []),
    ...(what ? [['request', what]] : []),
    ...(note ? [['note', note]] : []),
  ];
  const cell = 'padding:6px 12px 6px 0;font-size:14px;vertical-align:top;';
  return {
    // One line: a line break in a name would end the subject.
    subject: (access ? k(`access.${kind}`, { account }) : k('subject', { account, what })).replace(
      /\s+/g,
      ' ',
    ),
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1C1A17;">
  <h1 style="font-size:18px;margin:0 0 12px 0;">${escapeHtml(access ? k(`access.${kind}`, { account }) : k('title'))}</h1>
  <table style="border-collapse:collapse;">${rows
    .map(
      ([key, value]) =>
        `<tr><td style="${cell}color:#6E685E;white-space:nowrap;">${escapeHtml(k(key))}</td><td style="${cell}white-space:pre-wrap;">${escapeHtml(value)}</td></tr>`,
    )
    .join('')}</table>
  <div style="margin:24px 0;"><a href="${escapeHtml(appOrigin())}/dashboard/admin/requests" style="background:#1C1A17;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;display:inline-block;">${escapeHtml(k('open'))}</a></div>
  <p style="font-size:12px;color:#6E685E;margin:0;">${escapeHtml(k('reply'))}</p>
</div>`,
  };
}
