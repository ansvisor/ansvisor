import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ values: null, filters: [], answer: { data: [], error: null } }));
const cloud = vi.hoisted(() => ({ on: true }));
vi.mock('../config/plans.js', () => ({ isCloud: () => cloud.on }));
vi.mock('../config/supabase.js', () => {
  const query = {
    select: async () => db.answer,
  };
  for (const name of ['eq', 'is', 'lte']) {
    query[name] = (...args) => {
      db.filters.push([name, ...args]);
      return query;
    };
  }
  return {
    default: {
      from: () => ({
        update: (values) => {
          db.values = values;
          return query;
        },
      }),
    },
  };
});

const { endDueHandOvers } = await import('./hand-over-end.js');
const NOW = new Date('2027-01-22T10:00:00Z');

beforeEach(() => {
  db.values = null;
  db.filters = [];
  db.answer = { data: [{ id: 'org-1' }], error: null };
  cloud.on = true;
});

it('stops the trials whose days are over, and no one else’s account', async () => {
  expect(await endDueHandOvers(NOW)).toBe(1);
  expect(db.values).toEqual({
    subscription_status: 'canceled',
    staff_stopped_at: NOW.toISOString(),
    staff_stopped_status: 'active',
  });
  expect(db.filters).toEqual([
    ['eq', 'plan', 'enterprise'],
    ['eq', 'subscription_status', 'active'],
    ['is', 'stripe_subscription_id', null],
    ['eq', 'plan_overrides->handOver->>access', 'trial'],
    ['lte', 'plan_overrides->handOver->>until', NOW.toISOString()],
  ]);
});

it('says when the accounts can’t be written, and does nothing self-hosted', async () => {
  db.answer = { data: null, error: { message: 'down' } };
  await expect(endDueHandOvers(NOW)).rejects.toThrow('down');
  cloud.on = false;
  db.filters = [];
  expect(await endDueHandOvers(NOW)).toBe(0);
  expect(db.filters).toEqual([]);
});
