import type { PlanLimits } from '@/config/plans';
import { accountTrialOf } from '@/lib/account-trial';

/**
 * What is left of a trial's rights that no plan limit counts
 * (lib/account-trial.ts). Null when the account has no such trial: no limit
 * of this kind. Server only (service role, by the organization's id): what a
 * person's own session can't see still counts. A read that fails throws. The
 * admin client is loaded only where there is a trial to count.
 */

/** A used-up right's stable code; the web words it (serverErrors.trial_right). */
export const TRIAL_RIGHT = 'trial_right';

/** Prompts it may still add: those made since the trial started count. */
export async function trialPromptRoom(
  limits: PlanLimits,
  organizationId: string,
): Promise<number | null> {
  const trial = accountTrialOf(limits);
  if (!trial) return null;
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { count, error } = await supabaseAdmin
    .from('prompts')
    .select('id, prompt_sets!inner(brands!inner(organization_id))', { count: 'exact', head: true })
    .eq('prompt_sets.brands.organization_id', organizationId)
    .gte('created_at', trial.since);
  if (error) throw new Error(`trial prompts: ${error.message}`);
  return Math.max(0, trial.addedPrompts - (count ?? 0));
}

/** Questions it may still ask in Chat: the messages sent since the trial started count. */
export async function trialQuestionRoom(
  limits: PlanLimits,
  organizationId: string,
): Promise<number | null> {
  const trial = accountTrialOf(limits);
  if (!trial) return null;
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { count, error } = await supabaseAdmin
    .from('chat_messages')
    .select('id, chat_conversations!inner(organization_id)', { count: 'exact', head: true })
    .eq('chat_conversations.organization_id', organizationId)
    .eq('role', 'user')
    .gte('created_at', trial.since);
  if (error) throw new Error(`trial questions: ${error.message}`);
  return Math.max(0, trial.chatQuestions - (count ?? 0));
}

/** The stable code of what a trial keeps closed; the web words it (serverErrors.trial_closed). */
export const TRIAL_CLOSED_CODE = 'trial_closed';

/** A server action refused for it: production keeps the digest, which the browser words. */
export class TrialClosedError extends Error {
  readonly digest = TRIAL_CLOSED_CODE;

  constructor() {
    super('Closed in this trial');
    this.name = 'TrialClosedError';
  }
}

/**
 * Whether the organization is in a trial that saves no files and makes no
 * reports. Only an account on Enterprise has one, as for every other
 * plan_overrides (getOrgPlan).
 */
export async function trialFilesClosed(organizationId: string): Promise<boolean> {
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('plan, plan_overrides')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(`trial files: ${error.message}`);
  return data?.plan === 'enterprise' && accountTrialOf(data.plan_overrides)?.filesClosed === true;
}
