import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tables: {} }));
const deliverEmail = vi.hoisted(() => vi.fn(async () => 'sent'));

/** A query on the in-memory tables: filters, an update or an upsert, and select. */
function query(table) {
  const filters = [];
  let values = null;
  let upsert = null;
  let one = false;
  const chain = {
    select: () => chain,
    eq: (col, val) => (filters.push((r) => r[col] === val), chain),
    in: (col, vals) => (filters.push((r) => vals.includes(r[col])), chain),
    is: (col, val) => (filters.push((r) => (r[col] ?? null) === val), chain),
    update: (v) => ((values = v), chain),
    upsert: (rows, options) => ((upsert = { rows, options }), chain),
    maybeSingle: () => ((one = true), chain),
    then: (resolve) => {
      const rows = (db.tables[table] ??= []);
      if (upsert) {
        const written = [];
        for (const row of upsert.rows) {
          const clash = rows.some(
            (r) => r.user_id === row.user_id && r.dedupe_key === row.dedupe_key,
          );
          if (clash) continue;
          rows.push(row);
          written.push(row);
        }
        return resolve({ data: written, error: null });
      }
      const found = rows.filter((r) => filters.every((f) => f(r)));
      if (values) for (const row of found) Object.assign(row, values);
      return resolve({ data: one ? (found[0] ?? null) : found, error: null });
    },
  };
  return chain;
}

vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => query(table),
    auth: {
      admin: { getUserById: async (id) => ({ data: { user: { email: `${id}@acme.test` } } }) },
    },
  },
}));
vi.mock('../email.js', () => ({ deliverEmail }));
vi.mock('../logger.js', () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const { notifySimulationStopped, renderSimulationStoppedEmail } =
  await import('./simulation-stopped.js');

beforeEach(() => {
  deliverEmail.mockClear();
  db.tables = {
    organizations: [{ id: 'o1', name: 'Acme' }],
    profiles: [
      { id: 'a1', organization_id: 'o1', role: 'admin' },
      { id: 'm1', organization_id: 'o1', role: 'manager' },
      { id: 'a2', organization_id: 'o2', role: 'admin' },
    ],
  };
});

it('tells the workspace’s Admins once a run', async () => {
  const stop = { orgId: 'o1', runId: 'r1', provider: 'openai', reason: 'limit' };
  expect(await notifySimulationStopped(stop)).toEqual({ notices: 1, emails: 1 });
  expect(db.tables.chat_notices).toEqual([
    {
      organization_id: 'o1',
      user_id: 'a1',
      kind: 'simulation_stopped',
      payload: { provider: 'openai', reason: 'limit' },
      dedupe_key: 'simulation_stopped:r1',
    },
  ]);
  expect((await notifySimulationStopped(stop)).notices).toBe(0);
  expect(deliverEmail).toHaveBeenCalledTimes(1);
});

it.each(['limit', 'invalid', 'no_credit', 'model', 'unreadable'])(
  'writes why it stopped (%s), with the workspace’s name escaped and no amount',
  (reason) => {
    const { subject, html } = renderSimulationStoppedEmail({
      provider: 'openai',
      reason,
      workspace: 'A<b>',
    });
    expect(subject).toBeTruthy();
    expect(html).toContain('A&lt;b&gt;');
    expect(html).toContain('/dashboard/simulation');
    expect(html).not.toMatch(/\$|simulationStopped\./);
  },
);
