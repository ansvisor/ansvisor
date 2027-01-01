// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  writes: [] as { values: Record<string, unknown>; filters: unknown[][] }[],
  error: null as unknown,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      update: (values: Record<string, unknown>) => {
        const write = { values, filters: [] as unknown[][] };
        db.writes.push(write);
        const query = {
          eq: (...args: unknown[]) => (write.filters.push(['eq', ...args]), query),
          is: (...args: unknown[]) => (write.filters.push(['is', ...args]), query),
          then: (done: (answer: { error: unknown }) => unknown) =>
            Promise.resolve({ error: db.error }).then(done),
        };
        return query;
      },
    }),
  },
}));

const { settleHandOver } = await import('./hand-over-settle');

const NOW = new Date('2027-01-08T10:00:00.000Z');
const row = (handOver: unknown, over = {}) => ({
  plan: 'enterprise',
  subscription_status: 'active',
  plan_overrides: { maxPrompts: 50, handOver },
  ...over,
});
const waiting = { access: 'trial', days: 14, opened: null, until: null };

beforeEach(() => {
  db.writes = [];
  db.error = null;
});

describe('a handed-over account opened by its customer', () => {
  it('starts the trial’s days, once', async () => {
    const opened = {
      access: 'trial',
      days: 14,
      opened: NOW.toISOString(),
      until: '2027-01-22T10:00:00.000Z',
    };
    const settled = await settleHandOver('org-1', row(waiting), NOW);
    expect(settled?.plan_overrides).toEqual({ maxPrompts: 50, handOver: opened });
    expect(db.writes).toEqual([
      {
        values: { plan_overrides: { maxPrompts: 50, handOver: opened } },
        filters: [
          ['eq', 'id', 'org-1'],
          ['is', 'plan_overrides->handOver->>opened', null],
        ],
      },
    ]);
    expect(await settleHandOver('org-1', row(opened), NOW)).toBeNull();
    expect(db.writes).toHaveLength(1);
  });

  it('stops it once they are over, never one with a subscription', async () => {
    const over = { ...waiting, opened: '2026-12-25T10:00:00Z', until: NOW.toISOString() };
    expect(await settleHandOver('org-1', row(over), NOW)).toMatchObject({
      subscription_status: 'canceled',
    });
    expect(db.writes[0].values).toMatchObject({
      subscription_status: 'canceled',
      staff_stopped_at: NOW.toISOString(),
    });
    expect(db.writes[0].filters).toContainEqual(['is', 'stripe_subscription_id', null]);
  });

  it('leaves everything else alone', async () => {
    for (const other of [
      null,
      row(undefined),
      row({ ...waiting, days: null }),
      row({ ...waiting, access: 'read_only' }),
      row(waiting, { subscription_status: 'canceled' }),
      row(waiting, { plan: 'growth' }),
    ]) {
      expect(await settleHandOver('org-1', other, NOW)).toBeNull();
    }
    expect(db.writes).toEqual([]);
  });

  it('opens the page even when the write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.error = { message: 'down' };
    expect(await settleHandOver('org-1', row(waiting), NOW)).toBeNull();
  });
});
