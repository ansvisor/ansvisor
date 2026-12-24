import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A team's AI share (00673, #3649 part 4b): a call is held for the team of
 * the person the request is for (or `userId`), the database stops it at the
 * team's share, and the refusal says the team's share, not the workspace's
 * budget, is used up. The usage read gives each team's part and the
 * caller's team's share used.
 */

const ORG = 'org-1';
let db;
let rpcCalls;
let inserts;

function query(table) {
  const where = [];
  let kind = 'select';
  let value = null;
  const rows = () =>
    (db[table] ?? []).filter((row) => where.every(([col, val]) => row[col] === val));
  const builder = {
    select: () => builder,
    eq: (col, val) => (where.push([col, val]), builder),
    gte: () => builder,
    or: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: (v) => ((kind = 'insert'), (value = v), inserts.push({ table, value: v }), builder),
    update: (v) => ((kind = 'update'), (value = v), builder),
    delete: () => ((kind = 'delete'), builder),
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    single: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve) =>
      resolve(
        kind === 'select'
          ? table === 'organizations'
            ? { data: db.organizations[0], error: null }
            : { data: table === 'prompt_improve_usage' ? [] : rows(), error: null }
          : { data: value, error: null },
      ),
  };
  return builder;
}

let guard;
let scope;

beforeEach(async () => {
  vi.resetModules();
  process.env.IS_CLOUD = 'true';
  rpcCalls = [];
  inserts = [];
  db = {
    organizations: [
      { id: ORG, plan: 'starter', subscription_status: 'active', subscription_ends_at: null },
    ],
    team_members: [{ user_id: 'u-team', organization_id: ORG, team_id: 't1' }],
    teams: [{ id: 't1', organization_id: ORG, name: 'EMEA', ai_share_pct: '20.00' }],
    reserved: 'row-1',
    fits: true,
    teamUsage: [],
    byFeature: [],
  };
  vi.doMock('../config/supabase.js', () => ({
    default: {
      from: (t) => query(t),
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (fn === 'reserve_ai_usage') return { data: db.reserved, error: null };
        if (fn === 'team_ai_share_fits') return { data: db.fits, error: null };
        if (fn === 'team_ai_usage') return { data: db.teamUsage, error: null };
        if (fn === 'ai_usage_by_feature') return { data: db.byFeature, error: null };
        return { data: null, error: null };
      },
    },
  }));
  vi.doMock('./logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
  guard = await import('./plan-guard.js');
  scope = await import('./request-scope.js');
});

afterEach(() => {
  delete process.env.IS_CLOUD;
  vi.doUnmock('../config/supabase.js');
  vi.doUnmock('./logger.js');
});

/** Runs `fn` as a request for `userId` would, as server.js mounts it. */
const asRequestFor = (userId, fn) =>
  new Promise((resolve, reject) => {
    const req = {};
    scope.requestScope(req, new EventEmitter(), () => {
      // The token is read after the store opens: the person comes later.
      req.user = { id: userId };
      fn().then(resolve, reject);
    });
  });

const reserveCall = () => rpcCalls.find((c) => c.fn === 'reserve_ai_usage');
const call = { feature: 'improve', modelId: 'claude-haiku-4-5', holdUsd: 0.01 };

describe('reserveAiBudget with a team (00673)', () => {
  it('holds for the request’s person’s team, and their rows keep it', async () => {
    const budget = await asRequestFor('u-team', () => guard.reserveAiBudget(ORG, call));
    expect(reserveCall().args.p_team_id).toBe('t1');
    // A second charge writes its own row, with the team.
    await budget.charge({ inputTokens: 10, outputTokens: 10 });
    await budget.charge({ inputTokens: 10, outputTokens: 10 });
    expect(inserts.find((i) => i.table === 'prompt_improve_usage')?.value.team_id).toBe('t1');
  });

  it('sends no team for someone without one, or outside a request', async () => {
    await asRequestFor('u-none', () => guard.reserveAiBudget(ORG, call));
    await guard.reserveAiBudget(ORG, call);
    for (const c of rpcCalls.filter((r) => r.fn === 'reserve_ai_usage')) {
      expect(c.args).not.toHaveProperty('p_team_id');
    }
  });

  it('takes the person it is told over the request’s', async () => {
    await asRequestFor('u-none', () => guard.reserveAiBudget(ORG, { ...call, userId: 'u-team' }));
    expect(reserveCall().args.p_team_id).toBe('t1');
  });

  it('says the team’s share is used up when that refused it', async () => {
    db.reserved = null;
    db.fits = false;
    await expect(
      asRequestFor('u-team', () => guard.reserveAiBudget(ORG, call)),
    ).rejects.toMatchObject({ statusCode: 429, code: 'team_ai_share' });
    expect(rpcCalls.find((c) => c.fn === 'team_ai_share_fits')?.args).toMatchObject({
      p_organization_id: ORG,
      p_team_id: 't1',
    });
  });

  it('says the workspace’s budget is used up when the team’s share still fits', async () => {
    db.reserved = null;
    db.fits = true;
    const refusal = await asRequestFor('u-team', () => guard.reserveAiBudget(ORG, call)).catch(
      (err) => err,
    );
    expect(refusal.statusCode).toBe(429);
    expect(refusal.code).toBeUndefined();
  });

  it('reads the team within the workspace only', async () => {
    db.team_members = [{ user_id: 'u-team', organization_id: 'org-2', team_id: 't1' }];
    await asRequestFor('u-team', () => guard.reserveAiBudget(ORG, call));
    expect(reserveCall().args).not.toHaveProperty('p_team_id');
  });
});

describe('getAiUsage with teams (00673)', () => {
  it('gives each team’s part and the caller’s team’s share used', async () => {
    // Starter's budget; the team spent half of its 20%.
    const { budgetUsd } = await guard.aiBudgetOf(ORG, { credits: false });
    db.teamUsage = [{ team_id: 't1', cost_usd: String(budgetUsd * 0.1) }];
    db.byFeature = [{ feature: 'improve', cost_usd: String(budgetUsd * 0.1) }];
    const usage = await guard.getAiUsage(ORG, { userId: 'u-team' });
    expect(usage.byTeam).toEqual([{ teamId: 't1', percent: 10 }]);
    expect(usage.team).toEqual({ name: 'EMEA', sharePct: 20, percentUsed: 50 });
  });

  it('reads no team without a person', async () => {
    const usage = await guard.getAiUsage(ORG);
    expect(usage).not.toHaveProperty('byTeam');
    expect(usage).not.toHaveProperty('team');
    expect(rpcCalls.map((c) => c.fn)).not.toContain('team_ai_usage');
  });

  it('has no team line for a team without a share', async () => {
    db.teams[0].ai_share_pct = null;
    const usage = await guard.getAiUsage(ORG, { userId: 'u-team' });
    expect(usage).not.toHaveProperty('team');
  });
});
