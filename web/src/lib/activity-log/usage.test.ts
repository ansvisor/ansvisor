// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { USAGE_AREAS } from './actions';

/**
 * Agent runs and skills used, in the activity log (#3891): names and
 * titles alone, on the plans with the log, and never in the SIEM stream
 * until it has an option for them (00715).
 */

const inserted: Record<string, unknown>[] = [];
let agent: { name: string } | null | Error;
let skills: { name: string; title: string }[];
let features: string[];
const reads: [string, string, unknown][] = [];
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => (reads.push([table, column, value]), query),
        in: async (_: string, names: string[]) => ({
          data: skills.filter((s) => names.includes(s.name)),
          error: null,
        }),
        maybeSingle: async () => {
          if (agent instanceof Error) throw agent;
          return { data: agent, error: null };
        },
        insert: async (row: Record<string, unknown>) => (inserted.push(row), { error: null }),
      };
      return query;
    },
  },
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ limits: { features } }),
}));

const { logAgentRun, logSkillUsed } = await import('./usage');

const ORG = '11111111-1111-4111-8111-111111111111';
const BRAND = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const AGENT = '44444444-4444-4444-8444-444444444444';
const run = {
  organization_id: ORG,
  brand_id: BRAND,
  agent_id: AGENT as string | null,
  acting_user_id: USER,
  trigger_kind: 'schedule',
};
const use = {
  organizationId: ORG,
  brandId: BRAND,
  userId: USER,
  skillId: null,
  title: 'FAQ from fan-outs',
  pickedByChat: false,
  scheduled: false,
};

beforeEach(() => {
  inserted.length = 0;
  reads.length = 0;
  agent = { name: 'Weekly refresh' };
  skills = [{ name: 'team-brief', title: 'Team brief' }];
  features = ['audit_log'];
});

describe('logAgentRun', () => {
  it('writes the agent, what started it, how it ended and its skills by title', async () => {
    await logAgentRun(run, { status: 'done', skills: ['faq', 'team-brief', 'gone'] });
    expect(inserted).toEqual([
      {
        organization_id: ORG,
        brand_id: BRAND,
        actor_id: USER,
        action: 'agent.run_ended',
        target_type: 'agent',
        target_id: AGENT,
        details: {
          name: 'Weekly refresh',
          trigger: 'schedule',
          status: 'done',
          skills: ['FAQ from fan-outs', 'Team brief', 'gone'],
        },
      },
    ]);
    // The agent and the skills are read in the run's own workspace.
    for (const table of ['chat_agents', 'chat_skills']) {
      expect(reads).toContainEqual([table, 'organization_id', ORG]);
    }
  });

  it('keeps why a run stopped, and a run whose agent is gone', async () => {
    await logAgentRun({ ...run, agent_id: null }, { status: 'stopped', reason: 'run_cap' });
    expect(inserted[0]).toMatchObject({
      target_id: null,
      details: { trigger: 'schedule', status: 'stopped', reason: 'run_cap' },
    });
  });
});

describe('logSkillUsed', () => {
  it('writes the skill, and that Chat picked it or a schedule sent it', async () => {
    await logSkillUsed(use);
    await logSkillUsed({ ...use, skillId: AGENT, pickedByChat: true, scheduled: true });
    expect(inserted).toEqual([
      expect.objectContaining({
        actor_id: USER,
        action: 'agent.skill_used',
        target_type: 'skill',
        target_id: null,
        details: { name: 'FAQ from fan-outs' },
      }),
      expect.objectContaining({
        target_id: AGENT,
        details: { name: 'FAQ from fan-outs', pickedByChat: true, scheduled: true },
      }),
    ]);
  });
});

describe('both', () => {
  it('write nothing on a plan without the log', async () => {
    features = [];
    await logAgentRun(run, { status: 'done' });
    await logSkillUsed(use);
    expect(inserted).toEqual([]);
  });

  it('never throw', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    agent = new Error('down');
    await expect(logAgentRun(run, { status: 'done' })).resolves.toBeUndefined();
    expect(inserted).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('stay out of the SIEM stream: both of its functions leave the usage areas out', () => {
    const sql = readFileSync(
      join(__dirname, '../../../../supabase/migrations/00715_log_stream_without_usage.sql'),
      'utf8',
    );
    const left = [...sql.matchAll(/split_part\((?:a\.)?action, '\.', 1\) not in \(([^)]*)\)/g)];
    expect(left.map((m) => m[1].replace(/'/g, '').split(/,\s*/))).toEqual([
      [...USAGE_AREAS],
      [...USAGE_AREAS],
    ]);
  });
});
