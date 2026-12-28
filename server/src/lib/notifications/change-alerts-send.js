import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { orgMaxRuns } from '../extra-runs.js';
import { uiLanguagesOf } from '../i18n.js';
import { emailsOf } from '../pulse/audience.js';
import { readAllRpcRows } from '../rpc-pages.js';
import { trackingZoneOf } from '../tracking-schedule.js';
import { dayIsReady, dayOf } from '../warehouse-export.js';
import { brandMaxRuns, runsByDay } from '../warehouse-export-worker.js';
import { dispatchBrandWebhook } from '../webhook-dispatch.js';
import { activeOrgIds, brandAudience, choosing } from './choices.js';
import { KIND, renderChangeAlertsEmail } from './change-alerts-email.js';
import { claimSend, markSent } from './sends.js';
import {
  COOLDOWN_DAYS,
  DEFAULT_SETTINGS,
  changeAlertPayload,
  dayToCheck,
  daysBefore,
  detectChanges,
  newChanges,
} from './change-alerts.js';

/**
 * Change alerts' sweep (00691), every hour: each active brand of a paying
 * workspace whose newest day is in (after its last run, dayIsReady, as the
 * warehouse export waits for it) and not yet checked is compared once
 * (change_alert_sums: the prompts asked in both periods, 00748;
 * detectChanges). A brand with no settings row has the
 * defaults (on, DEFAULT_SETTINGS); one an Admin or a Manager turned off is
 * left out. The changes not told within the cooldown are kept in
 * brand_change_alerts, e-mailed to the brand's people who keep "Change
 * alerts" on (on for Admins, off for others, until they choose), at most
 * once a day per brand, and sent to the brand's webhooks that subscribe to
 * change_alert.detected.
 *
 * The brand's day is claimed first (last_checked_day, moved forward only),
 * so two servers at once check it once. A brand's failure is logged and the
 * others go on.
 */

/** A database without 00691 yet: nothing to check. */
const MISSING = new Set(['42P01', 'PGRST205', 'PGRST202', '42883']);

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

/** Every brand that may be checked: active, and not a demo. */
async function activeBrands() {
  const { data, error } = await readAllRpcRows('brands', (from, to) =>
    supabaseAdmin
      .from('brands')
      .select(
        'id, name, organization_id, is_demo, is_active, tracking_time_zone, sentiment_enabled',
      )
      .eq('is_active', true)
      .eq('is_demo', false)
      .order('id', { ascending: true })
      .range(from, to),
  );
  if (error) throw new Error(`brands: ${error.message}`);
  return data ?? [];
}

/** The saved settings rows; null on a database without 00691 (nothing is checked). */
async function savedSettings() {
  const { data, error } = await readAllRpcRows('brand_change_alert_settings', (from, to) =>
    supabaseAdmin
      .from('brand_change_alert_settings')
      .select('*')
      .order('brand_id', { ascending: true })
      .range(from, to),
  );
  if (error) {
    if (MISSING.has(error.code)) {
      logger.warn({ code: error.code }, '[change-alerts] no brand_change_alert_settings table yet');
      return null;
    }
    throw new Error(`brand_change_alert_settings: ${error.message}`);
  }
  return data ?? [];
}

/**
 * Each brand to check, with its settings: its own row (of its own
 * workspace), else the defaults with no row yet (`saved` false). Brands
 * turned off are left out.
 */
export function settingsOf(brands, saved) {
  const byBrand = new Map((saved ?? []).map((row) => [row.brand_id, row]));
  const rows = [];
  for (const brand of brands) {
    const own = byBrand.get(brand.id);
    if (own && own.organization_id !== brand.organization_id) continue;
    const settings = own
      ? { ...own, saved: true }
      : {
          ...DEFAULT_SETTINGS,
          brand_id: brand.id,
          organization_id: brand.organization_id,
          last_checked_day: null,
          saved: false,
        };
    if (!settings.enabled) continue;
    rows.push({ ...settings, brands: brand });
  }
  return rows;
}

