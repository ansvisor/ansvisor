// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The staff Tracking health page's settings (00632): staff only, whole
 * numbers in their bounds, one row written with the admin client, and an
 * empty balance kept as it was. Supabase is a stand-in.
 */

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  upserts: [] as { table: string; payload: Record<string, unknown> }[],
  error: null as { message: string } | null,
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: state.revalidate }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      upsert: async (payload: Record<string, unknown>) => {
        state.upserts.push({ table, payload });
        return { error: state.error };
      },
    }),
  },
}));

const { saveTrackingSettings } = await import('./staff-tracking-health');

const STAFF = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = STAFF;
  state.upserts = [];
  state.error = null;
  state.revalidate.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('saveTrackingSettings', () => {
  it('is not there for anyone but staff', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(
      saveTrackingSettings({ balance: 10, warnDays: 3, diskLimitGb: 200 }),
    ).rejects.toThrow('Not found');
    expect(state.upserts).toEqual([]);
  });

  it('saves the balance with the time of the top-up', async () => {
    expect(
      await saveTrackingSettings({ balance: 2_000_000, warnDays: 3, diskLimitGb: 200 }),
    ).toEqual({ ok: true });
    expect(state.upserts).toHaveLength(1);
    expect(state.upserts[0].table).toBe('tracking_alert_settings');
    expect(state.upserts[0].payload).toMatchObject({
      id: true,
      balance_after_top_up: 2_000_000,
      warn_days: 3,
      disk_limit_gb: 200,
    });
    expect(typeof state.upserts[0].payload.topped_up_at).toBe('string');
    expect(state.revalidate).toHaveBeenCalledWith('/dashboard/admin/tracking-health');
  });

  it('keeps the balance when none is given', async () => {
    await saveTrackingSettings({ balance: null, warnDays: 5, diskLimitGb: 250 });
    expect(state.upserts[0].payload).not.toHaveProperty('balance_after_top_up');
    expect(state.upserts[0].payload).not.toHaveProperty('topped_up_at');
  });

  it('refuses numbers out of bounds or not whole, writing nothing', async () => {
    for (const input of [
      { balance: -1, warnDays: 3, diskLimitGb: 200 },
      { balance: 1.5, warnDays: 3, diskLimitGb: 200 },
      { balance: 10, warnDays: 0, diskLimitGb: 200 },
      { balance: 10, warnDays: 61, diskLimitGb: 200 },
      { balance: 10, warnDays: 3, diskLimitGb: 0 },
      { balance: 10, warnDays: Number.NaN, diskLimitGb: 200 },
    ]) {
      expect(await saveTrackingSettings(input)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(state.upserts).toEqual([]);
  });

  it('says so when the write fails', async () => {
    state.error = { message: 'down' };
    expect(await saveTrackingSettings({ balance: null, warnDays: 3, diskLimitGb: 200 })).toEqual({
      ok: false,
      reason: 'failed',
    });
  });
  it('saves the alert recipients typed, each once and lower-cased (00636)', async () => {
    expect(
      await saveTrackingSettings({
        balance: null,
        warnDays: 3,
        diskLimitGb: 200,
        recipients: 'Ops@x.test; cto@x.test,\nops@x.test',
      }),
    ).toEqual({ ok: true });
    expect(state.upserts[0].payload.alert_recipients).toEqual(['ops@x.test', 'cto@x.test']);
  });

  it('saves an empty list, so the server’s list is used', async () => {
    await saveTrackingSettings({ balance: null, warnDays: 3, diskLimitGb: 200, recipients: '  ' });
    expect(state.upserts[0].payload.alert_recipients).toEqual([]);
  });

  it('leaves the recipients alone when none are sent', async () => {
    await saveTrackingSettings({ balance: null, warnDays: 3, diskLimitGb: 200 });
    expect(state.upserts[0].payload).not.toHaveProperty('alert_recipients');
  });

  it('refuses a list that is not e-mail addresses, or too long, writing nothing', async () => {
    const many = Array.from({ length: 21 }, (_, n) => `p${n}@x.test`).join(',');
    for (const recipients of ['ops@x.test, not-an-address', many]) {
      expect(
        await saveTrackingSettings({ balance: null, warnDays: 3, diskLimitGb: 200, recipients }),
      ).toEqual({ ok: false, reason: 'invalidRecipients' });
    }
    expect(state.upserts).toEqual([]);
  });
});
