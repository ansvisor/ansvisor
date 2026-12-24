import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The invitation someone signing in without the invite link is sent to. */

const calls: unknown[][] = [];
let result: { data: unknown; error: unknown };
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      calls.push(['from', table]);
      const query = {
        select: (...a: unknown[]) => (calls.push(['select', ...a]), query),
        eq: (...a: unknown[]) => (calls.push(['eq', ...a]), query),
        gt: (...a: unknown[]) => (calls.push(['gt', a[0]]), query),
        order: (...a: unknown[]) => (calls.push(['order', ...a]), query),
        limit: (...a: unknown[]) => (calls.push(['limit', ...a]), query),
        maybeSingle: async () => result,
      };
      return query;
    },
  },
}));

const { pendingInvitationToken } = await import('./pending-invitation');

beforeEach(() => {
  calls.length = 0;
  result = { data: { token: 'tok123' }, error: null };
});

describe('pendingInvitationToken', () => {
  it("finds the newest pending, unexpired invitation to the person's own address", async () => {
    expect(await pendingInvitationToken(' Cal@Acme.test ')).toBe('tok123');
    expect(calls).toEqual([
      ['from', 'invitations'],
      ['select', 'token'],
      ['eq', 'email', 'cal@acme.test'],
      ['eq', 'status', 'pending'],
      ['gt', 'expires_at'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 1],
    ]);
  });

  it('says none without an address, an invitation or on an error', async () => {
    expect(await pendingInvitationToken(null)).toBeNull();
    expect(calls).toEqual([]);
    result = { data: null, error: null };
    expect(await pendingInvitationToken('cal@acme.test')).toBeNull();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    result = { data: null, error: { message: 'down' } };
    expect(await pendingInvitationToken('cal@acme.test')).toBeNull();
  });
});
