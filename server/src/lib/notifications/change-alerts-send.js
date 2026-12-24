import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { orgMaxRuns } from '../extra-runs.js';
import { trackingZoneOf } from '../tracking-schedule.js';
import { dayIsReady, dayOf } from '../warehouse-export.js';
import { brandMaxRuns, runsByDay } from '../warehouse-export-worker.js';
import { dispatchBrandWebhook } from '../webhook-dispatch.js';
import { activeOrgIds } from './choices.js';
import {
  COOLDOWN_DAYS,
  changeAlertPayload,
  dayToCheck,
  daysBefore,
  detectChanges,
  newChanges,
} from './change-alerts.js';

/**
 * Change alerts' sweep (00691), every hour: each brand with a settings row
 * whose newest day is in (after its last run, dayIsReady, as the warehouse
 * export waits for it) and not yet checked is compared once
 * (change_alert_sums, detectChanges). The changes not told within the
 * cooldown are kept in brand_change_alerts and sent to the brand's webhooks
 * that subscribe to change_alert.detected.
 *
 * The brand's day is claimed first (last_checked_day, moved forward only),
 * so two servers at once check it once. A brand's failure is logged and the
 * others go on.
 */

/** A database without 00691 yet: nothing to check. */
const MISSING = new Set(['42P01', 'PGRST205', 'PGRST202', '42883']);

/** Every enabled row on an active, non-demo brand of its own workspace. */
async function settingsRows() {
  const { data, error } = await supabaseAdmin
    .from('brand_change_alert_settings')
    .select(
      '*, brands!inner(id, name, organization_id, is_demo, is_active, tracking_time_zone, sentiment_enabled)',
    )
    .eq('enabled', true)
    .eq('brands.is_demo', false)
    .eq('brands.is_active', true);
  if (error) {
    if (MISSING.has(error.code)) {
      logger.warn({ code: error.code }, '[change-alerts] no brand_change_alert_settings table yet');
      return [];
    }
    throw new Error(`brand_change_alert_settings: ${error.message}`);
  }
  return (data ?? []).filter((row) => row.brands?.organization_id === row.organization_id);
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

/** Moves the brand's last checked day to `day`; false when another run got there first. */
async function claimDay(row, day) {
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

async function markNotified(ids) {
  const { error } = await supabaseAdmin
    .from('brand_change_alerts')
    .update({ notified_at: new Date().toISOString() })
    .in('id', ids);
  if (error) logger.warn({ err: error }, '[change-alerts] notified_at not written');
}

/**
 * One brand's check of `day`, once it is claimed. Returns how many changes
 * were kept and whether a webhook went.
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
  if (found.length === 0) return { kept: 0, webhooks: 0 };
  const fresh = newChanges(found, await recentAlerts(row.brand_id, row.organization_id, day), day);
  if (fresh.length === 0) return { kept: 0, webhooks: 0 };
  const ids = await keep(row, day, fresh);
  const { sent } = await dispatchBrandWebhook(
    row.brand_id,
    changeAlertPayload({ id: brand.id, name: brand.name }, day, fresh, competitors),
  );
  if (sent > 0) await markNotified(ids);
  return { kept: ids.length, webhooks: sent };
}

/**
 * The hourly pass.
 * @returns {Promise<{ brands: number, checked: number, changes: number, webhooks: number }>}
 */
export async function runChangeAlerts(now = new Date()) {
  const result = { brands: 0, checked: 0, changes: 0, webhooks: 0 };
  const rows = await settingsRows();
  if (rows.length === 0) return result;
  const active = await activeOrgIds(rows.map((row) => row.organization_id));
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
      const { kept, webhooks } = await checkBrandDay(row, day);
      result.changes += kept;
      result.webhooks += webhooks;
    } catch (err) {
      logger.error({ err, brandId: row.brand_id }, '[change-alerts] check failed for a brand');
    }
  }
  if (result.checked) logger.info(result, '[change-alerts] brands checked');
  return result;
}
