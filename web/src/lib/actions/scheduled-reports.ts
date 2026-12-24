'use server';

import { z } from 'zod';
import { chatAgenticEnabled } from '@/lib/chat/flag';
import {
  REPORT_SKILLS,
  reportAgentsOf,
  scheduledReportsOf,
  type ScheduledReportsRead,
} from '@/lib/reports/scheduled';
import { createClient } from '@/lib/supabase/server';

/**
 * Reports › Scheduled (the owner's mockup, 2026-11-30; lib/reports/scheduled.ts):
 * a brand's reports made on a schedule, by Chat's agents and scheduled jobs.
 * Read only, and only as the signed-in person through their own session, so
 * the tables' row-level security decides what they see, as on Agent Center
 * and Chat › Scheduled: an agent its owner, everyone for a workspace agent
 * and every agent for an Admin (can_see_chat_agent), with its versions,
 * triggers and runs following it; a job its creator and the Admins, on a
 * brand they reach; a saved report and the Activity log's line naming it
 * the same way. Nothing is changed, so nothing is gated on the plan.
 * Behind CHAT_AGENTIC; never throws (#1777): a read that fails says so.
 */

/** Agents read at most, as Agent Center's list reads them. */
const AGENTS_MAX = 500;
/** Report agents and jobs whose last run is looked up. */
const ROWS_MAX = 50;

const UUID = z.guid();

export async function getScheduledReports(brandId: string): Promise<ScheduledReportsRead> {
  if (!UUID.safeParse(brandId).success) return { ok: false };
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false };
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw new Error(`profiles: ${profileError.message}`);
    if (!profile?.organization_id || !chatAgenticEnabled(profile.organization_id)) {
      return { ok: false };
    }

    const [agentsRead, jobsRead] = await Promise.all([
      supabase
        .from('chat_agents')
        .select('id, name, status, version')
        .eq('organization_id', profile.organization_id)
        .in('status', ['active', 'paused'])
        .order('updated_at', { ascending: false })
        .limit(AGENTS_MAX),
      supabase
        .from('chat_schedules')
        .select(
          'id, kind, title, skill_name, brand_id, rrule, timezone, due_at, next_run_at, enabled, created_by, conversation_id',
        )
        .eq('organization_id', profile.organization_id)
        .eq('brand_id', brandId)
        .in('skill_name', [...REPORT_SKILLS])
        .in('kind', ['once', 'recurring'])
        .order('created_at', { ascending: false })
        .limit(ROWS_MAX),
    ]);
    if (agentsRead.error) throw new Error(`chat_agents: ${agentsRead.error.message}`);
    if (jobsRead.error) throw new Error(`chat_schedules: ${jobsRead.error.message}`);
    const agents = agentsRead.data ?? [];
    const jobs = jobsRead.data ?? [];

    // Each agent's current version: what it does and the brands it covers.
    const versionsRead = agents.length
      ? await supabase
          .from('chat_agent_versions')
          .select('agent_id, version, skill_ids, scope')
          .in(
            'agent_id',
            agents.map((a) => a.id),
          )
          .in('version', [...new Set(agents.map((a) => a.version))])
      : { data: [], error: null };
    if (versionsRead.error) throw new Error(`chat_agent_versions: ${versionsRead.error.message}`);
    const reportAgents = reportAgentsOf(agents, versionsRead.data ?? [], brandId).slice(
      0,
      ROWS_MAX,
    );
    const agentIds = reportAgents.map((a) => a.id);

    const [triggersRead, agentRuns, jobRuns] = await Promise.all([
      agentIds.length
        ? supabase
            .from('chat_agent_triggers')
            .select('agent_id, config_json, enabled')
            .in('agent_id', agentIds)
            .eq('kind', 'schedule')
        : Promise.resolve({ data: [], error: null }),
      // The newest done run of each, on this brand: one read each, so a daily agent's
      // runs never crowd a weekly one's out.
      Promise.all(
        agentIds.map(async (id) => {
          const { data, error } = await supabase
            .from('chat_agent_runs')
            .select('id, agent_id, queued_at, finished_at')
            .eq('agent_id', id)
            .eq('brand_id', brandId)
            .eq('status', 'done')
            .order('queued_at', { ascending: false })
            .limit(1);
          if (error) throw new Error(`chat_agent_runs: ${error.message}`);
          return (data ?? []).flatMap((run) =>
            run.agent_id ? [{ ...run, agent_id: run.agent_id }] : [],
          );
        }),
      ),
      Promise.all(
        jobs.map(async (job) => {
          const { data, error } = await supabase
            .from('chat_schedule_runs')
            .select('schedule_id, started_at, ended_at')
            .eq('schedule_id', job.id)
            .eq('status', 'done')
            .order('started_at', { ascending: false })
            .limit(1);
          if (error) throw new Error(`chat_schedule_runs: ${error.message}`);
          return data ?? [];
        }),
      ),
    ]);
    if (triggersRead.error) throw new Error(`chat_agent_triggers: ${triggersRead.error.message}`);
    const lastRuns = agentRuns.flat();
    const lastRunIds = lastRuns.map((run) => run.id);

    // What those runs saved in Reports (the Activity log's lines), and their chats.
    const [madeRead, chatsRead] = lastRunIds.length
      ? await Promise.all([
          supabase
            .from('chat_activity_log')
            .select('agent_run_id, target_id')
            .in('agent_run_id', lastRunIds)
            .eq('target_type', 'report')
            .eq('kind', 'change')
            .eq('status', 'done')
            .order('created_at', { ascending: false }),
          supabase
            .from('chat_conversations')
            .select('id, agent_run_id, user_id, shared_at')
            .in('agent_run_id', lastRunIds)
            .is('deleted_at', null),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
        ];
    if (madeRead.error) throw new Error(`chat_activity_log: ${madeRead.error.message}`);
    if (chatsRead.error) throw new Error(`chat_conversations: ${chatsRead.error.message}`);
    const lines: { agent_run_id: string | null; target_id: string | null }[] = madeRead.data ?? [];
    const made = lines.flatMap(({ agent_run_id: run, target_id: report }) =>
      run && report && UUID.safeParse(report).success ? [{ run, report }] : [],
    );
    // Only a report still there, of this brand, that the person reads.
    const reportsRead = made.length
      ? await supabase
          .from('reports')
          .select('id')
          .eq('brand_id', brandId)
          .in('id', [...new Set(made.map((line) => line.report))])
      : { data: [], error: null };
    if (reportsRead.error) throw new Error(`reports: ${reportsRead.error.message}`);
    const present = new Set((reportsRead.data ?? []).map((report) => report.id));
    const runReports = new Map<string, string>();
    for (const { run, report } of made) {
      if (present.has(report) && !runReports.has(run)) runReports.set(run, report);
    }

    return {
      ok: true,
      rows: scheduledReportsOf({
        brandId,
        userId: user.id,
        now: new Date(),
        agents: reportAgents,
        triggers: triggersRead.data ?? [],
        agentRuns: lastRuns,
        runReports,
        runChats: chatsRead.data ?? [],
        jobs,
        jobRuns: jobRuns.flat(),
      }),
    };
  } catch (err) {
    console.error('[reports] could not read the scheduled reports:', err);
    return { ok: false };
  }
}
