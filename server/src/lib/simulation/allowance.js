import supabaseAdmin from '../../config/supabase.js';
import { isCloud } from '../../config/plans.js';
import { logger } from '../logger.js';
import { quotaPeriodStart } from '../plan-guard.js';
import { shiftMonthClamped } from '../quota-period.js';
import { readAccess } from './access.js';

/**
 * The prompts a workspace may simulate a month (00823), counted on their own:
 * a simulation's model calls draw nothing from the plan's AI budget. A prompt
 * simulated once is one in each country, on however many platforms, and the workspace's
 * brands share the number. One that gave no result isn't counted, so a run
 * that failed uses none.
 *
 * Packs bought on top (00840) go after the plan's own number, the one ending
 * soonest first. The database works out what a run took from where, and gives
 * back what had no result.
 *
 * A month is the plan's billing month (quotaPeriodStart). A free account's, a
 * trial's and an account made by hand's number is for once instead (access.js). Self-hosted has no
 * allowance and counts nothing.
 */

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

/** The number, and since when it counts: this month's, or for once (`endsAt` where that has an end). */
async function countOf(db, orgId) {
  const [access, month] = await Promise.all([readAccess(orgId, { db }), quotaPeriodStart(orgId)]);
  const once = access.since !== null;
  return { ...access, once, since: once ? new Date(access.since) : month };
}

/**
 * What the screens show: null without an allowance, else the count. `once` for
 * a number that doesn't start again: then `resetsAt` is null. `trying` for the
 * few prompts to try it: once they are used it takes a paid plan to go on.
 * `left` is all that is left, `packs` what of it bought packs hold.
 */
export async function readAllowance(orgId, { db = supabaseAdmin } = {}) {
  if (!isCloud()) return null;
  const { kind, limit, since, once, endsAt } = await countOf(db, orgId);
  const [usage, bought] = await Promise.all([
    db.rpc('simulation_prompts_used', {
      p_organization_id: orgId,
      p_since: since.toISOString(),
    }),
    db.rpc('simulation_packs_left', { p_organization_id: orgId }),
  ]);
  const [row] = must(usage, 'usage read');
  const used = Number(row?.prompts ?? 0);
  const packs = must(bought, 'packs read').filter((p) => p.prompts_left > 0);
  const inPacks = packs.reduce((sum, p) => sum + p.prompts_left, 0);
  return {
    limit,
    used,
    left: Math.max(0, limit - used) + inPacks,
    resetsAt: once ? null : shiftMonthClamped(since, 1).toISOString(),
    ...(once && { once, endsAt }),
    ...(kind === 'try' && { trying: true }),
    // The first ends soonest; `until` is that one's day.
    ...(inPacks > 0 && { packs: { left: inPacks, until: packs[0].expires_at } }),
  };
}

/**
 * Refuses with 403 `used_up` where the prompts to try it are used: nothing
 * starts or is saved then, while the results stay open. Any other number that
 * is used keeps back a start alone (holdPrompts).
 */
export async function assertNotUsedUp(orgId, { db = supabaseAdmin } = {}) {
  const access = await readAccess(orgId, { db });
  if (access?.kind !== 'try') return;
  const { left, limit } = await readAllowance(orgId, { db });
  if (left) return;
  throw Object.assign(
    new Error(
      `The ${limit} free prompts of Customer Simulation are used. To go on, move to a paid plan: write to us. The results can still be read.`,
    ),
    { code: 'used_up', status: 403 },
  );
}

/** Holds a run's prompts before it is made, the month's first and then packs'; false when fewer are left. */
export async function holdPrompts({ orgId, brandId, runId, prompts }, { db = supabaseAdmin } = {}) {
  if (!isCloud()) return true;
  const { open, limit, since } = await countOf(db, orgId);
  if (!open) return false;
  return must(
    await db.rpc('hold_simulation_prompts', {
      p_organization_id: orgId,
      p_brand_id: brandId,
      p_run_id: runId,
      p_prompts: prompts,
      p_limit: limit,
      p_since: since.toISOString(),
    }),
    'prompts held',
  );
}

/**
 * Sets a run's hold to the prompts that gave a result, and what its model
 * calls cost us, or spent on the workspace's own key (`own`, reader.js). `withoutResult`: an AI agent
 * run's tasks that gave none (00836). Never
 * throws: a hold left as it was counts by how its run ended (00823).
 */
export async function settlePrompts(
  { runId, prompts, costUsd = 0, own = null, withoutResult },
  { db = supabaseAdmin } = {},
) {
  if (!isCloud()) return;
  const { error } = await db
    .from('simulation_usage')
    .update({
      prompts,
      cost_usd: costUsd,
      settled_at: new Date().toISOString(),
      ...own,
      ...(withoutResult !== undefined && { without_result: withoutResult }),
    })
    .eq('run_id', runId);
  if (error) logger.error({ err: error, runId }, 'simulation prompts not settled');
}

/**
 * Keeps what a run under way has cost us so far, so that a run taken up again
 * after a server stopped goes on from there. Never throws.
 */
export async function keepCost({ runId, costUsd }, { db = supabaseAdmin } = {}) {
  if (!isCloud() || !costUsd) return;
  const { error } = await db
    .from('simulation_usage')
    .update({ cost_usd: costUsd })
    .eq('run_id', runId);
  if (error) logger.warn({ err: error, runId }, 'simulation cost not kept');
}

/** What keepCost kept; 0 when there is none or it can't be read. */
export async function costSoFar(runId, { db = supabaseAdmin } = {}) {
  const { data } = await db
    .from('simulation_usage')
    .select('cost_usd')
    .eq('run_id', runId)
    .maybeSingle();
  return Number(data?.cost_usd) || 0;
}
