import { beforeEach, expect, it, vi } from 'vitest';

const cloud = vi.hoisted(() => ({ on: true }));
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../config/plans.js', () => ({ isCloud: () => cloud.on }));
vi.mock('../plan-guard.js', () => ({
  quotaPeriodStart: async () => new Date('2026-12-12T00:00:00Z'),
}));
const { memoryDb } = await import('./memory-db.test-util.js');
const { holdPrompts, readAllowance, settlePrompts } = await import('./allowance.js');
const { FREE_DAYS, planPrompts, simulationAccess } =
  await import('../../config/simulation-access.js');
const { assertOpen } = await import('./access.js');

let db;
beforeEach(() => {
  cloud.on = true;
  db = memoryDb({
    organizations: [{ id: 'o1', plan: 'enterprise', contract_plan: 'agency_10' }],
    simulation_usage: [
      { run_id: 'r1', prompts: 9 },
      { run_id: 'r2', prompts: 9 },
    ],
  });
  db.rpc = vi.fn(async () => ({ data: [{ prompts: '240', cost_usd: '1' }], error: null }));
});

it('gives each plan its number, an agency contract its own, and Enterprise none until it is set', () => {
  const of = (plan, contract_plan = null) => planPrompts({ plan, contract_plan });
  expect(of('enterprise', 'agency_10')).toBe(250);
  expect(of('enterprise', 'agency_25')).toBe(500);
  expect(of('enterprise')).toBe(0);
  // A contract that ended leaves its name on the row.
  expect(of('starter', 'agency_25')).toBe(of('starter'));
  expect(of(null)).toBe(of('starter'));
  expect(of('growth')).toBeGreaterThan(of('starter'));
});

it("counts the month against the plan's number, or staff's own, more or less", async () => {
  expect(await readAllowance('o1', { db })).toEqual({
    limit: 250,
    used: 240,
    left: 10,
    resetsAt: '2027-01-12T00:00:00.000Z',
  });
  db.tables.simulation_allowances = [{ organization_id: 'o1', monthly_prompts: 100 }];
  expect(await readAllowance('o1', { db })).toMatchObject({ limit: 100, left: 0 });
});

it('holds a run’s prompts against that number', async () => {
  db.rpc.mockResolvedValue({ data: false, error: null });
  const run = { orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 11 };
  expect(await holdPrompts(run, { db })).toBe(false);
  expect(db.rpc).toHaveBeenCalledWith('hold_simulation_prompts', {
    p_organization_id: 'o1',
    p_brand_id: 'b1',
    p_run_id: 'r3',
    p_prompts: 11,
    p_limit: 250,
    p_since: '2026-12-12T00:00:00.000Z',
  });
  db.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
  await expect(holdPrompts(run, { db })).rejects.toThrow('down');
});

it('settles one run’s hold only', async () => {
  await settlePrompts({ runId: 'r1', prompts: 2, costUsd: 0.1 }, { db });
  expect(db.tables.simulation_usage).toEqual([
    { run_id: 'r1', prompts: 2, cost_usd: 0.1, settled_at: expect.any(String) },
    { run_id: 'r2', prompts: 9 },
  ]);
});

it('counts nothing on a self-hosted server', async () => {
  cloud.on = false;
  expect(await readAllowance('o1', { db })).toBeNull();
  expect(await holdPrompts({ orgId: 'o1', prompts: 1e6 }, { db })).toBe(true);
  expect(db.rpc).not.toHaveBeenCalled();
});

const DAY = 86_400_000;
const FROM = Date.parse('2027-01-10T09:30:00Z');
const byHand = { plan: 'enterprise', contract_plan: null, subscription_status: 'active' };
const free = { monthly_prompts: 10, free_from: '2027-01-10T09:30:00+00:00' };

it('keeps an Enterprise account made by hand closed until staff say what it is', () => {
  expect(simulationAccess(byHand, null)).toMatchObject({ kind: 'closed', open: false });
  expect(simulationAccess(byHand, { monthly_prompts: 300, free_from: null })).toEqual({
    kind: 'plan',
    open: true,
    limit: 300,
    since: null,
    endsAt: null,
  });
});

it('opens a free one for 14 days, to the minute', () => {
  const at = (ms) => simulationAccess(byHand, free, FROM + ms);
  expect(at(0)).toEqual({
    kind: 'free',
    open: true,
    limit: 10,
    since: '2027-01-10T09:30:00.000Z',
    endsAt: '2027-01-24T09:30:00.000Z',
  });
  expect(at(FREE_DAYS * DAY - 1).open).toBe(true);
  expect(at(FREE_DAYS * DAY).open).toBe(false);
});

it('gives a trial its number once, and leaves paying plans as they are', () => {
  const of = (org, own = null) => simulationAccess({ contract_plan: null, ...org }, own);
  const growth = { plan: 'growth', subscription_status: 'active' };
  expect(of(growth)).toMatchObject({ kind: 'plan', open: true, limit: 50, since: null });
  for (const trial of [{ subscription_status: 'trialing' }, { trial_without_card: true }])
    expect(of({ ...growth, ...trial })).toMatchObject({ kind: 'trial', limit: 10, open: true });
  expect(of({ ...growth, subscription_status: 'trialing' }).since).toMatch(/^1970/);
  // Free days it had before it bought a plan.
  expect(of(growth, free)).toMatchObject({ kind: 'plan', limit: 50, open: true });
  expect(of(growth, { monthly_prompts: 70, free_from: null }).limit).toBe(70);
  const agency = {
    plan: 'enterprise',
    contract_plan: 'agency_10',
    subscription_status: 'trialing',
  };
  expect(of(agency)).toMatchObject({ kind: 'plan', limit: 250, open: true });
});

it("doesn't start a free account's number again with the month", async () => {
  const from = new Date(Date.now() - 5 * DAY).toISOString();
  db.tables.organizations = [{ id: 'o1', ...byHand }];
  db.tables.simulation_allowances = [
    { organization_id: 'o1', monthly_prompts: 10, free_from: from },
  ];
  db.rpc.mockResolvedValue({ data: [{ prompts: '4' }], error: null });
  expect(await readAllowance('o1', { db })).toEqual({
    limit: 10,
    used: 4,
    left: 6,
    resetsAt: null,
    once: true,
    endsAt: new Date(Date.parse(from) + FREE_DAYS * DAY).toISOString(),
  });
  expect(db.rpc.mock.lastCall[1].p_since).toBe(from);
  db.rpc.mockResolvedValue({ data: true, error: null });
  await holdPrompts({ orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 1 }, { db });
  expect(db.rpc.mock.lastCall[1]).toMatchObject({ p_since: from, p_limit: 10 });
});

it('refuses a closed account, and holds nothing for it', async () => {
  db.tables.organizations = [{ id: 'o1', ...byHand }];
  await expect(assertOpen('o1', { db })).rejects.toMatchObject({ code: 'not_open', status: 403 });
  const run = { orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 1 };
  expect(await holdPrompts(run, { db })).toBe(false);
  expect(db.rpc).not.toHaveBeenCalled();
  const from = new Date(Date.now() - FREE_DAYS * DAY).toISOString();
  db.tables.simulation_allowances = [
    { organization_id: 'o1', monthly_prompts: 10, free_from: from },
  ];
  await expect(assertOpen('o1', { db })).rejects.toMatchObject({
    code: 'free_ended',
    status: 403,
    message: expect.stringContaining('results are kept'),
  });
  cloud.on = false;
  await expect(assertOpen('o1', { db })).resolves.toBeUndefined();
});
