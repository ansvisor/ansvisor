import { beforeEach, expect, it, vi } from 'vitest';

const cloud = vi.hoisted(() => ({ on: true }));
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../config/plans.js', () => ({ isCloud: () => cloud.on }));
vi.mock('../plan-guard.js', () => ({
  quotaPeriodStart: async () => new Date('2026-12-12T00:00:00Z'),
}));
const { memoryDb } = await import('./memory-db.test-util.js');
const { holdPrompts, planPrompts, readAllowance, settlePrompts } = await import('./allowance.js');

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
