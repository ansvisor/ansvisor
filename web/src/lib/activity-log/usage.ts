import { hasFeature } from '@/config/plans';
import { SKILL_LIBRARY } from '@/lib/chat/skills/library';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { admin, detailText, recordActivity } from './record';

/**
 * How a workspace is used, in its activity log (#3891): agent runs, with
 * the skills they used and how they ended, and skills used in Chat. Server
 * only. Names and titles alone: never a prompt, a chat, an agent's
 * instructions or what it wrote. Written on the plans with the log; changes
 * to settings and access are written on every plan (record.ts). None of
 * these throws, so a run ends the same whether its row was written or not.
 */

/** Whether the workspace's plan has the log. */
async function logsUsage(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId, await admin()), 'audit_log');
}

/** Skills' titles by their /names, in order: Ansvisor's own, else the workspace's; else the name. */
async function skillTitles(organizationId: string, names: readonly string[]): Promise<string[]> {
  const titles = new Map(SKILL_LIBRARY.map((skill) => [skill.name, skill.title]));
  const own = names.filter((name) => !titles.has(name));
  if (own.length > 0) {
    const { data, error } = await (await admin())
      .from('chat_skills')
      .select('name, title')
      .eq('organization_id', organizationId)
      .in('name', own);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { name: string; title: string }[]) {
      titles.set(row.name, row.title);
    }
  }
  return names.map((name) => detailText(titles.get(name)) ?? name);
}

/** How an agent run ended. */
export type AgentRunEnd = 'done' | 'failed' | 'stopped';

/**
 * An agent run that ended, as the person it acted as: who clicked Run now
 * or Run agent, or the agent's owner for one a schedule or a signal started
 * (details.trigger says which). `skills`: the ones it loaded, by name.
 */
export async function logAgentRun(
  run: {
    organization_id: string;
    brand_id: string | null;
    agent_id: string | null;
    acting_user_id: string | null;
    trigger_kind: string;
  },
  end: { status: AgentRunEnd; reason?: string | null; skills?: readonly string[] },
): Promise<void> {
  try {
    if (!(await logsUsage(run.organization_id))) return;
    let name: string | null = null;
    if (run.agent_id) {
      const { data, error } = await (await admin())
        .from('chat_agents')
        .select('name')
        .eq('id', run.agent_id)
        .eq('organization_id', run.organization_id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      name = (data as { name: string } | null)?.name ?? null;
    }
    const skills = await skillTitles(run.organization_id, end.skills ?? []);
    await recordActivity({
      organizationId: run.organization_id,
      brandId: run.brand_id,
      actorId: run.acting_user_id,
      action: 'agent.run_ended',
      target: { type: 'agent', id: run.agent_id },
      details: {
        name: detailText(name),
        trigger: run.trigger_kind,
        status: end.status,
        reason: end.reason ?? undefined,
        skills: skills.length > 0 ? skills : undefined,
      },
    });
  } catch (err) {
    console.error('Activity log: could not write an agent run:', err);
  }
}

/**
 * A skill used in a person's chat: called by its /name, or picked by Chat
 * for what they asked. An agent's skills are in its run's row instead.
 */
export async function logSkillUsed(use: {
  organizationId: string;
  brandId: string | null;
  userId: string;
  /** The workspace skill's row; null for Ansvisor's own. */
  skillId: string | null;
  title: string;
  pickedByChat: boolean;
  /** From a message Chat sends on a schedule. */
  scheduled: boolean;
}): Promise<void> {
  try {
    if (!(await logsUsage(use.organizationId))) return;
    await recordActivity({
      organizationId: use.organizationId,
      brandId: use.brandId,
      actorId: use.userId,
      action: 'agent.skill_used',
      target: { type: 'skill', id: use.skillId },
      details: {
        name: detailText(use.title),
        pickedByChat: use.pickedByChat || undefined,
        scheduled: use.scheduled || undefined,
      },
    });
  } catch (err) {
    console.error('Activity log: could not write a skill used:', err);
  }
}
