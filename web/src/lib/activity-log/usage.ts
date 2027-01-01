import { after } from 'next/server';
import { hasFeature } from '@/config/plans';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import type { ContentWrittenKind, SuggestionKind } from './actions';
import type { ExportFormat, ExportKind, ImportKind } from './transfers';
import { admin, detailText, recordActivity } from './record';
import type { ActivityVia } from './via';

/**
 * How a workspace is used, in its activity log (#3891): agent runs, with
 * the skills they used and how they ended, skills used in Chat, content
 * written, suggestions accepted and dismissed, Site Audits started, and data exported and imported. Server only. Names and titles
 * alone: never a prompt, a chat, an agent's instructions or what it wrote.
 * Written on the plans with the log; changes to settings and access are
 * written on every plan (record.ts). None of these throws, so a run ends the
 * same whether its row was written or not.
 *
 * The API server logs what runs there (server/src/lib/activity-usage.js).
 */

/** Whether the workspace's plan has the log. */
async function logsUsage(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId, await admin()), 'audit_log');
}

/** Skills' titles by their /names, in order: Ansvisor's own, else the workspace's; else the name. */
async function skillTitles(organizationId: string, names: readonly string[]): Promise<string[]> {
  // Loaded when a skill is named: exports and MCP don't need Chat's library.
  const { SKILL_LIBRARY } = await import('@/lib/chat/skills/library');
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
      // A run ends on its own, maybe while someone else's request is being answered.
      address: null,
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
      ...(use.scheduled ? { address: null } : {}),
    });
  } catch (err) {
    console.error('Activity log: could not write a skill used:', err);
  }
}

/** Who took data out or brought it in, for which brand, and how much. */
interface Transfer {
  organizationId: string;
  /** Null when it isn't one brand's: the activity log, a chat about no brand. */
  brandId: string | null;
  userId: string;
  /** Left out when it has no rows to count (a document). */
  rows?: number | null;
}

/** Data saved as a file: its kind, format and rows, never its name or contents. */
export async function logExport(
  entry: Transfer & { kind: ExportKind; format: ExportFormat },
): Promise<void> {
  await logTransfer('export.downloaded', entry, { kind: entry.kind, format: entry.format });
}

/** Data brought in from a file or a paste: its kind and rows. */
export async function logImport(entry: Transfer & { kind: ImportKind }): Promise<void> {
  await logTransfer('import.added', entry, { kind: entry.kind });
}

async function logTransfer(
  action: 'export.downloaded' | 'import.added',
  entry: Transfer,
  details: { kind: string; format?: string },
): Promise<void> {
  try {
    if (!(await logsUsage(entry.organizationId))) return;
    await recordActivity({
      organizationId: entry.organizationId,
      brandId: entry.brandId,
      actorId: entry.userId,
      action,
      details: { ...details, rows: entry.rows ?? undefined },
    });
  } catch (err) {
    console.error(`Activity log: could not write ${action}:`, err);
  }
}

/** Content a person had written through Chat or MCP; the API logs what its Content Agent writes. */
export async function logContentWritten(written: {
  organizationId: string;
  brandId: string;
  userId: string;
  kind: ContentWrittenKind;
  /** Suggested edits left; 1 without it. */
  count?: number;
  draftId?: string;
  via?: ActivityVia;
}): Promise<void> {
  try {
    if (!(await logsUsage(written.organizationId))) return;
    await recordActivity({
      organizationId: written.organizationId,
      brandId: written.brandId,
      actorId: written.userId,
      action: 'content.written',
      ...(written.draftId ? { target: { type: 'draft', id: written.draftId } } : {}),
      details: { kind: written.kind, count: written.count ?? 1, via: written.via },
    });
  } catch (err) {
    console.error('Activity log: could not write content written:', err);
  }
}

export type SuggestionDecision = 'accepted' | 'dismissed';

/** Suggestions of one brand accepted or dismissed at once: one row, with how many. */
export async function logSuggestions(decided: {
  organizationId: string;
  brandId: string;
  /** Null when the person can't be read: the row is written without them. */
  userId: string | null;
  kind: SuggestionKind;
  decision: SuggestionDecision;
  count: number;
  via?: ActivityVia;
}): Promise<void> {
  try {
    if (decided.count <= 0 || !(await logsUsage(decided.organizationId))) return;
    await recordActivity({
      organizationId: decided.organizationId,
      brandId: decided.brandId,
      actorId: decided.userId,
      action: `suggestion.${decided.decision}`,
      details: { kind: decided.kind, count: decided.count, via: decided.via },
    });
  } catch (err) {
    console.error('Activity log: could not write suggestions decided:', err);
  }
}

/**
 * What moving a content opportunity between statuses decides, as the API
 * reads it (activity-usage.js, opportunityDecision); null for nothing new.
 */
export function opportunityDecision(from: string, to: string): SuggestionDecision | null {
  if (to === 'dismissed') return from === 'dismissed' ? null : 'dismissed';
  return ['sent', 'in_progress', 'done'].includes(to) &&
    ['new', 'reviewed', 'dismissed'].includes(from)
    ? 'accepted'
    : null;
}

/** A Site Audit started through MCP; the API logs the ones from the app and Chat. */
export async function logMcpAudit(audit: {
  organizationId: string;
  brandId: string;
  userId: string;
  auditId: string;
}): Promise<void> {
  try {
    if (!(await logsUsage(audit.organizationId))) return;
    await recordActivity({
      organizationId: audit.organizationId,
      brandId: audit.brandId,
      actorId: audit.userId,
      action: 'site_audit.started',
      target: { type: 'site_audit', id: audit.auditId },
      details: { count: 1, via: 'mcp' },
    });
  } catch (err) {
    console.error('Activity log: could not write a Site Audit:', err);
  }
}

/** Logs once the answer is on its way, so a download never waits for its row. */
export function logAfterAnswer(log: () => Promise<void>): void {
  try {
    after(log);
  } catch {
    // Outside a request (a script, a test): written now, not waited for.
    void log();
  }
}
