import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The monthly allowance of prompts AI writes (owner, 2026-12-28, 00765). */

const state = vi.hoisted(() => ({ cloud: true, plan: {}, settings: {}, rpc: [], updates: [] }));
const rpc = vi.hoisted(() => vi.fn());

vi.mock('../config/plans.js', () => ({ isCloud: () => state.cloud }));
vi.mock('./plan-guard.js', () => ({
  getOrgPlan: async () => state.plan,
  quotaPeriodStart: async () => new Date('2026-12-05T00:00:00Z'),
}));
vi.mock('../config/supabase.js', () => ({
  default: {
    rpc,
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { prompt_writing: state.settings }, error: null }),
        }),
      }),
      update: (values) => {
        const filters = {};
        const query = {
          eq(column, value) {
            filters[column] = value;
            return query;
          },
          then: (done) => {
            state.updates.push({ table, values, filters });
            done({ error: null });
          },
        };
        return query;
      },
    }),
  },
}));

const { planMonthlyPrompts, promptWritingUsage, writePrompts, writingSettings } =
  await import('./prompt-writing.js');
const { noteWritingCall } = await import('./writing-cost.js');

const hold = (row) =>
  rpc.mockImplementation(() => ({ single: async () => ({ data: row, error: null }) }));
const ask = { orgId: 'o1', brandId: 'b1', source: 'topics', prompts: 100 };

beforeEach(() => {
  Object.assign(state, { cloud: true, plan: { id: 'growth' }, settings: {}, updates: [] });
  rpc.mockReset();
});

describe('the month’s allowance', () => {
  it('is 500, 2,500 and 20,000 by plan, and 250 in any trial', () => {
    expect(planMonthlyPrompts({ id: 'starter' })).toBe(500);
    expect(planMonthlyPrompts({ id: 'growth' })).toBe(2500);
    expect(planMonthlyPrompts({ id: 'enterprise' })).toBe(20000);
    expect(planMonthlyPrompts({ id: 'growth', trial: true })).toBe(250);
    expect(planMonthlyPrompts({ id: 'starter', noCardTrial: true })).toBe(250);
  });

  it('takes staff’s own number, lower or higher, and extra until it ends', async () => {
    const now = new Date('2026-12-20T00:00:00Z');
    const extra = (until) => writingSettings({ extra: { prompts: 300, until } }, now).extra;
    expect(extra('2027-01-05T00:00:00Z')).toBe(300);
    expect(extra('2026-12-05T00:00:00Z')).toBe(0);
    expect(writingSettings({ monthly: 'many', enabled: 'no' }, now)).toEqual({
      enabled: true,
      monthly: null,
      extra: 0,
    });

    state.settings = { monthly: 40, extra: { prompts: 10, until: '2099-01-01T00:00:00Z' } };
    rpc.mockResolvedValue({
      data: [
        { source: 'topics', prompts: 30 },
        { source: 'find', prompts: '15' },
      ],
      error: null,
    });
    expect(await promptWritingUsage('o1')).toEqual({
      limit: 50,
      used: 45,
      remaining: 5,
      enabled: true,
      resetsAt: '2027-01-05T00:00:00.000Z',
    });
  });
});

describe('writePrompts', () => {
  it('writes what is left when less is left than asked, and counts what was written', async () => {
    hold({ hold_id: 'h1', granted: 60, used: 2440 });
    const held = vi.fn();
    const value = await writePrompts({ ...ask, held }, async (granted) => {
      expect(held).toHaveBeenCalledWith(60);
      noteWritingCall('google/gemini-3-flash-preview', { inputTokens: 1000, outputTokens: 1000 });
      return { value: `${granted} asked`, written: 52 };
    });
    expect(value).toBe('60 asked');
    expect(rpc).toHaveBeenCalledWith('hold_prompt_writing', {
      p_organization_id: 'o1',
      p_brand_id: 'b1',
      p_source: 'topics',
      p_prompts: 100,
      p_limit: 2500,
      p_since: '2026-12-05T00:00:00.000Z',
    });
    const [settled] = state.updates;
    expect(settled.filters).toEqual({ id: 'h1', organization_id: 'o1' });
    expect(settled.values.prompts).toBe(52);
    expect(settled.values.cost_usd).toBeGreaterThan(0);
    expect(settled.values.settled_at).toBeTruthy();
  });

  it('counts nothing when the writing fails', async () => {
    hold({ hold_id: 'h1', granted: 100, used: 0 });
    await expect(
      writePrompts(ask, async () => {
        throw new Error('model down');
      }),
    ).rejects.toThrow('model down');
    expect(state.updates[0].values.prompts).toBe(0);
  });

  it('refuses with none left, and while staff have it off, before anything is written', async () => {
    const write = vi.fn();
    hold({ hold_id: null, granted: 0, used: 2500 });
    await expect(writePrompts(ask, write)).rejects.toMatchObject({
      status: 403,
      code: 'writing_limit',
    });
    rpc.mockReset();
    state.settings = { enabled: false };
    await expect(writePrompts(ask, write)).rejects.toMatchObject({
      status: 403,
      code: 'writing_off',
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('counts nothing self-hosted', async () => {
    state.cloud = false;
    expect(await writePrompts(ask, async (n) => ({ value: n, written: n }))).toBe(100);
    expect(await promptWritingUsage('o1')).toEqual({ unlimited: true });
    expect(rpc).not.toHaveBeenCalled();
  });
});
