import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = [];
let orgDeleteError = null;
const deleteUser = vi.fn(async () => ({ error: null }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      select: () => ({
        eq: async () => ({ data: [{ id: 'b1' }, { id: 'demo' }], error: null }),
      }),
      delete: () => ({
        eq: async (_col, id) => {
          calls.push(`delete ${table} ${id}`);
          return { error: orgDeleteError };
        },
      }),
    }),
    auth: { admin: { deleteUser: (...a) => (calls.push(`user ${a[0]}`), deleteUser(...a)) } },
  },
}));
const deleteBrand = vi.fn(async (id) => {
  calls.push(`brand ${id}`);
});
vi.mock('./brand-delete.js', () => ({ deleteBrand: (...a) => deleteBrand(...a) }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn() } }));

const { deleteWorkspace } = await import('./workspace-delete.js');

beforeEach(() => {
  calls.length = 0;
  orgDeleteError = null;
  deleteUser.mockClear();
  deleteBrand.mockClear();
});

describe('deleteWorkspace', () => {
  it('deletes each brand in batches first, then the workspace, then the sign-in', async () => {
    await deleteWorkspace('o1', 'u1');
    expect(calls).toEqual(['brand b1', 'brand demo', 'delete organizations o1', 'user u1']);
  });

  it('keeps the sign-in when the workspace could not be deleted, so it can be tried again', async () => {
    orgDeleteError = { message: 'timeout' };
    await expect(deleteWorkspace('o1', 'u1')).rejects.toThrow('timeout');
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('does not start a second run while one is in progress', async () => {
    const first = deleteWorkspace('o1', 'u1');
    expect(deleteWorkspace('o1', 'u1')).toBe(first);
    await first;
    expect(deleteBrand).toHaveBeenCalledTimes(2);
  });
});
