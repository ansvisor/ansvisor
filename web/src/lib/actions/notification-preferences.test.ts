// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultChoices } from '@/lib/notification-preferences';

/**
 * "Your e-mails" (00554): read and saved as the person. Until they save, the
 * choices are the defaults (#3817) and nothing is written; a save checks the
 * plan first and replaces their rows in one call.
 */

type Rows = Record<string, unknown>[];
const db = vi.hoisted(() => ({
  role: 'admin',
  brands: [] as Rows,
  prefs: [] as Rows,
  pulse: [] as Rows,
  rpc: [] as [string, unknown][],
  writes: [] as string[],
  refused: false,
}));

function query(table: string) {
  const rows = () =>
    table === 'brands'
      ? db.brands
      : table === 'notification_preferences'
        ? db.prefs
        : table === 'pulse_settings'
          ? db.pulse
          : [];
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    insert: () => (db.writes.push(table), chain),
    upsert: () => (db.writes.push(table), chain),
    delete: () => (db.writes.push(table), chain),
    maybeSingle: async () => ({
      data: { role: db.role, organization_id: 'org-1' },
      error: null,
    }),
    then: (resolve: (value: unknown) => void) => resolve({ data: rows(), error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1', email: 'ana@acme.test' } } }),
    },
    from: query,
    rpc: async (name: string, args: unknown) => {
      db.rpc.push([name, args]);
      return { error: null };
    },
  }),
}));
vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: async () => {
    if (db.refused) throw new Error('subscription_inactive');
  },
}));

const recordActivity = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => true));
vi.mock('@/lib/activity-log/record', async (original) => ({
  ...(await original<typeof import('@/lib/activity-log/record')>()),
  recordActivity,
}));

const { getNotificationPreferences, saveNotificationPreferences } =
  await import('./notification-preferences');

beforeEach(() => {
  recordActivity.mockClear();
  db.role = 'admin';
  db.brands = [
    { id: 'b1', name: 'Acme' },
    { id: 'b2', name: 'Beta' },
  ];
  db.prefs = [];
  db.pulse = [];
  db.rpc = [];
  db.writes = [];
  db.refused = false;
});

describe('getNotificationPreferences', () => {
  it('starts someone who never saved with every optional e-mail off, writing nothing (#3817)', async () => {
    // Whatever the brands' Pulse settings send: nothing is carried over any more.
    db.pulse = [{ brand_id: 'b1', frequency: 'daily', recipients: null, traffic_digest: true }];
    const state = await getNotificationPreferences();
    expect(state.saved).toBe(false);
    expect(state.brands).toEqual(db.brands);
    expect(state.choices).toEqual(defaultChoices());
    expect(state.choices.all.daily_pulse).toBe('off');
    expect(state.choices.all.monthly_summary).toBe('off');
    expect(state.choices.all.trial_tips).toBe('on');
    expect(state.choices.all.ai_usage).toBe('on');
    expect(db.writes).toEqual([]);
    expect(db.rpc).toEqual([]);
  });

  it('reads saved choices, leaving out brands the person no longer reaches', async () => {
    db.prefs = [
      { kind: 'daily_pulse', brand_id: null, frequency: 'weekly', delivery: 'per_brand' },
      { kind: 'daily_pulse', brand_id: 'gone', frequency: 'daily', delivery: 'per_brand' },
    ];
    const state = await getNotificationPreferences();
    expect(state.saved).toBe(true);
    expect(state.choices.all.daily_pulse).toBe('weekly');
    expect(state.choices.brands).toEqual({});
  });
});

describe('saveNotificationPreferences', () => {
  it('replaces the rows in one call, for brands the person reaches', async () => {
    const choices = defaultChoices();
    choices.brands = { b1: { daily_pulse: 'daily' }, elsewhere: { daily_pulse: 'daily' } };
    await saveNotificationPreferences(choices);
    expect(db.rpc).toHaveLength(1);
    const [name, args] = db.rpc[0] as [string, { p_rows: Rows }];
    expect(name).toBe('save_notification_preferences');
    expect(args.p_rows.filter((row) => row.brand_id !== null)).toEqual([
      { kind: 'daily_pulse', brand_id: 'b1', frequency: 'daily', delivery: 'per_brand' },
    ]);
    expect(args.p_rows.some((row) => row.kind === 'ai_usage')).toBe(true);
  });

  it("leaves the Account e-mails out for someone who isn't an Admin", async () => {
    db.role = 'manager';
    await saveNotificationPreferences(defaultChoices());
    const [, args] = db.rpc[0] as [string, { p_rows: Rows }];
    expect(args.p_rows.some((row) => row.kind === 'ai_usage')).toBe(false);
  });

  it('saves nothing while the workspace is read-only', async () => {
    db.refused = true;
    await expect(saveNotificationPreferences(defaultChoices())).rejects.toThrow();
    expect(db.rpc).toEqual([]);
  });
});

describe('the activity log (#3891)', () => {
  it('has the e-mails a save turned on or off, by kind alone', async () => {
    const choices = defaultChoices();
    choices.all.change_alerts = 'on';
    await saveNotificationPreferences(choices);
    expect(recordActivity).toHaveBeenCalledExactlyOnceWith({
      organizationId: 'org-1',
      actorId: 'user-1',
      action: 'notification.choices_changed',
      target: { type: 'notification_choices' },
      details: { on: ['change_alerts'], off: [], changed: [], brands: 0 },
    });
  });

  it('has nothing for a save that changed nothing', async () => {
    await saveNotificationPreferences(defaultChoices());
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('leaves out a brand the person can no longer reach', async () => {
    db.prefs = [{ kind: 'daily_pulse', brand_id: 'gone', frequency: 'daily', delivery: null }];
    await saveNotificationPreferences(defaultChoices());
    expect(recordActivity).not.toHaveBeenCalled();
  });
});