/** Every brand to check this hour. */
async function settingsRows() {
  const saved = await savedSettings();
  if (saved === null) return [];
  return settingsOf(await activeBrands(), saved);
}

async function organizations(ids) {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('id, plan, subscription_status, max_daily_runs')
    .in('id', ids);
  if (error) throw new Error(`organizations: ${error.message}`);
  return new Map((data ?? []).map((org) => [org.id, org]));
}

/**
 * Moves the brand's last checked day to `day`; false when another run got
 * there first. A brand with no row yet gets one with the defaults.
 */
async function claimDay(row, day) {
  if (!row.saved) {
    const { data, error } = await supabaseAdmin
      .from('brand_change_alert_settings')
      .upsert(
        { brand_id: row.brand_id, organization_id: row.organization_id, last_checked_day: day },
        { onConflict: 'brand_id', ignoreDuplicates: true },
      )
      .select('brand_id');
    if (error) throw new Error(`brand_change_alert_settings: ${error.message}`);
    if ((data ?? []).length > 0) return true;
    // Saved meanwhile (by a person or another run): claim it as a saved row.
  }
  const { data, error } = await supabaseAdmin
    .from('brand_change_alert_settings')
    .update({ last_checked_day: day })
    .eq('brand_id', row.brand_id)
    .eq('organization_id', row.organization_id)
    .or(`last_checked_day.is.null,last_checked_day.lt.${day}`)
    .select('brand_id');
  if (error) throw new Error(`brand_change_alert_settings: ${error.message}`);
  return (data ?? []).length > 0;
}

/** The brand's tracked competitors, id → name. */
async function competitorsOf(brandId) {
  const { data, error } = await supabaseAdmin
    .from('competitors')
    .select('id, name')
    .eq('brand_id', brandId);
  if (error) throw new Error(`competitors: ${error.message}`);
  return new Map((data ?? []).map((c) => [String(c.id), c.name]));
}

async function sumsOf(brandId, day) {
  const { data, error } = await supabaseAdmin.rpc('change_alert_sums', {
    p_brand_id: brandId,
    p_day: day,
  });
  if (error) throw new Error(`change_alert_sums: ${error.message}`);
  return data ?? [];
}

/** The brand's alerts of the cooldown before `day`. */
async function recentAlerts(brandId, organizationId, day) {
  const { data, error } = await supabaseAdmin
    .from('brand_change_alerts')
    .select('day, platform, competitor_id, metric, change')
    .eq('brand_id', brandId)
    .eq('organization_id', organizationId)
    .gt('day', daysBefore(day, COOLDOWN_DAYS))
    .lt('day', day);
  if (error) throw new Error(`brand_change_alerts: ${error.message}`);
  return data ?? [];
}

async function keep(row, day, changes) {
  const { data, error } = await supabaseAdmin
    .from('brand_change_alerts')
    .insert(
      changes.map((c) => ({
        brand_id: row.brand_id,
        organization_id: row.organization_id,
        day,
        platform: c.platform,
        competitor_id: c.competitorId,
        metric: c.metric,
        time_window: c.window,
        current_value: c.current,
        baseline_value: c.baseline,
        change: c.change,
        current_answers: c.currentAnswers,
        baseline_answers: c.baselineAnswers,
      })),
    )
    .select('id');
  if (error) throw new Error(`brand_change_alerts: ${error.message}`);
  return (data ?? []).map((r) => r.id);
}

/**
 * E-mails the day's changes to the brand's people who keep Change alerts on,
 * each once for the brand and day.
 */
