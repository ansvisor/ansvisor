import { beforeEach, expect, it, vi } from 'vitest';

const cloud = vi.hoisted(() => ({ on: true }));
vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../../config/plans.js', () => ({ isCloud: () => cloud.on }));
vi.mock('../plan-guard.js', () => ({
  quotaPeriodStart: async () => new Date('2026-12-12T00:00:00Z'),
}));
// As the plans will have it; early access is a test of its own.
const early = vi.hoisted(() => ({ on: false }));
vi.mock('../../config/simulation-access.js', async (original) => {
  const rule = await original();
  return {
    ...rule,
    simulationAccess: (org, own, now = Date.now()) =>
      rule.simulationAccess(org, own, now, early.on),
  };
});
const { memoryDb } = await import('./memory-db.test-util.js');
const { assertNotUsedUp, holdPrompts, readAllowance, settlePrompts } =
  await import('./allowance.js');
const { FREE_DAYS, planPrompts, simulationAccess } =
  await import('../../config/simulation-access.js');
const { assertOpen } = await import('./access.js');

let db;
/** What the count or the hold was last asked with; packs are read beside it. */
const lastCounted = () =>
  db.rpc.mock.calls.filter(([name]) => name !== 'simulation_packs_left').at(-1)[1];
beforeEach(() => {
  cloud.on = true;
  early.on = false;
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

it('adds what bought packs hold, and says when the first of them ends', async () => {
  const packs = [
    { pack_id: 'p0', prompts_left: 0, expires_at: '2027-01-20T00:00:00+00:00' },
    { pack_id: 'p1', prompts_left: 12, expires_at: '2027-02-01T00:00:00+00:00' },
    { pack_id: 'p2', prompts_left: 250, expires_at: '2027-09-01T00:00:00+00:00' },
  ];
  db.rpc.mockImplementation(async (name) => ({
    data: name === 'simulation_packs_left' ? packs : [{ prompts: '250' }],
    error: null,
  }));
  expect(await readAllowance('o1', { db })).toMatchObject({
    limit: 250,
    used: 250,
    left: 262,
    packs: { left: 262, until: '2027-02-01T00:00:00+00:00' },
  });
  expect(db.rpc).toHaveBeenCalledWith('simulation_packs_left', { p_organization_id: 'o1' });
  // A read that failed never counts as no packs.
  db.rpc.mockImplementation(async (name) =>
    name === 'simulation_packs_left'
      ? { data: null, error: { message: 'down' } }
      : { data: [{ prompts: '250' }], error: null },
  );
  await expect(readAllowance('o1', { db })).rejects.toThrow('down');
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

it('keeps how many of an AI agent run’s tasks gave no result', async () => {
  await settlePrompts({ runId: 'r1', prompts: 2, withoutResult: 1 }, { db });
  expect(db.tables.simulation_usage[0]).toMatchObject({ prompts: 2, without_result: 1 });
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

it('gives an Enterprise account made by hand 5 prompts to try it until staff say what it is', () => {
  expect(simulationAccess(byHand, null)).toEqual({
    kind: 'try',
    open: true,
    limit: 5,
    since: '1970-01-01T00:00:00.000Z',
    endsAt: null,
  });
  // Closed is staff's own choice: 0.
  expect(simulationAccess(byHand, { monthly_prompts: 0, free_from: null })).toMatchObject({
    kind: 'closed',
    open: false,
  });
  expect(simulationAccess(byHand, { monthly_prompts: 300, free_from: null })).toEqual({
    kind: 'plan',
    open: true,
    limit: 300,
    since: null,
    endsAt: null,
  });
});

it("gives a paid deal's number a month, until staff set theirs or the deal ends", () => {
  const paid = (simulatedPrompts) => ({ ...byHand, plan_overrides: { simulatedPrompts } });
  const monthly = { kind: 'plan', open: true, since: null, endsAt: null };
  expect(simulationAccess(paid(200), null)).toEqual({ ...monthly, limit: 200 });
  expect(simulationAccess(paid(0), null)).toMatchObject({ kind: 'closed', open: false });
  // Bought before deals had a number, or not one.
  for (const none of [undefined, null, '200', -1, 1.5])
    expect(simulationAccess(paid(none), null)).toMatchObject({ kind: 'try', limit: 5 });
  // Staff's number wins, whichever it is.
  for (const number of [0, 300])
    expect(simulationAccess(paid(200), { monthly_prompts: number, free_from: null }).limit).toBe(
      number,
    );
  expect(simulationAccess(paid(200), free, FROM).kind).toBe('free');
  // Cancelled: Starter's number, and an agency contract has its own.
  const ended = { ...paid(200), plan: 'starter', subscription_status: 'canceled' };
  expect(simulationAccess(ended, null)).toEqual(
    simulationAccess({ ...ended, plan_overrides: null }, null),
  );
  expect(simulationAccess({ ...paid(200), contract_plan: 'agency_10' }, null).limit).toBe(250);
});

it('gives the trial rights staff set 20, once, from when the trial started', () => {
  const since = '2027-01-05T09:00:00.000Z';
  const on = (trial, over = {}) => ({ ...byHand, plan_overrides: { trial, ...over } });
  const once = { kind: 'try', open: true, since, endsAt: null };
  // One from before this right existed has no number.
  expect(simulationAccess(on({ since }), null)).toEqual({ ...once, limit: 20 });
  expect(simulationAccess(on({ since, simulatedPrompts: 35 }), null)).toEqual({
    ...once,
    limit: 35,
  });
  expect(simulationAccess(on({ since, simulatedPrompts: 0 }), null)).toMatchObject({
    kind: 'closed',
    open: false,
  });
  // Staff's own number first, then a paid deal's.
  const staffs = { monthly_prompts: 300, free_from: null };
  expect(simulationAccess(on({ since }, { simulatedPrompts: 200 }), staffs).limit).toBe(300);
  expect(simulationAccess(on({ since }, { simulatedPrompts: 200 }), null)).toMatchObject({
    kind: 'plan',
    limit: 200,
  });
  // No trial rights: the 5, and a plan or an agency contract has its own.
  expect(simulationAccess(on(null), null).limit).toBe(5);
  expect(simulationAccess({ ...on({ since }), contract_plan: 'agency_10' }, null).limit).toBe(250);
});

it('counts what it used this month before it paid for the deal', async () => {
  db.tables.organizations = [{ id: 'o1', ...byHand, plan_overrides: { simulatedPrompts: 20 } }];
  db.tables.simulation_allowances = [];
  db.rpc.mockResolvedValue({ data: [{ prompts: '5' }], error: null });
  expect(await readAllowance('o1', { db })).toMatchObject({ limit: 20, used: 5, left: 15 });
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
  expect(lastCounted().p_since).toBe(from);
  db.rpc.mockResolvedValue({ data: true, error: null });
  await holdPrompts({ orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 1 }, { db });
  expect(lastCounted()).toMatchObject({ p_since: from, p_limit: 10 });
});

it('gives the 5 once: used, they stop what starts or is saved, in any month', async () => {
  db.tables.organizations = [{ id: 'o1', ...byHand }];
  const used = (prompts) => db.rpc.mockResolvedValue({ data: [{ prompts }], error: null });
  used('4');
  expect(await readAllowance('o1', { db })).toEqual({
    limit: 5,
    used: 4,
    left: 1,
    resetsAt: null,
    once: true,
    endsAt: null,
    trying: true,
  });
  await expect(assertNotUsedUp('o1', { db })).resolves.toBeUndefined();
  used('5');
  await expect(assertNotUsedUp('o1', { db })).rejects.toMatchObject({
    code: 'used_up',
    status: 403,
    message: expect.stringContaining('paid plan'),
  });
  // All it ever simulated counts, not this month's.
  expect(lastCounted().p_since).toMatch(/^1970/);
  // Its results stay open, and a start can hold no more.
  await expect(assertOpen('o1', { db })).resolves.toBeUndefined();
  db.rpc.mockResolvedValue({ data: false, error: null });
  const run = { orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 1 };
  expect(await holdPrompts(run, { db })).toBe(false);
  expect(lastCounted()).toMatchObject({ p_limit: 5 });
  expect(lastCounted().p_since).toMatch(/^1970/);

  // What staff say comes before the 5.
  used('5');
  for (const row of [
    { monthly_prompts: 30, free_from: null },
    { monthly_prompts: 10, free_from: new Date().toISOString() },
  ]) {
    db.tables.simulation_allowances = [{ organization_id: 'o1', ...row }];
    await expect(assertNotUsedUp('o1', { db })).resolves.toBeUndefined();
    expect(await readAllowance('o1', { db })).toMatchObject({ limit: row.monthly_prompts });
  }
  // A plan's month that is used keeps back a start alone.
  db.tables.organizations = [{ id: 'o1', plan: 'starter', contract_plan: null }];
  db.tables.simulation_allowances = [];
  used('10');
  await expect(assertNotUsedUp('o1', { db })).resolves.toBeUndefined();
  cloud.on = false;
  await expect(assertNotUsedUp('o1', { db })).resolves.toBeUndefined();
});

it('in early access opens only for a workspace staff gave prompts to', async () => {
  early.on = true;
  const of = (org, own = null) => simulationAccess({ contract_plan: null, ...org }, own);
  const given = { monthly_prompts: 10, free_from: null };
  const shut = { kind: 'early', open: false, limit: 0, since: null, endsAt: null };
  const active = { subscription_status: 'active' };
  for (const plan of ['starter', 'growth', 'enterprise']) {
    expect(of({ plan, ...active })).toEqual(shut);
    expect(of({ plan, ...active }, { ...given, monthly_prompts: 0 })).toEqual(shut);
    expect(of({ plan, ...active }, given)).toMatchObject({ open: true, limit: 10 });
  }
  expect(of({ plan: 'enterprise', contract_plan: 'agency_10', ...active })).toEqual(shut);
  expect(of({ plan: 'growth', subscription_status: 'trialing' })).toEqual(shut);
  // A deal's number and the trial rights staff set are theirs too.
  expect(of({ ...byHand, plan_overrides: { simulatedPrompts: 200 } }).limit).toBe(200);
  const trial = { since: '2027-01-05T09:00:00.000Z' };
  expect(of({ ...byHand, plan_overrides: { trial } })).toMatchObject({ open: true, limit: 20 });
  // Free days that ended say so: it was open.
  const past = new Date(Date.now() - (FREE_DAYS + 1) * DAY).toISOString();
  expect(of(byHand, { monthly_prompts: 10, free_from: past })).toMatchObject({
    kind: 'free',
    open: false,
  });

  db.tables.organizations = [{ id: 'o1', plan: 'growth', contract_plan: null, ...active }];
  db.tables.simulation_allowances = [];
  await expect(assertOpen('o1', { db })).rejects.toMatchObject({ code: 'not_open', status: 403 });
  const run = { orgId: 'o1', brandId: 'b1', runId: 'r3', prompts: 1 };
  expect(await holdPrompts(run, { db })).toBe(false);
  expect(db.rpc).not.toHaveBeenCalled();
  cloud.on = false;
  await expect(assertOpen('o1', { db })).resolves.toBeUndefined();
});

it('refuses a closed account, and holds nothing for it', async () => {
  db.tables.organizations = [{ id: 'o1', ...byHand }];
  db.tables.simulation_allowances = [
    { organization_id: 'o1', monthly_prompts: 0, free_from: null },
  ];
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
