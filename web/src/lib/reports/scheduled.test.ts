import { describe, expect, it } from 'vitest';
import weeklyReport from '@/lib/chat/agents/presets/weekly-report.json';
import {
  REPORT_SKILLS,
  reportAgentsOf,
  scheduledReportsOf,
  type JobRow,
  type ScheduledReportsInput,
} from './scheduled';

const BRAND = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ME = 'u-me';
// A Monday: the Weekly Report's Friday 16:00 (Istanbul) comes on 2026-12-04.
const NOW = new Date('2026-11-30T09:00:00Z');
const FRIDAYS = {
  type: 'recurring',
  rrule: 'FREQ=WEEKLY;BYDAY=FR;BYHOUR=16;BYMINUTE=0',
  timezone: 'Europe/Istanbul',
};

const agent = (id: string, status = 'active', name = `Agent ${id}`) => ({
  id,
  name,
  status,
  version: 2,
});

const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 'j1',
  kind: 'recurring',
  title: 'Monday report',
  skill_name: 'report',
  brand_id: BRAND,
  rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0',
  timezone: 'UTC',
  due_at: null,
  next_run_at: '2026-12-07T09:00:00.000Z',
  enabled: true,
  created_by: ME,
  conversation_id: 'c-job',
  ...over,
});

const input = (over: Partial<ScheduledReportsInput> = {}): ScheduledReportsInput => ({
  brandId: BRAND,
  userId: ME,
  now: NOW,
  agents: [],
  triggers: [],
  agentRuns: [],
  runReports: new Map(),
  runChats: [],
  jobs: [],
  jobRuns: [],
  ...over,
});

describe('report skills', () => {
  it('are the Skills page’s Reports filter, the Weekly Report preset’s skill among them', () => {
    expect(REPORT_SKILLS).toContain('report');
    expect(weeklyReport.skills.every((skill) => REPORT_SKILLS.includes(skill))).toBe(true);
    expect(REPORT_SKILLS).not.toContain('winback');
  });
});

describe('the agents that make reports for the brand', () => {
  const versions = [
    { agent_id: 'a1', version: 2, skill_ids: ['report'], scope: { brand_ids: [BRAND] } },
    { agent_id: 'a2', version: 2, skill_ids: ['report', 'gaps'], scope: { all_brands: true } },
    { agent_id: 'a3', version: 2, skill_ids: ['report'], scope: { brand_ids: [OTHER] } },
    { agent_id: 'a4', version: 2, skill_ids: ['winback'], scope: { brand_ids: [BRAND] } },
    // An older version made reports; the current one doesn't.
    { agent_id: 'a5', version: 1, skill_ids: ['report'], scope: { brand_ids: [BRAND] } },
    { agent_id: 'a5', version: 2, skill_ids: ['faq'], scope: { brand_ids: [BRAND] } },
  ];

  it('are those whose current version runs a report skill on the brand, or on all brands', () => {
    const agents = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((id) => agent(id));
    expect(reportAgentsOf(agents, versions, BRAND).map((a) => a.id)).toEqual(['a1', 'a2']);
  });
});

