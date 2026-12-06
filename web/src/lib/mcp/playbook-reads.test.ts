// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPlaybook, type PlaybookFacts } from '@/lib/playbooks/state';

/**
 * get_playbook (Chat and MCP): the page's own read, run with the service
 * role only for a brand the caller may see, in the page's English words.
 */

const h = vi.hoisted(() => ({
  allowed: true,
  getPlaybook: vi.fn(),
  asService: vi.fn(<T>(read: () => Promise<T>) => read()),
}));
vi.mock('./data', () => ({ brandAllowed: async () => h.allowed }));
vi.mock('./chat-facts', () => ({ asService: h.asService }));
vi.mock('@/lib/actions/playbooks', () => ({ getPlaybook: h.getPlaybook }));

const { getPlaybookFor } = await import('./playbook-reads');

const AUTH = { userId: 'u1', organizationId: 'org-1' } as never;
const facts: PlaybookFacts = {
  catalogSynced: true,
  firstVisit: true,
  gsc: false,
  ga: false,
  hubspot: false,
  promptLocationsUsed: 142,
  promptLocationLimit: 250,
  brandPrompts: 40,
  competitors: 4,
  kpis: false,
  topics: 0,
  firstAnswerAt: '2026-12-07T12:00:00Z',
  opened: {},
  drafts: [],
  audits: 0,
  agentRuns: 0,
};
const view = (started: boolean) => ({
  ...buildPlaybook({
    type: 'ecommerce',
    record: started
      ? { option: 'shelf', startedAt: '2026-12-04T09:00:00Z', baseline: { prompts: 40 } }
      : null,
    facts,
    steps: {},
    shown: 'rival',
    now: new Date('2026-12-10T12:00:00Z'),
  }),
  recommendation: { option: 'rival', share: 0.4237 },
  results: started
    ? { promptsAtStart: 40, promptsNow: 120, pages: 2, agentRuns: 1, audits: 0 }
    : null,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.allowed = true;
});

describe('getPlaybookFor', () => {
  it('reads a started playbook: goal, day, next step and every phase, linked', async () => {
    h.getPlaybook.mockResolvedValue(view(true));
    const read = await getPlaybookFor(AUTH, { brandId: 'b1' });
    expect(h.asService).toHaveBeenCalledTimes(1);
    expect(h.getPlaybook).toHaveBeenCalledWith('b1');
    expect(read).toMatchObject({
      site_type: 'Online store',
      started: true,
      goal: { key: 'shelf', name: 'Get onto AI shopping shelves' },
      recommended: { key: 'rival', name: 'Beat your rival', search_share: 0.42 },
      day: 7,
      steps_done: 2,
      steps_total: 16,
      next_step: {
        key: 'google',
        title: 'Connect Search Console and Google Analytics',
        state: 'open',
        assigned: false,
        where: '/dashboard/action-center/playbook#playbook-step-google',
      },
      where: '/dashboard/action-center/playbook',
    });
    expect(read!.results).toEqual({
      prompts_at_start: 40,
      prompts_now: 120,
      pages_ready: 2,
      agent_runs: 1,
      audits: 0,
    });
    expect(read!.phases.map((p) => p.phase)).toEqual([
      'Setup',
      'Data comes in',
      'First wins',
      'Grow and measure',
    ]);
    expect(read!.phases[0].steps.find((s) => s.key === 'prompts')?.progress).toEqual({
      value: 142,
      target: 200,
    });
  });

  it('reads the recommended goal before one is picked, with no next step', async () => {
    h.getPlaybook.mockResolvedValue(view(false));
    const read = await getPlaybookFor(AUTH, { brandId: 'b1' });
    expect(read).toMatchObject({
      started: false,
      goal: null,
      day: null,
      next_step: null,
      results: null,
    });
    // Every goal of the site type, for set_playbook_goal: the recommended one among them.
    const goals = (read as { goals: { key: string; name: string }[] }).goals;
    expect(goals.map((goal) => goal.key)).toContain('rival');
    expect(goals.every((goal) => goal.name.length > 0)).toBe(true);
  });

  it('names a step or a goal for a card, and nothing for a key it lacks', async () => {
    const { playbookWord } = await import('./playbook-reads');
    expect(playbookWord('options', 'rival')).toEqual(expect.any(String));
    expect(playbookWord('steps', 'google')).toEqual(expect.any(String));
    expect(playbookWord('steps', 'nope')).toBeNull();
  });

  it('reads nothing for a brand the caller can’t see', async () => {
    h.allowed = false;
    expect(await getPlaybookFor(AUTH, { brandId: 'b2' })).toBeNull();
    expect(h.getPlaybook).not.toHaveBeenCalled();
    h.allowed = true;
    h.getPlaybook.mockResolvedValue(null);
    expect(await getPlaybookFor(AUTH, { brandId: 'b2' })).toBeNull();
  });
});
