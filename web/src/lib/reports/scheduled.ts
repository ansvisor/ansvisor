import { nextScheduleFire } from '@/lib/chat/agent-schedule';
import { SKILL_LIBRARY } from '@/lib/chat/skills/library';

/**
 * Reports › Scheduled (the owner's mockup, 2026-11-30): the reports made on
 * a schedule for a brand. Chat's agents whose skills make a report, such as
 * the ready-to-use Weekly Report, with a Schedule trigger, and Chat's
 * scheduled jobs that run a report skill. A report skill is one the Skills
 * page lists under Reports (Weekly report, Rival brief, AI traffic and
 * sign-ups, Customers and revenue from AI). Pure: the rows are read as the
 * person (lib/actions/scheduled-reports.ts, under row-level security) and
 * shaped here.
 */

/** The skills that make a report: the Skills page's Reports filter. */
export const REPORT_SKILLS: readonly string[] = SKILL_LIBRARY.filter((skill) =>
  skill.filters.includes('reports'),
).map((skill) => skill.name);

/** One scheduled report, as the Scheduled tab lists it. */
export interface ScheduledReport {
  /** `agent:{id}` or `job:{id}`. */
  key: string;
  source: 'agent' | 'job';
  name: string;
  /**
   * When it runs, as an agent's Schedule trigger keeps it: `{ type:
   * 'recurring', rrule, timezone }` or `{ type: 'once', at }`. A job's
   * schedule is put the same way, so both read in the same words.
   */
  schedules: unknown[];
  active: boolean;
  /** Its next run; null while paused, or once a one-off has run. */
  nextRunAt: string | null;
  /** The clock that run is on (the schedule's own zone); null for the viewer's. */
  nextRunZone: string | null;
  /**
   * Its newest finished run on this brand: the report it saved in Reports
   * when the person may read that, else the run's chat when they may open
   * it, else no link. Null before it has finished one.
   */
  lastReport: { at: string; href: `/dashboard/${string}` | null } | null;
  /** Where it is changed: the agent in Agent Center, or the job in Chat › Scheduled. */
  manageHref: `/dashboard/${string}`;
}

export type ScheduledReportsRead = { ok: true; rows: ScheduledReport[] } | { ok: false };

interface AgentRow {
  id: string;
  name: string;
  status: string;
  version: number;
}