describe('the Scheduled tab’s rows', () => {
  it('shows an active agent’s schedule, its next run on its own clock, and its saved report', () => {
    const rows = scheduledReportsOf(
      input({
        agents: [agent('a1', 'active', 'Weekly Report')],
        triggers: [{ agent_id: 'a1', config_json: FRIDAYS, enabled: true }],
        agentRuns: [
          {
            id: 'run1',
            agent_id: 'a1',
            queued_at: '2026-11-27T13:00:00Z',
            finished_at: '2026-11-27T13:04:00Z',
          },
        ],
        runReports: new Map([['run1', 'rep1']]),
        runChats: [{ id: 'chat1', agent_run_id: 'run1', user_id: ME, shared_at: null }],
      }),
    );
    expect(rows).toEqual([
      {
        key: 'agent:a1',
        source: 'agent',
        name: 'Weekly Report',
        schedules: [FRIDAYS],
        active: true,
        nextRunAt: '2026-12-04T13:00:00.000Z',
        nextRunZone: 'Europe/Istanbul',
        lastReport: { at: '2026-11-27T13:04:00Z', href: '/dashboard/reports/rep1' },
        manageHref: '/dashboard/agents/a1',
      },
    ]);
  });

  it('opens the run’s chat when no saved report is known, only one the person can open', () => {
    const run = {
      id: 'run1',
      agent_id: 'a1',
      queued_at: '2026-11-27T13:00:00Z',
      finished_at: null,
    };
    const base = {
      agents: [agent('a1')],
      triggers: [{ agent_id: 'a1', config_json: FRIDAYS, enabled: true }],
      agentRuns: [run],
    };
    const own = scheduledReportsOf(
      input({
        ...base,
        runChats: [{ id: 'chat1', agent_run_id: 'run1', user_id: ME, shared_at: null }],
      }),
    );
    expect(own[0].lastReport).toEqual({
      at: '2026-11-27T13:00:00Z',
      href: '/dashboard/chat/chat1',
    });
    const shared = scheduledReportsOf(
      input({
        ...base,
        runChats: [
          {
            id: 'chat2',
            agent_run_id: 'run1',
            user_id: 'u-else',
            shared_at: '2026-11-27T14:00:00Z',
          },
        ],
      }),
    );
    expect(shared[0].lastReport?.href).toBe('/dashboard/chat/chat2');
    const private_ = scheduledReportsOf(
      input({
        ...base,
        runChats: [{ id: 'chat3', agent_run_id: 'run1', user_id: 'u-else', shared_at: null }],
      }),
    );
    expect(private_[0].lastReport).toEqual({ at: '2026-11-27T13:00:00Z', href: null });
  });

  it('shows a paused agent, or one whose schedules are off, as paused with no next run', () => {
    const rows = scheduledReportsOf(
      input({
        agents: [agent('a1', 'paused', 'B paused'), agent('a2', 'active', 'A off')],
        triggers: [
          { agent_id: 'a1', config_json: FRIDAYS, enabled: true },
          { agent_id: 'a2', config_json: FRIDAYS, enabled: false },
        ],
      }),
    );
    expect(rows.map((r) => [r.name, r.active, r.nextRunAt, r.lastReport])).toEqual([
      ['A off', false, null, null],
      ['B paused', false, null, null],
    ]);
    expect(rows[0].schedules).toEqual([FRIDAYS]);
  });

  it('leaves out an agent with no Schedule trigger: it isn’t scheduled', () => {
    expect(scheduledReportsOf(input({ agents: [agent('a1')], triggers: [] }))).toEqual([]);
  });

  it('lists a report job on the brand, its schedule put as an agent’s, its chat only for its creator', () => {
    const [row] = scheduledReportsOf(
      input({
        jobs: [job()],
        jobRuns: [
          {
            schedule_id: 'j1',
            started_at: '2026-11-30T09:00:00Z',
            ended_at: '2026-11-30T09:02:00Z',
          },
        ],
      }),
    );
    expect(row).toEqual({
      key: 'job:j1',
      source: 'job',
      name: 'Monday report',
      schedules: [
        { type: 'recurring', rrule: 'FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0', timezone: 'UTC' },
      ],
      active: true,
      nextRunAt: '2026-12-07T09:00:00.000Z',
      nextRunZone: 'UTC',
      lastReport: { at: '2026-11-30T09:02:00Z', href: '/dashboard/chat/c-job' },
      manageHref: '/dashboard/chat/scheduled/j1',
    });
    const [admins] = scheduledReportsOf(
      input({
        jobs: [job({ created_by: 'u-else' })],
        jobRuns: [{ schedule_id: 'j1', started_at: '2026-11-30T09:00:00Z', ended_at: null }],
      }),
    );
    expect(admins.lastReport).toEqual({ at: '2026-11-30T09:00:00Z', href: null });
  });

  it('shows a job that is off as paused, and a one-off by its day', () => {
    const rows = scheduledReportsOf(
      input({
        jobs: [
          job({ id: 'j1', enabled: false }),
          job({
            id: 'j2',
            kind: 'once',
            rrule: null,
            due_at: '2026-12-10T08:00:00Z',
            next_run_at: null,
          }),
        ],
      }),
    );
    expect(rows.map((r) => [r.key, r.active, r.nextRunAt, r.schedules])).toEqual([
      ['job:j2', true, null, [{ type: 'once', at: '2026-12-10T08:00:00Z' }]],
      ['job:j1', false, null, [{ type: 'recurring', rrule: job().rrule, timezone: 'UTC' }]],
    ]);
  });

  it('leaves out jobs on another brand, without a report skill or without a schedule', () => {
    const rows = scheduledReportsOf(
      input({
        jobs: [
          job({ id: 'j1', brand_id: OTHER }),
          job({ id: 'j2', brand_id: null }),
          job({ id: 'j3', skill_name: 'winback' }),
          job({ id: 'j4', skill_name: null }),
          job({ id: 'j5', kind: 'followup_check' }),
          job({ id: 'j6', kind: 'recurring', rrule: null }),
        ],
      }),
    );
    expect(rows).toEqual([]);
  });

  it('lists what is on first, soonest first, then by name', () => {
    const rows = scheduledReportsOf(
      input({
        agents: [agent('a1', 'paused', 'Zed'), agent('a2', 'active', 'Weekly')],
        triggers: [
          { agent_id: 'a1', config_json: FRIDAYS, enabled: true },
          { agent_id: 'a2', config_json: FRIDAYS, enabled: true },
        ],
        jobs: [
          job({ next_run_at: '2026-12-01T09:00:00.000Z' }),
          job({ id: 'j2', enabled: false, title: 'Alpha' }),
        ],
      }),
    );
    expect(rows.map((r) => r.name)).toEqual(['Monday report', 'Weekly', 'Alpha', 'Zed']);
  });
});
