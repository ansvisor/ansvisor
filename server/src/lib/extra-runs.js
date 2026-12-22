/**
 * The hourly start of prompts' extra runs a day (00638, daily-runs.js). On
 * the cloud, every hour, each workspace's prompts on more than one run whose
 * run hour this is are asked, one tracking job per brand with only those
 * prompts. The worker asks a prompt × engine × location only while its
 * answers today are fewer than its runs due so far (answered-today.js), so
 * a job that comes twice, or after the daily run asked it already, asks
 * nothing more; a run hour missed (a deploy, a restart) is topped up by the
 * next.
 *
 * Only where staff allowed the workspace more runs (organizations
 * max_daily_runs) on a plan that has them, with an active subscription and
 * daily monitoring, as the daily run (tracking-brands.js dailyRunEligible). Runs with
 * the hourly pass of the daily runs in their brands' time zones
 * (local-tracking.js). Logs carry counts and ids, never names.
 */

import supabaseAdmin from '../config/supabase.js';
import { getPlan, hasFeature, isSubscriptionActive } from '../config/plans.js';
import { logger } from './logger.js';
import { effectiveMaxDailyRuns, isRunHour, promptRuns, runZoneOf } from './daily-runs.js';

const PAGE = 1000;
const CHUNK = 200;

/**
 * Active prompts on more than one run a day, with their brand. Few: the
 * partial index of 00638 holds only them.
 *
 * @returns {Promise<{ id: string, daily_runs: number, brand: object }[]>}
 */
export async function listMultiRunPrompts() {
  const prompts = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select(
        'id, daily_runs, prompt_sets!prompts_prompt_set_id_fkey!inner(brands!prompt_sets_brand_id_fkey!inner(id, organization_id, tracking_time_zone, is_active, is_demo))',
      )
      .gt('daily_runs', 1)
      .eq('is_active', true)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`multi-run prompts: ${error.message}`);
    for (const row of data ?? []) {
      const brand = row.prompt_sets?.brands;
      if (!brand || !brand.is_active || brand.is_demo) continue;
      prompts.push({ id: row.id, daily_runs: row.daily_runs, brand });
    }
    if (!data || data.length < PAGE) return prompts;
  }
}

/**
 * The workspaces' rows the check needs, by id.
 *
 * @param {string[]} ids
 * @returns {Promise<Map<string, object>>}
 */
export async function loadRunOrgs(ids) {
  const orgs = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await supabaseAdmin
      .from('organizations')
      .select('id, plan, subscription_status, max_daily_runs')
      .in('id', ids.slice(i, i + CHUNK));
    if (error) throw new Error(`multi-run workspaces: ${error.message}`);
    for (const org of data ?? []) orgs.set(org.id, org);
  }
  return orgs;
}

/**
 * The most runs a day a workspace's prompts have now: 1 when it may not run
 * them more often (a plan without it, no active subscription, no daily
 * monitoring).
 */
export function orgMaxRuns(org) {
  if (!org || !isSubscriptionActive(org.subscription_status)) return 1;
  if (!hasFeature(getPlan(org.plan), 'daily_monitoring')) return 1;
  return effectiveMaxDailyRuns(org.plan, org.max_daily_runs);
}

/**
 * One hour's pass: queues each brand's prompts whose run hour this is.
 *
 * @param {{
 *   now?: Date,
 *   queue: (brandId: string, promptIds: string[]) => Promise<void>,
 *   listPrompts?: typeof listMultiRunPrompts,
 *   loadOrgs?: typeof loadRunOrgs,
 * }} deps
 * @returns {Promise<{ prompts: number, brands: number, started: number, failed: number }>}
 */
export async function runExtraRuns({
  now = new Date(),
  queue,
  listPrompts = listMultiRunPrompts,
  loadOrgs = loadRunOrgs,
}) {
  const stats = { prompts: 0, brands: 0, started: 0, failed: 0 };
  const prompts = await listPrompts();
  if (prompts.length === 0) return stats;
  const orgs = await loadOrgs([...new Set(prompts.map((p) => p.brand.organization_id))]);

  /** brand id → the prompt ids whose run hour this is */
  const due = new Map();
  for (const prompt of prompts) {
    const runs = promptRuns(prompt, orgMaxRuns(orgs.get(prompt.brand.organization_id)));
    if (runs < 2 || !isRunHour(runs, runZoneOf(prompt.brand), now)) continue;
    if (!due.has(prompt.brand.id)) due.set(prompt.brand.id, []);
    due.get(prompt.brand.id).push(prompt.id);
    stats.prompts++;
  }
  stats.brands = due.size;

  for (const [brandId, promptIds] of due) {
    try {
      await queue(brandId, promptIds);
      stats.started++;
    } catch (err) {
      stats.failed++;
      logger.error({ err, brandId }, '[extra-runs] run not queued');
    }
  }
  return stats;
}