async function tell(row, day, changes, competitors) {
  if (!emailReady()) return 0;
  const ids = choosing(await brandAudience(row.organization_id, row.brand_id, KIND), 'on');
  if (ids.length === 0) return 0;
  const languages = await uiLanguagesOf(ids);
  const subject = `change:${row.brand_id}:${day}`;
  let sent = 0;
  for (const id of ids) {
    const [address] = await emailsOf([id]);
    if (!address) continue;
    if (!(await claimSend({ kind: KIND, userId: id, brandId: row.brand_id, subject }))) continue;
    const mail = renderChangeAlertsEmail(
      { brand: row.brands.name, day, changes, competitors },
      languages.get(id),
    );
    if (await sendEmail({ to: [address], subject: mail.subject, html: mail.html })) {
      await markSent({ kind: KIND, userId: id, subject });
      sent += 1;
    }
  }
  return sent;
}

async function markNotified(ids) {
  const { error } = await supabaseAdmin
    .from('brand_change_alerts')
    .update({ notified_at: new Date().toISOString() })
    .in('id', ids);
  if (error) logger.warn({ err: error }, '[change-alerts] notified_at not written');
}

/**
 * One brand's check of `day`, once it is claimed. Returns how many changes
 * were kept, and how many e-mails and webhooks went.
 */
export async function checkBrandDay(row, day) {
  const brand = row.brands;
  const [sums, competitors] = await Promise.all([
    sumsOf(row.brand_id, day),
    competitorsOf(row.brand_id),
  ]);
  const found = detectChanges({
    sums,
    settings: row,
    competitors,
    sentiment: brand.sentiment_enabled !== false,
  });
  const none = { kept: 0, emails: 0, webhooks: 0 };
  if (found.length === 0) return none;
  const fresh = newChanges(found, await recentAlerts(row.brand_id, row.organization_id, day), day);
  if (fresh.length === 0) return none;
  const ids = await keep(row, day, fresh);
  let emails = 0;
  try {
    emails = await tell(row, day, fresh, competitors);
  } catch (err) {
    logger.error({ err, brandId: row.brand_id }, '[change-alerts] e-mail failed for a brand');
  }
  const { sent } = await dispatchBrandWebhook(
    row.brand_id,
    changeAlertPayload({ id: brand.id, name: brand.name }, day, fresh, competitors),
  );
  if (emails > 0 || sent > 0) await markNotified(ids);
  return { kept: ids.length, emails, webhooks: sent };
}

/**
 * The hourly pass.
 * @returns {Promise<{ brands: number, checked: number, changes: number, emails: number, webhooks: number }>}
 */
export async function runChangeAlerts(now = new Date()) {
  const result = { brands: 0, checked: 0, changes: 0, emails: 0, webhooks: 0 };
  const rows = await settingsRows();
  if (rows.length === 0) return result;
  // Paying workspaces only (all paid plans, owner 12-24): not a free trial.
  const active = await activeOrgIds(
    rows.map((row) => row.organization_id),
    { paidOnly: true },
  );
  const live = rows.filter((row) => active.has(row.organization_id));
  const orgs = await organizations([...new Set(live.map((row) => row.organization_id))]);
  const today = dayOf(now);
  for (const row of live) {
    result.brands += 1;
    try {
      if (row.last_checked_day && row.last_checked_day >= today) continue;
      const zone = trackingZoneOf(row.brands);
      const maxRuns = await brandMaxRuns(row.brand_id, orgMaxRuns(orgs.get(row.organization_id)));
      const runs = await runsByDay(row.brand_id, daysBefore(today, 1));
      const day = dayToCheck({
        today,
        lastChecked: row.last_checked_day,
        ready: (d) => dayIsReady({ day: d, now, zone, maxRuns, runs: runs.get(d) ?? [] }),
      });
      if (!day || !(await claimDay(row, day))) continue;
      result.checked += 1;
      const { kept, emails, webhooks } = await checkBrandDay(row, day);
      result.changes += kept;
      result.emails += emails;
      result.webhooks += webhooks;
    } catch (err) {
      logger.error({ err, brandId: row.brand_id }, '[change-alerts] check failed for a brand');
    }
  }
  if (result.checked) logger.info(result, '[change-alerts] brands checked');
  return result;
}
