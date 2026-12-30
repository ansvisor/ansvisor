import { isSubscriptionActive, toPlanId } from '@/config/plans';
import { addMonthsUtc } from '@/lib/billing/add-ons';
import { quotaWindowEnd } from '@/lib/billing/quota-window';
import { MONTHLY_PROMPTS, TRIAL_MONTHLY_PROMPTS } from '@/lib/prompts/writing-limits';
import { isUuid } from '@/lib/staff-accounts';
import {
  WRITING_SOURCES,
  writingFromStored,
  type PromptWritingState,
} from '@/lib/staff-prompt-writing';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** When the workspace's monthly count starts again, as the server's quotaPeriodStart. */
export function writingWindowEnd(
  org: { subscription_ends_at: string | null; subscription_status: string | null },
  now = new Date(),
): Date {
  return quotaWindowEnd(
    isSubscriptionActive(org.subscription_status) ? org.subscription_ends_at : null,
    now,
  );
}

/**
 * The prompts AI wrote for a workspace this month, by source, with what they
 * cost us, and staff's settings (00765). Null when there is no such workspace.
 */
export async function loadPromptWriting(id: string): Promise<PromptWritingState | null> {
  if (!isUuid(id)) return null;
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select('plan, subscription_status, subscription_ends_at, trial_without_card, prompt_writing')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) return null;
  const end = writingWindowEnd(org);
  const { data, error: usageError } = await supabaseAdmin.rpc('prompt_writing_by_source', {
    p_organization_id: id,
    p_since: addMonthsUtc(end, -1).toISOString(),
  });
  if (usageError) throw new Error(usageError.message);
  const rows = (data ?? []) as { source: string; prompts: number; cost_usd: number }[];
  const plan = toPlanId(org.plan);
  // As the server's trial (plan-guard.js): an Enterprise contract is never one.
  const trial =
    plan !== 'enterprise' &&
    (org.subscription_status === 'trialing' || org.trial_without_card === true);
  const monthly: Partial<Record<string, number>> = MONTHLY_PROMPTS;
  return {
    settings: writingFromStored(org.prompt_writing),
    planMonthly: trial ? TRIAL_MONTHLY_PROMPTS : (monthly[plan] ?? MONTHLY_PROMPTS.starter),
    bySource: Object.fromEntries(
      WRITING_SOURCES.map((source) => {
        const row = rows.find((r) => r.source === source);
        return [
          source,
          { prompts: Number(row?.prompts ?? 0), costUsd: Number(row?.cost_usd ?? 0) },
        ];
      }),
    ) as PromptWritingState['bySource'],
    resetsAt: end.toISOString(),
  };
}
