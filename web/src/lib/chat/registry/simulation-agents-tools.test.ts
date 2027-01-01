// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Chat's rows of the AI agents: a start always asks, with its tasks and what they use. */

const [setup, start] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/actions/simulation-agents', () => ({ getAgentSetup: setup, startAgents: start }));
const { SIMULATION_AGENT_READS, SIMULATION_AGENT_WRITES } =
  await import('./simulation-agents-tools');
const [run] = SIMULATION_AGENT_WRITES;
const input = run.fixture.input as {
  brand_id: string;
  tasks: { prompt_id: string; kind: 'choose'; text: string }[];
};
const read = (left: number | null) => ({
  ok: true,
  setup: {
    limit: 20,
    countries: [{ code: 'TR', currency: 'TRY' }],
    prompts: [{ id: input.tasks[0].prompt_id }],
    behaviours: { choose: ['cheapest'], inform: ['short'], own: [], most: 10 },
    run: null,
    allowance: left === null ? null : { limit: 20, used: 20 - left, left, resetsAt: '' },
  },
});
const card = (over = {}) =>
  run.target!({ ...input, ...over } as never, { organizationId: 'o1', locale: 'en' } as never);

beforeEach(() => {
  vi.resetAllMocks();
  setup.mockResolvedValue(read(5));
});
afterEach(() => vi.unstubAllEnvs());

it('are offered only with both switches on, and a start always asks', async () => {
  for (const tool of [...SIMULATION_AGENT_READS, ...SIMULATION_AGENT_WRITES]) {
    vi.stubEnv('SIMULATION_ENABLED', 'true');
    vi.stubEnv('SIMULATION_AGENTS_ENABLED', '');
    expect(await tool.offerIn!({ agentRunId: null }), tool.name).toBe(false);
    vi.stubEnv('SIMULATION_AGENTS_ENABLED', 'true');
    expect(await tool.offerIn!({ agentRunId: null }), tool.name).toBe(true);
  }
  expect(run).toMatchObject({ maxPolicy: 'ask', minRole: 'manager', flags: { costCard: true } });
});

it('names the tasks, their countries and what they use on the card', async () => {
  expect(await card()).toBe('Uses 1 prompt of 5 left · “Find winter boots.”');
  expect(await card({ tasks: [{ ...input.tasks[0], country: 'TR' }] })).toBe(
    'Uses 1 prompt of 5 left · “Find winter boots.” · Türkiye',
  );
  // The conditions are the fields' own, whatever the text says.
  const strict = { ...input.tasks[0], goal: 'buy', budget: 3000, days: 6, place: 'Ankara' };
  expect(await card({ tasks: [strict] })).toBe(
    'Uses 1 prompt of 5 left · “Find winter boots.” (Choose where to buy · At most 3,000 TRY · Within 6 days · Ankara)',
  );
  expect(await card({ tasks: Array(7).fill(strict) })).toContain('Ankara) +2');
  setup.mockResolvedValue(read(0));
  expect(await card()).toContain("0 left: it won't start");
  setup.mockRejectedValue(new Error('down'));
  expect(await card()).toContain('Uses 1 of your prompts to simulate');
});

it('starts exactly the card’s tasks with the agents that are on, or says why not', async () => {
  start.mockResolvedValue({ ok: true, runId: 'r1' });
  expect(await run.run({} as never, input as never)).toEqual({ ok: true, runId: 'r1' });
  expect(start).toHaveBeenCalledWith(input.brand_id, { choose: ['cheapest'], inform: ['short'] }, [
    { promptId: input.tasks[0].prompt_id, kind: 'choose', text: 'Find winter boots.' },
  ]);
  start.mockResolvedValue({ ok: false, failure: 'daily_limit' });
  expect(await run.run({} as never, input as never)).toMatchObject({
    ok: false,
    message: expect.stringContaining('tomorrow'),
  });
  start.mockClear();
  const abroad = { ...input, tasks: [{ ...input.tasks[0], country: 'FR' }] };
  expect(await run.run({} as never, abroad as never)).toMatchObject({ failure: 'invalid' });
  setup.mockResolvedValue({ ok: false, failure: 'not_open' });
  expect(await run.run({} as never, input as never)).toMatchObject({ failure: 'not_open' });
  expect(start).not.toHaveBeenCalled();
});
