import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Accepting a suggested action (unified work, PR 3): it records who took it
 * on, gives it to them when no one has it, and logs it. Only a New action
 * can be accepted.
 */

const writes: { table: string; op: string; payload: unknown }[] = [];
const row = vi.hoisted(() => ({ current: null as Record<string, unknown> | null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      const record = (op: string) => (payload: unknown) => {
        writes.push({ table, op, payload });
        return chain;
      };
      Object.assign(chain, {
        select: () => chain,
        update: record('update'),
        insert: record('insert'),
        eq: () => chain,
        not: () => chain,
        maybeSingle: async () => ({ data: row.current, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ data: null, error: null }),
      });
      return chain;
    },
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/brand-access', () => ({ canAccessBrand: vi.fn() }));

const { acceptAction } = await import('./action-center');

beforeEach(() => {
  writes.length = 0;
  row.current = { status: 'new', assignee_id: null };
});

describe('acceptAction', () => {
  it('records who took it on, gives it to them, and logs it', async () => {
    await acceptAction('b1', 'a1');
    expect(writes).toContainEqual({
      table: 'actions',
      op: 'update',
      payload: expect.objectContaining({
        accepted_by: 'u1',
        accepted_at: expect.any(String),
        assignee_id: 'u1',
      }),
    });
    expect(writes).toContainEqual(
      expect.objectContaining({
        table: 'action_events',
        op: 'insert',
        payload: expect.objectContaining({ event: 'accepted' }),
      }),
    );
  });

  it('keeps the assignee it already has', async () => {
    row.current = { status: 'new', assignee_id: 'u2' };
    await acceptAction('b1', 'a1');
    const update = writes.find((w) => w.table === 'actions' && w.op === 'update')!;
    expect(update.payload).not.toHaveProperty('assignee_id');
  });

  it('refuses an action that is no longer New, or not found, writing nothing', async () => {
    row.current = { status: 'in_progress', assignee_id: null };
    await expect(acceptAction('b1', 'a1')).rejects.toThrow('Only a new action');
    row.current = null;
    await expect(acceptAction('b1', 'a1')).rejects.toThrow('Only a new action');
    expect(writes).toEqual([]);
  });
});
