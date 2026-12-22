import { describe, expect, it, vi } from 'vitest';

/**
 * A workspace's automatic jobs (scale plan PR 6, 00631): a job with no
 * setting is on with no cap; staff turn one off, or cap it per calendar
 * month, and each job counts its own work toward the cap.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const { automationJobBlocked, jobSettingOf, monthStart, recordJobUnits } =
  await import('./automation-jobs.js');
const { logger } = await import('./logger.js');

/** A database with this workspace's settings and this month's count. */
function fakeDb({ settings = {}, units = 0, error = null } = {}) {
  const calls = { rpc: [], insert: [] };
  const db = {
    from: (table) => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () =>
          error ? { data: null, error } : { data: { automation_settings: settings }, error: null },
        insert: async (row) => (calls.insert.push([table, row]), { error: null }),
      };
      return builder;
    },
    rpc: async (name, args) => (calls.rpc.push([name, args]), { data: units, error: null }),
  };
  return { db, calls };
}

const NOW = new Date('2026-12-15T22:30:00Z');

describe('jobSettingOf', () => {
  it('is on with no cap for a job with no entry, or a column that is not an object', () => {
    expect(jobSettingOf({}, 'brand_facts')).toEqual({ enabled: true, monthlyCap: null });
    expect(jobSettingOf(null, 'brand_facts')).toEqual({ enabled: true, monthlyCap: null });
    expect(jobSettingOf([], 'brand_facts')).toEqual({ enabled: true, monthlyCap: null });
  });

  it('reads off and a whole-number cap; any other cap counts as none', () => {
    const settings = {
      brand_facts: { enabled: false, monthly_cap: null },
      action_center: { enabled: true, monthly_cap: 150 },
      demand_analysis: { enabled: true, monthly_cap: 2.5 },
      page_opportunities: { monthly_cap: -1 },
    };
    expect(jobSettingOf(settings, 'brand_facts')).toEqual({ enabled: false, monthlyCap: null });
    expect(jobSettingOf(settings, 'action_center')).toEqual({ enabled: true, monthlyCap: 150 });
    expect(jobSettingOf(settings, 'demand_analysis').monthlyCap).toBeNull();
    expect(jobSettingOf(settings, 'page_opportunities').monthlyCap).toBeNull();
  });
});

describe('monthStart', () => {
  it('is the first moment of the calendar month, in UTC', () => {
    expect(monthStart(NOW).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('automationJobBlocked', () => {
  it('lets a job with no setting run, reading no count', async () => {
    const { db, calls } = fakeDb();
    expect(await automationJobBlocked('o1', 'brand_facts', { db, now: NOW })).toBeNull();
    expect(calls.rpc).toEqual([]);
  });

  it('says off for a job staff turned off', async () => {
    const { db } = fakeDb({ settings: { brand_facts: { enabled: false } } });
    expect(await automationJobBlocked('o1', 'brand_facts', { db, now: NOW })).toBe('off');
  });

  it("says cap once this month's count reaches the cap, counted from the month's start", async () => {
    const settings = { action_center: { enabled: true, monthly_cap: 150 } };
    const under = fakeDb({ settings, units: 149 });
    expect(
      await automationJobBlocked('o1', 'action_center', { db: under.db, now: NOW }),
    ).toBeNull();
    expect(under.calls.rpc).toEqual([
      [
        'automation_job_units',
        { p_organization_id: 'o1', p_job: 'action_center', p_since: '2026-12-01T00:00:00.000Z' },
      ],
    ]);
    const at = fakeDb({ settings, units: 150 });
    expect(await automationJobBlocked('o1', 'action_center', { db: at.db, now: NOW })).toBe('cap');
  });

  it('says cap for a cap of 0 without reading the count', async () => {
    const { db, calls } = fakeDb({ settings: { brand_facts: { enabled: true, monthly_cap: 0 } } });
    expect(await automationJobBlocked('o1', 'brand_facts', { db, now: NOW })).toBe('cap');
    expect(calls.rpc).toEqual([]);
  });

  it('throws when the settings cannot be read', async () => {
    const { db } = fakeDb({ error: { message: 'database down' } });
    await expect(automationJobBlocked('o1', 'brand_facts', { db, now: NOW })).rejects.toThrow(
      'database down',
    );
  });
});

describe('recordJobUnits', () => {
  it("writes the job's units for the workspace", async () => {
    const { db, calls } = fakeDb();
    await recordJobUnits('o1', 'content_opportunities', 3, { db });
    expect(calls.insert).toEqual([
      ['automation_job_usage', { organization_id: 'o1', job: 'content_opportunities', units: 3 }],
    ]);
  });

  it('writes nothing for no work or no workspace', async () => {
    const { db, calls } = fakeDb();
    await recordJobUnits('o1', 'brand_facts', 0, { db });
    await recordJobUnits('o1', 'brand_facts', undefined, { db });
    await recordJobUnits(null, 'brand_facts', 2, { db });
    expect(calls.insert).toEqual([]);
  });

  it('never throws: a failed write is logged', async () => {
    const db = { from: () => ({ insert: async () => ({ error: { message: 'down' } }) }) };
    await expect(recordJobUnits('o1', 'brand_facts', 1, { db })).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalled();
  });
});
