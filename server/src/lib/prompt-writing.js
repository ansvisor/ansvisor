import supabaseAdmin from '../config/supabase.js';
import { isCloud } from '../config/plans.js';
import { logger } from './logger.js';
import { getOrgPlan, quotaPeriodStart } from './plan-guard.js';
import { shiftMonthClamped } from './quota-period.js';
import { withWritingCost } from './writing-cost.js';

/**
 * The monthly allowance of prompts AI writes for a workspace (owner,
 * 2026-12-28): the ones a person asks for by topic, from their keywords or
 * with Find New Prompts. Typed or imported prompts and automatic lists don't
 * count. A month is the plan's billing month (quotaPeriodStart).
 *
 * Staff set a workspace's own allowance, more or less than the plan's, add
 * some for the month or turn writing off (organizations.prompt_writing,
 * 00765; the web's lib/staff-prompt-writing.ts writes it).
 *
 * Self-hosted has no allowance and counts nothing.
 */

/** Prompts a month, by plan; the web's plan cards name them too (lib/prompts/writing-limits.ts). */
export const MONTHLY_PROMPTS = { starter: 500, growth: 2_500, enterprise: 20_000 };
/** A free trial's, with a card or without, whatever the plan. */
export const TRIAL_MONTHLY_PROMPTS = 250;

/** Refusal codes the web reads. */
export const WRITING_LIMIT = 'writing_limit';
export const WRITING_OFF = 'writing_off';

/** The plan's allowance, before staff's own. */
export function planMonthlyPrompts(plan) {
  if (plan?.trial === true || plan?.noCardTrial === true) return TRIAL_MONTHLY_PROMPTS;
  return MONTHLY_PROMPTS[plan?.id] ?? MONTHLY_PROMPTS.starter;
}

const whole = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** Staff's settings as stored: anything not of its shape is none. */
export function writingSettings(raw, now = new Date()) {
  const stored = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const until = new Date(stored.extra?.until ?? 0);
  return {
    enabled: stored.enabled !== false,
    monthly: whole(stored.monthly) ? stored.monthly : null,
    extra: whole(stored.extra?.prompts) && until > now ? stored.extra.prompts : 0,
  };
}

/** The workspace's allowance this month: { plan, enabled, limit, since, until }. */
async function allowance(orgId, now = new Date()) {
  const [plan, since, org] = await Promise.all([
    getOrgPlan(orgId),
    quotaPeriodStart(orgId, now),
    supabaseAdmin.from('organizations').select('prompt_writing').eq('id', orgId).maybeSingle(),
  ]);
  if (org.error) throw new Error(`prompt writing settings: ${org.error.message}`);
  const own = writingSettings(org.data?.prompt_writing, now);
  return {
    plan,
    enabled: own.enabled,
    limit: (own.monthly ?? planMonthlyPrompts(plan)) + own.extra,
    since,
    until: shiftMonthClamped(since, 1),
  };
}

const refusal = (status, code, message) => Object.assign(new Error(message), { status, code });

/**
 * The month's count for the page: { unlimited: true } self-hosted, else
 * { limit, used, remaining, enabled, resetsAt }.
 */
export async function promptWritingUsage(orgId) {
  if (!isCloud()) return { unlimited: true };
  const { enabled, limit, since, until } = await allowance(orgId);
  const { data, error } = await supabaseAdmin.rpc('prompt_writing_by_source', {
    p_organization_id: orgId,
    p_since: since.toISOString(),
  });
  if (error) throw new Error(`prompt writing usage: ${error.message}`);
  const used = (data ?? []).reduce((sum, row) => sum + Number(row.prompts ?? 0), 0);
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    enabled,
    resetsAt: until.toISOString(),
  };
}

/**
 * Holds up to `prompts` of the month's allowance, then runs `write(granted)`,
 * which resolves to { value, written }: what it wrote is what counts, and
 * nothing when it throws. With less left than asked, `granted` is what is
 * left; with none it throws `writing_limit`, and `writing_off` when staff
 * turned writing off. Resolves to `value`.
 *
 * `held` is called once the hold is made, for a caller that answers its
 * request before the writing ends.
 */
export async function writePrompts({ orgId, brandId, source, prompts, held }, write) {
  if (!isCloud()) {
    held?.(prompts);
    return (await write(prompts)).value;
  }
  const { enabled, limit, since } = await allowance(orgId);
  if (!enabled) {
    throw refusal(403, WRITING_OFF, 'Writing prompts with AI is off for this workspace.');
  }
  const { data, error } = await supabaseAdmin
    .rpc('hold_prompt_writing', {
      p_organization_id: orgId,
      p_brand_id: brandId,
      p_source: source,
      p_prompts: prompts,
      p_limit: limit,
      p_since: since.toISOString(),
    })
    .single();
  if (error) throw new Error(`prompt writing hold: ${error.message}`);
  if (!data.hold_id) {
    throw refusal(403, WRITING_LIMIT, `This month's ${limit} prompts are written.`);
  }
  const granted = Number(data.granted);
  held?.(granted);
  return withWritingCost(async (cost) => {
    let written = 0;
    try {
      const done = await write(granted);
      written = Math.min(granted, Math.max(0, done.written));
      return done.value;
    } finally {
      const { error: settleError } = await supabaseAdmin
        .from('prompt_writing_usage')
        .update({ prompts: written, cost_usd: cost(), settled_at: new Date().toISOString() })
        .eq('id', data.hold_id)
        .eq('organization_id', orgId);
      // The hold stops counting after an hour by itself.
      if (settleError) logger.error({ err: settleError, orgId }, 'prompt writing not settled');
    }
  });
}