interface VersionRow {
  agent_id: string;
  version: number;
  skill_ids: string[] | null;
  scope: unknown;
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** Whether an agent's scope covers the brand: all brands, or the brand among its own. */
function coversBrand(scope: unknown, brandId: string): boolean {
  const { all_brands: all, brand_ids: ids } = record(scope);
  return all === true || (Array.isArray(ids) && ids.includes(brandId));
}

const makesReports = (skills: readonly string[] | null) =>
  (skills ?? []).some((skill) => REPORT_SKILLS.includes(skill));

/**
 * The agents, of those the person sees (active or paused), whose current
 * version makes reports for the brand: the ones to read schedules and runs for.
 */
export function reportAgentsOf(
  agents: readonly AgentRow[],
  versions: readonly VersionRow[],
  brandId: string,
): AgentRow[] {
  return agents.filter((agent) => {
    const current = versions.find((v) => v.agent_id === agent.id && v.version === agent.version);
    return !!current && makesReports(current.skill_ids) && coversBrand(current.scope, brandId);
  });
}

/** A job's schedule as an agent's Schedule trigger keeps it; null for one with neither. */
function jobSchedule(job: JobRow): unknown {
  if (job.kind === 'recurring' && job.rrule) {
    return { type: 'recurring', rrule: job.rrule, timezone: job.timezone };
  }
  if (job.kind === 'once' && job.due_at) return { type: 'once', at: job.due_at };
  return null;
}

const zoneOf = (config: unknown): string | null => {
  const { type, timezone } = record(config);
  return type === 'recurring' && typeof timezone === 'string' ? timezone : null;
};

export interface JobRow {
  id: string;
  kind: string;
  title: string;
  skill_name: string | null;
  brand_id: string | null;
  rrule: string | null;
  timezone: string;
  due_at: string | null;
  next_run_at: string | null;
  enabled: boolean;
  created_by: string | null;
  conversation_id: string | null;
}

export interface ScheduledReportsInput {
  brandId: string;
  /** The person reading. */
  userId: string;
  now: Date;
  /** The report agents (reportAgentsOf). */
  agents: readonly AgentRow[];
  triggers: readonly { agent_id: string; config_json: unknown; enabled: boolean }[];
  /** Each agent's newest done run on the brand. */
  agentRuns: readonly {
    id: string;
    agent_id: string;
    queued_at: string;
    finished_at: string | null;
  }[];
  /** Reports those runs saved in Reports that the person may read: run id → report id. */
  runReports: ReadonlyMap<string, string>;
  /** Those runs' chats: their owner and whether shared. */
  runChats: readonly {
    id: string;
    agent_run_id: string | null;
    user_id: string;
    shared_at: string | null;
  }[];
  /** Chat's scheduled jobs the person sees. */
  jobs: readonly JobRow[];
  /** Each job's newest done run. */
  jobRuns: readonly { schedule_id: string; started_at: string; ended_at: string | null }[];
}

/**
 * The Scheduled tab's rows: agents with a Schedule trigger, and jobs on the
 * brand that run a report skill. On ones first, by their next run, then by
 * name.
 */
export function scheduledReportsOf(input: ScheduledReportsInput): ScheduledReport[] {
  const agents = input.agents.flatMap((agent): ScheduledReport[] => {
    const schedules = input.triggers.filter((t) => t.agent_id === agent.id);
    if (schedules.length === 0) return [];
    const on = schedules.filter((t) => t.enabled);
    const active = agent.status === 'active' && on.length > 0;
    const next = active
      ? on
          .map((t) => ({
            at: nextScheduleFire(t.config_json, input.now),
            zone: zoneOf(t.config_json),
          }))
          .filter((n): n is { at: string; zone: string | null } => n.at !== null)
          .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0]
      : undefined;
    const run = input.agentRuns.find((r) => r.agent_id === agent.id);
    const report = run ? input.runReports.get(run.id) : undefined;
    // The run's chat as Agent Center opens it: the person's own, or shared with the team.
    const chat = run
      ? input.runChats.find(
          (c) => c.agent_run_id === run.id && (c.user_id === input.userId || c.shared_at !== null),
        )
      : undefined;
    return [
      {
        key: `agent:${agent.id}`,
        source: 'agent',
        name: agent.name,
        schedules: (on.length > 0 ? on : schedules).map((t) => t.config_json),
        active,
        nextRunAt: next?.at ?? null,
        nextRunZone: next?.zone ?? null,
        lastReport: run
          ? {
              at: run.finished_at ?? run.queued_at,
              href: report
                ? `/dashboard/reports/${report}`
                : chat
                  ? `/dashboard/chat/${chat.id}`
                  : null,
            }
          : null,
        manageHref: `/dashboard/agents/${agent.id}`,
      },
    ];
  });

  const jobs = input.jobs.flatMap((job): ScheduledReport[] => {
    const schedule = jobSchedule(job);
    if (
      job.brand_id !== input.brandId ||
      !job.skill_name ||
      !REPORT_SKILLS.includes(job.skill_name) ||
      schedule === null
    ) {
      return [];
    }
    const run = input.jobRuns.find((r) => r.schedule_id === job.id);
    return [
      {
        key: `job:${job.id}`,
        source: 'job',
        name: job.title,
        schedules: [schedule],
        active: job.enabled,
        nextRunAt: job.enabled ? job.next_run_at : null,
        nextRunZone: job.enabled && job.next_run_at ? job.timezone : null,
        lastReport: run
          ? {
              at: run.ended_at ?? run.started_at,
              // Its results are in its chat, which only its creator opens (Chat › Scheduled).
              href:
                job.created_by === input.userId && job.conversation_id
                  ? `/dashboard/chat/${job.conversation_id}`
                  : null,
            }
          : null,
        manageHref: `/dashboard/chat/scheduled/${job.id}`,
      },
    ];
  });

  return [...agents, ...jobs].sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      (a.nextRunAt && b.nextRunAt
        ? Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt)
        : Number(!a.nextRunAt) - Number(!b.nextRunAt)) ||
      a.name.localeCompare(b.name),
  );
}
