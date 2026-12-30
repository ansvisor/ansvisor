// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTRACT_PLAN_IDS, contractPlanOverrides } from '@/lib/agency-plans';
import { ACTIVITY_AREAS, USAGE_AREAS } from './actions';

/**
 * Agent runs and skills used, in the activity log (#3891): names and
 * titles alone, on the plans with the log, and never in the SIEM stream
 * until it has an option for them (00747).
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

const {
  logAgentRun,
  logContentWritten,
  logExport,
  logImport,
  logMcpAudit,
  logSkillUsed,
  logSuggestions,
  opportunityDecision,
} = await import('./usage');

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

describe('logExport, logImport and logMcpAudit', () => {
  const who = { organizationId: ORG, brandId: BRAND, userId: USER };

  it('write the kind, the format and the rows, nothing more', async () => {
    await logExport({ ...who, kind: 'prompts', format: 'csv', rows: 120 });
    await logExport({ ...who, brandId: null, kind: 'chat', format: 'pdf' });
    await logImport({ ...who, kind: 'competitors', rows: 0 });
    await logMcpAudit({ ...who, auditId: AGENT });
    const row = { organization_id: ORG, brand_id: BRAND, actor_id: USER };
    const none = { target_type: null, target_id: null };
    expect(inserted).toEqual([
      {
        ...row,
        ...none,
        action: 'export.downloaded',
        details: { kind: 'prompts', format: 'csv', rows: 120 },
      },
      {
        ...row,
        ...none,
        brand_id: null,
        action: 'export.downloaded',
        details: { kind: 'chat', format: 'pdf' },
      },
      { ...row, ...none, action: 'import.added', details: { kind: 'competitors', rows: 0 } },
      {
        ...row,
        action: 'site_audit.started',
        target_type: 'site_audit',
        target_id: AGENT,
        details: { count: 1, via: 'mcp' },
      },
    ]);
  });

  it('write nothing on a plan without the log', async () => {
    features = [];
    await logExport({ ...who, kind: 'prompts', format: 'csv', rows: 1 });
    await logImport({ ...who, kind: 'competitors', rows: 1 });
    await logMcpAudit({ ...who, auditId: AGENT });
    expect(inserted).toEqual([]);
  });
});

describe('logContentWritten and logSuggestions', () => {
  const who = { organizationId: ORG, brandId: BRAND, userId: USER };

  it('write the kind, how many and through what, nothing more', async () => {
    await logContentWritten({ ...who, kind: 'page', draftId: AGENT, via: 'mcp' });
    await logSuggestions({ ...who, kind: 'prompt', decision: 'accepted', count: 40 });
    await logSuggestions({ ...who, kind: 'topic', decision: 'dismissed', count: 1, via: 'chat' });
    await logSuggestions({ ...who, kind: 'topic', decision: 'dismissed', count: 0 });
    const row = { organization_id: ORG, brand_id: BRAND, actor_id: USER };
    const none = { target_type: null, target_id: null };
    expect(inserted).toEqual([
      {
        ...row,
        action: 'content.written',
        target_type: 'draft',
        target_id: AGENT,
        details: { kind: 'page', count: 1, via: 'mcp' },
      },
      { ...row, ...none, action: 'suggestion.accepted', details: { kind: 'prompt', count: 40 } },
      {
        ...row,
        ...none,
        action: 'suggestion.dismissed',
        details: { kind: 'topic', count: 1, via: 'chat' },
      },
    ]);
  });

  it('write nothing on a plan without the log', async () => {
    features = [];
    await logContentWritten({ ...who, kind: 'page' });
    await logSuggestions({ ...who, kind: 'prompt', decision: 'accepted', count: 1 });
    expect(inserted).toEqual([]);
  });

  it('take up or dismiss an opportunity once', () => {
    expect(opportunityDecision('new', 'dismissed')).toBe('dismissed');
    expect(opportunityDecision('dismissed', 'dismissed')).toBeNull();
    expect(opportunityDecision('reviewed', 'in_progress')).toBe('accepted');
    expect(opportunityDecision('in_progress', 'done')).toBeNull();
    expect(opportunityDecision('new', 'reviewed')).toBeNull();
  });
});

describe('both', () => {
  it('write nothing on a plan without the log', async () => {
    features = [];
    await logAgentRun(run, { status: 'done' });
    await logSkillUsed(use);
    expect(inserted).toEqual([]);
  });

  it.each(CONTRACT_PLAN_IDS)('write their rows on %s', async (id) => {
    features = [...contractPlanOverrides(id).features];
    await logAgentRun(run, { status: 'done' });
    await logSkillUsed(use);
    expect(inserted.map((row) => row.action)).toEqual(['agent.run_ended', 'agent.skill_used']);
  });

  it('never throw', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    agent = new Error('down');
    await expect(logAgentRun(run, { status: 'done' })).resolves.toBeUndefined();
    expect(inserted).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('stay out of the SIEM stream: both of its functions leave every usage area out', () => {
    const sql = readFileSync(
      join(__dirname, '../../../../supabase/migrations/00747_log_stream_without_transfers.sql'),
      'utf8',
    );
    const left = [...sql.matchAll(/split_part\((?:a\.)?action, '\.', 1\) not in \(([^)]*)\)/g)];
    expect(left).toHaveLength(2);
    for (const [, list] of left) {
      const areas = list.replace(/'/g, '').split(/,\s*/);
      expect(areas).toEqual(expect.arrayContaining([...USAGE_AREAS]));
      // Any more are held for a usage area to come: never one of today's changes.
      const more = areas.filter((area) => !(USAGE_AREAS as readonly string[]).includes(area));
      expect(more.filter((area) => Object.hasOwn(ACTIVITY_AREAS, area))).toEqual([]);
    }
  });
});
