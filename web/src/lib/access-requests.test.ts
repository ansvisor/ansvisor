// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as object | null,
  rows: [] as { done_at: string | null }[],
  error: null as object | null,
  asked: [] as string[][],
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { organization_id: 'o1' } }) }),
      }),
    }),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (...org: string[]) => ({
          eq: async (...kind: string[]) => {
            state.asked.push(org, kind);
            return { data: state.rows, error: state.error };
          },
        }),
      }),
    }),
  },
}));
const { askedForAccess } = await import('./access-requests');

const NOW = Date.parse('2027-01-02T00:00:00Z');
beforeEach(() => {
  Object.assign(state, { user: { id: 'u1' }, rows: [], error: null, asked: [] });
});

it("reads the person's own workspace: a request that waits or was done within 30 days", async () => {
  expect(await askedForAccess('ads_access', NOW)).toBe(false);
  expect(state.asked).toEqual([
    ['organization_id', 'o1'],
    ['kind', 'ads_access'],
  ]);
  state.rows = [{ done_at: '2026-11-01T00:00:00Z' }];
  expect(await askedForAccess('ads_access', NOW)).toBe(false);
  state.rows = [{ done_at: '2026-12-20T00:00:00Z' }];
  expect(await askedForAccess('ads_access', NOW)).toBe(true);
  state.rows = [{ done_at: null }];
  expect(await askedForAccess('ads_access', NOW)).toBe(true);
});

it('shows the button when nobody is signed in or the read fails', async () => {
  state.rows = [{ done_at: null }];
  state.user = null;
  expect(await askedForAccess('ads_access', NOW)).toBe(false);
  state.user = { id: 'u1' };
  state.error = { message: 'down' };
  expect(await askedForAccess('ads_access', NOW)).toBe(false);
});
