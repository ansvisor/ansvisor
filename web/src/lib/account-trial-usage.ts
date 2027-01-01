import { accountTrialOf } from '@/lib/account-trial';
import { trialPromptRoom, trialQuestionRoom } from '@/lib/account-trial-room';
import { TRIAL_PROMPTS } from '@/lib/simulation/access';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { PlanLimits } from '@/config/plans';
import { FAQ_PAGES_PER_CONTENT } from '@/lib/content-usage';
import { getOrgLocationUsage } from '@/lib/prompt-locations';
import type { TrialRight } from '@/lib/staff-account-access';

/** A right of a trial given by hand, and how much of it is used. */
export interface TrialRightUsage {
  key: Exclude<TrialRight, 'aiUsd'>;
  used: number;
  limit: number;
}

/**
 * How much of each right a trial has used, counted from its start as the
 * guards count it: the app's own (lib/account-trial-room.ts) and the server's
 * (server/src/lib/plan-guard.js, prompt-writing.js). The money AI may cost
 * isn't among them: it is staff's own safeguard. A right without a limit is
 * left out; null for an account without such a trial. Server only (service
 * role, by the organization's id). A read that fails throws.
 */
export async function trialRightsUsage(
  limits: PlanLimits,
  /** organizations.prompt_writing: staff's allowance of prompts AI writes. */
  promptWriting: unknown,
  organizationId: string,
): Promise<TrialRightUsage[] | null> {
  const trial = accountTrialOf(limits);
  if (!trial) return null;
  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const counted = async (table: 'opportunity_usage' | 'faq_page_usage' | 'site_audit_usage') => {
    const { count, error } = await supabaseAdmin
      .from(table)
      .select('*', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .gte('used_at', trial.since);
    if (error) throw new Error(`${table}: ${error.message}`);
    return count ?? 0;
  };
  const contents = async () => {
    const { data, error } = await supabaseAdmin
      .from('prompt_improve_usage')
      .select('content_draft_id')
      .eq('organization_id', organizationId)
      .eq('feature', 'content')
      .not('content_draft_id', 'is', null)
      .gte('used_at', trial.since)
      .limit(1000);
    if (error) throw new Error(`trial contents: ${error.message}`);
    return new Set(
      ((data ?? []) as { content_draft_id: string }[]).map((row) => row.content_draft_id),
    ).size;
  };
  const written = async () => {
    const { data, error } = await supabaseAdmin.rpc('prompt_writing_by_source', {
      p_organization_id: organizationId,
      p_since: trial.since,
    });
    if (error) throw new Error(`prompt writing: ${error.message}`);
    return ((data ?? []) as { prompts: number }[]).reduce(
      (sum, row) => sum + Number(row.prompts ?? 0),
      0,
    );
  };

  /** None while the simulation is off, or a number of staff's takes the trial's place. */
  const simulated = async () => {
    if (!simulationEnabled()) return null;
    const [own, used] = await Promise.all([
      supabaseAdmin
        .from('simulation_allowances')
        .select('monthly_prompts')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      supabaseAdmin.rpc('simulation_prompts_used', {
        p_organization_id: organizationId,
        p_since: trial.since,
      }),
    ]);
    const error = own.error ?? used.error;
    if (error) throw new Error(`simulated prompts: ${error.message}`);
    const [row] = (used.data ?? []) as { prompts: number }[];
    return own.data ? null : Number(row?.prompts ?? 0);
  };

  const [
    tracked,
    promptRoom,
    suggested,
    opportunities,
    faqPages,
    drafts,
    audits,
    questionRoom,
    simulations,
  ] = await Promise.all([
    getOrgLocationUsage(supabaseAdmin, organizationId),
    trialPromptRoom(limits, organizationId),
    written(),
    counted('opportunity_usage'),
    counted('faq_page_usage'),
    contents(),
    counted('site_audit_usage'),
    trialQuestionRoom(limits, organizationId),
    simulated(),
  ]);
  const monthly = (promptWriting as { monthly?: unknown } | null)?.monthly;
  const rights: TrialRightUsage[] = [
    { key: 'tracked', used: Math.ceil(tracked.total), limit: limits.maxPrompts },
    {
      key: 'addedPrompts',
      used: trial.addedPrompts - (promptRoom ?? 0),
      limit: trial.addedPrompts,
    },
    {
      key: 'promptSuggestions',
      used: suggested,
      limit: typeof monthly === 'number' ? monthly : -1,
    },
    {
      key: 'contentSuggestions',
      used: opportunities + Math.ceil(faqPages / FAQ_PAGES_PER_CONTENT),
      limit: limits.maxOpportunitiesPerMonth ?? -1,
    },
    { key: 'contents', used: drafts, limit: trial.contents },
    { key: 'audits', used: audits, limit: limits.maxSiteAudits },
    {
      key: 'chatQuestions',
      used: trial.chatQuestions - (questionRoom ?? 0),
      limit: trial.chatQuestions,
    },
    ...(simulations === null
      ? []
      : [
          {
            key: 'simulatedPrompts' as const,
            used: simulations,
            // 0 closes it, so there is nothing to have left.
            limit: (trial.simulatedPrompts ?? TRIAL_PROMPTS) || -1,
          },
        ]),
  ];
  return rights
    .filter((right) => right.limit >= 0)
    .map((right) => ({ ...right, used: Math.min(right.used, right.limit) }));
}
