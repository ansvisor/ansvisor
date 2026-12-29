import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/**
 * A workspace's automatic jobs (scale plan PR 6, 00631): the AI work that
 * runs by itself, which Ansvisor staff can turn off for one workspace or cap
 * per calendar month from its account page. The settings live in
 * `organizations.automation_settings` as `{ [job]: { enabled, monthly_cap } }`;
 * a job with no entry is on with no cap, as before the setting existed.
 * The same keys are in web/src/lib/automation-jobs.ts.
 *
 * Two more entries are read elsewhere: `site_audit` (applyAuditSetting,
 * plan-guard.js) and `sentiment`, which the staff page writes to each brand.
 *
 * What each job counts toward its cap, written by the job itself to
 * `automation_job_usage` as it works:
 * - content_opportunities: opportunities the nightly run wrote;
 * - prompt_suggestions: weekly suggestion runs;
 * - demand_analysis: prompts analyzed by the nightly and ten-minute sweeps;
 * - action_center: tasks written and tasks run by the nightly sweeps;
 * - competitor_timeline: brands read by the nightly pass;
 * - brand_facts: brand facts reads;
 * - page_opportunities: brands' nightly detection runs.
 */
export const AUTOMATION_JOBS = [
  'content_opportunities',
  'prompt_suggestions',
  'demand_analysis',
  'action_center',
  'competitor_timeline',
  'brand_facts',
  'page_opportunities',
];

/** The first moment of `now`'s calendar month, in UTC: a cap counts from here. */
export function monthStart(now = new Date()) {
  const at = new Date(now);
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

/**
 * One job's setting from a workspace's stored settings: on with no cap
 * unless the entry says otherwise. A cap that isn't a whole number of at
 * least 0 counts as none.
 *
 * @param {unknown} settings organizations.automation_settings
 * @param {string} job
 * @returns {{ enabled: boolean, monthlyCap: number | null }}
 */
export function jobSettingOf(settings, job) {
  const entry =
    settings && typeof settings === 'object' && !Array.isArray(settings) ? settings[job] : null;
  const enabled = entry?.enabled !== false;
  const cap = entry?.monthly_cap;
  const monthlyCap = Number.isInteger(cap) && cap >= 0 ? cap : null;
  return { enabled, monthlyCap };
}

/**
 * Why `job` doesn't run for this workspace now: 'off' when staff turned it
 * off, 'cap' when this month's count has reached its cap; null when it may
 * run. The count is read only for a job with a cap. A read that fails
 * throws: the caller decides (a sweep skips the workspace).
 *
 * @param {string} orgId
 * @param {string} job one of AUTOMATION_JOBS
 * @returns {Promise<'off' | 'cap' | null>}
 */
export async function automationJobBlocked(
  orgId,
  job,
  { db = supabaseAdmin, now = new Date() } = {},
) {
  const { data, error } = await db
    .from('organizations')
    .select('automation_settings')
    .eq('id', orgId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const { enabled, monthlyCap } = jobSettingOf(data?.automation_settings, job);
  if (!enabled) return 'off';
  if (monthlyCap === null) return null;
  if (monthlyCap === 0) return 'cap';
  const used = await jobUnitsThisMonth(orgId, job, { db, now });
  return used >= monthlyCap ? 'cap' : null;
}

/** What `job` counted for this workspace since the start of the calendar month. */
export async function jobUnitsThisMonth(orgId, job, { db = supabaseAdmin, now = new Date() } = {}) {
  const { data, error } = await db.rpc('automation_job_units', {
    p_organization_id: orgId,
    p_job: job,
    p_since: monthStart(now).toISOString(),
  });
  if (error) throw new Error(error.message);
  return Number(data) || 0;
}

/**
 * Count `units` of `job`'s work for this workspace toward its monthly cap.
 * Never throws: a write that fails is logged, and the work stays done.
 *
 * @param {string | null | undefined} orgId
 * @param {string} job
 * @param {number} units
 */
export async function recordJobUnits(orgId, job, units, { db = supabaseAdmin } = {}) {
  const count = Math.floor(Number(units) || 0);
  if (!orgId || count <= 0) return;
  try {
    const { error } = await db
      .from('automation_job_usage')
      .insert({ organization_id: orgId, job, units: count });
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.error({ err, orgId, job, units: count }, '[automation] job usage not recorded');
  }
}
