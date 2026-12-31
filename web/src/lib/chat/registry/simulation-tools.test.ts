// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Chat's rows of the customer simulation: a start always asks, with what it uses. */

const [setup, start] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/actions/simulation', () => ({
  getSimulationSetup: setup,
  startQuickSimulation: start,
}));
vi.mock('./targets', async (original) => ({
  ...(await original<typeof import('./targets')>()),
  promptTexts: async () => ['Best shoes?'],
}));
const { SIMULATION_READS, SIMULATION_WRITES } = await import('./simulation-tools');
const [run] = SIMULATION_WRITES;
const { brand_id, prompt_ids } = run.fixture.input as { brand_id: string; prompt_ids: string[] };
const input = { brand_id, prompt_ids };
const read = (left: number | null, countries = ['TR']) => ({
  ok: true,
  setup: {
    limit: 50,
    platforms: ['chatgpt-web'],
    prompts: countries.map((region, i) => ({
      id: `${prompt_ids[0]}@${region}`,
      promptId: prompt_ids[0],
      region,
      main: i === 0,
      text: 'Best shoes?',
      standing: {},
    })),
    chosen: null,
    personas: [],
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

it('are offered only while the simulation is on, and a start always asks', async () => {
  for (const tool of [...SIMULATION_READS, ...SIMULATION_WRITES]) {
    vi.stubEnv('SIMULATION_ENABLED', '');
    expect(await tool.offerIn!({ agentRunId: null }), tool.name).toBe(false);
    vi.stubEnv('SIMULATION_ENABLED', 'true');
    expect(await tool.offerIn!({ agentRunId: null }), tool.name).toBe(true);
  }
  expect(run).toMatchObject({ maxPolicy: 'ask', minRole: 'manager', flags: { costCard: true } });
});

it('says on the card what it uses and what is left', async () => {
  expect(await card()).toBe('“Best shoes?” · Uses 1 prompt of 5 left');
  setup.mockResolvedValue(read(0));
  expect(await card()).toContain("0 left: it won't start");
  setup.mockResolvedValue(read(null));
  expect(await card()).toBe('“Best shoes?”');
  setup.mockRejectedValue(new Error('down'));
  expect(await card()).toContain('Uses 1 of your prompts to simulate');
});

it('starts exactly what the card named, or nothing', async () => {
  start.mockResolvedValue({ ok: true, runId: 'r1' });
  expect(await run.run({} as never, input as never)).toEqual({ ok: true, runId: 'r1' });
  expect(start).toHaveBeenCalledWith(brand_id, {
    prompts: prompt_ids.map((id) => `${id}@TR`),
    platforms: ['chatgpt-web'],
    customers: 100,
    personasOff: [],
  });
  start.mockClear();
  const more = { brand_id, prompt_ids: [...prompt_ids, 'other'] };
  expect(await run.run({} as never, more as never)).toEqual({
    ok: false,
    failure: 'invalid',
    notTracked: ['other'],
  });
  expect(start).not.toHaveBeenCalled();
});

it('names the countries on the card, counts each, and starts those alone', async () => {
  setup.mockResolvedValue(read(5, ['TR', 'DE']));
  start.mockResolvedValue({ ok: true, runId: 'r1' });
  expect(await card()).toBe('“Best shoes?” · Türkiye · Uses 1 prompt of 5 left');
  expect(await card({ countries: ['TR', 'DE'] })).toBe(
    '“Best shoes?” · Germany, Türkiye · Uses 2 prompts of 5 left',
  );
  await run.run({} as never, { ...input, countries: ['DE'] } as never);
  expect(start.mock.lastCall![1].prompts).toEqual([`${prompt_ids[0]}@DE`]);
  expect(await run.run({} as never, { ...input, countries: ['FR'] } as never)).toMatchObject({
    ok: false,
    notTracked: [prompt_ids[0], 'FR'],
  });
});

it('says the simulation is not open on this account, and starts nothing', async () => {
  setup.mockResolvedValue({ ok: false, failure: 'not_open' });
  expect(await card()).toContain("isn't open on this account: it won't start");
  expect(await run.run({} as never, input as never)).toEqual({
    ok: false,
    failure: 'not_open',
    message: "Customer Simulation isn't open on this account. Write to us to use it.",
  });
  setup.mockResolvedValue({ ok: false, failure: 'free_ended' });
  expect(await card()).toContain("free days have ended: it won't start");
  expect(await run.run({} as never, input as never)).toMatchObject({
    failure: 'free_ended',
    message: expect.stringContaining('results are kept'),
  });
  expect(start).not.toHaveBeenCalled();
});

it('says that the prompts to try it are used, and starts nothing', async () => {
  const used = read(0);
  Object.assign(used.setup.allowance!, { resetsAt: null, once: true, trying: true });
  setup.mockResolvedValue(used);
  expect(await card()).toContain("It takes a paid plan to go on: it won't start");
  expect(await run.run({} as never, input as never)).toMatchObject({
    ok: false,
    failure: 'used_up',
    message: expect.stringContaining('move to a paid plan'),
  });
  expect(start).not.toHaveBeenCalled();
});
