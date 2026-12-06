import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billsStill, deletionKind, emailConfirms } from '@/lib/account/delete-account';

/**
 * Settings › Account › Delete account (owner decisions, 2026-12-07): the
 * workspace's only person takes the workspace with them, the subscription
 * cancelled first; anyone else leaves alone, unless they are its last Admin.
 */

let profile: { role: string; organization_id: string | null };
let members: { id: string; role: string }[];
let org: { stripe_subscription_id: string | null; subscription_status: string | null };
const calls: string[] = [];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1', email: 'Me@Example.com' } } }),
      getSession: async () => ({ data: { session: { access_token: 'tok' } } }),
    },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: async () => ({ data: profile }),
      };
      return chain;
    },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      Object.assign(chain, {
        select: () => chain,
        update: () => (calls.push(`update ${table}`), chain),
        eq: () => chain,
        single: async () => ({ data: org }),
        then: (resolve: (v: unknown) => void) =>
          resolve(table === 'profiles' ? { data: members, error: null } : { error: null }),
      });
      return chain;
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => (calls.push(`deleteUser ${id}`), { error: null }),
      },
    },
  },
}));

const cancel = vi.hoisted(() => vi.fn());
vi.mock('@/lib/stripe', () => ({ stripe: { subscriptions: { cancel } } }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api' }));

const { deleteMyAccount, getAccountDeletionKind } = await import('./account');

const fetchMock = vi.fn();

beforeEach(() => {
  profile = { role: 'admin', organization_id: 'o1' };
  members = [{ id: 'u1', role: 'admin' }];
  org = { stripe_subscription_id: 'sub_1', subscription_status: 'active' };
  calls.length = 0;
  cancel.mockReset().mockImplementation(async () => (calls.push('cancel'), {}));
  fetchMock
    .mockReset()
    .mockImplementation(async () => (calls.push('workspace'), new Response('{"deleted":true}')));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('deleteMyAccount', () => {
  it('refuses until the typed e-mail is the account’s', async () => {
    expect(await deleteMyAccount('someone@else.com')).toMatchObject({ code: 'email_mismatch' });
    expect(calls).toEqual([]);
  });

  it('for the only person: cancels the subscription, then deletes the workspace', async () => {
    expect(await deleteMyAccount(' me@example.com ')).toEqual({ deleted: true, pending: false });
    expect(calls).toEqual(['cancel', 'workspace']);
    expect(cancel).toHaveBeenCalledWith('sub_1');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://api/api/account/workspace',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('deletes nothing when the subscription could not be cancelled', async () => {
    cancel.mockRejectedValue(new Error('stripe down'));
    expect(await deleteMyAccount('me@example.com')).toMatchObject({ code: 'billing' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('goes on when Stripe no longer has the subscription', async () => {
    cancel.mockRejectedValue({ code: 'resource_missing' });
    expect(await deleteMyAccount('me@example.com')).toMatchObject({ deleted: true });
  });

  it('skips Stripe for a subscription already cancelled', async () => {
    org = { stripe_subscription_id: 'sub_1', subscription_status: 'canceled' };
    await deleteMyAccount('me@example.com');
    expect(cancel).not.toHaveBeenCalled();
    expect(calls).toEqual(['workspace']);
  });

  it('with others in the workspace: deletes only the account', async () => {
    members = [
      { id: 'u1', role: 'analyst' },
      { id: 'u2', role: 'admin' },
    ];
    expect(await deleteMyAccount('me@example.com')).toEqual({ deleted: true, pending: false });
    expect(calls).toEqual(['update content_authors', 'deleteUser u1']);
    expect(cancel).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses the last Admin while others are in the workspace', async () => {
    members = [
      { id: 'u1', role: 'admin' },
      { id: 'u2', role: 'analyst' },
    ];
    expect(await deleteMyAccount('me@example.com')).toMatchObject({ code: 'last_admin' });
    expect(calls).toEqual([]);
  });
});

describe('getAccountDeletionKind', () => {
  it('says what Delete account would do', async () => {
    expect(await getAccountDeletionKind()).toBe('alone');
    members = [
      { id: 'u1', role: 'admin' },
      { id: 'u2', role: 'manager' },
    ];
    expect(await getAccountDeletionKind()).toBe('last_admin');
  });
});

describe('delete-account rules', () => {
  it('lets an Admin leave when another Admin stays', () => {
    expect(
      deletionKind(
        [
          { id: 'u1', role: 'admin' },
          { id: 'u2', role: 'admin' },
        ],
        'u1',
      ),
    ).toBe('leave');
  });

  it('matches the e-mail without case or spaces, never an empty one', () => {
    expect(emailConfirms(' A@B.co ', 'a@b.co')).toBe(true);
    expect(emailConfirms('', '')).toBe(false);
    expect(emailConfirms('a@b.co', null)).toBe(false);
  });

  it('cancels only a subscription Stripe still bills', () => {
    expect(billsStill('active')).toBe(true);
    expect(billsStill('past_due')).toBe(true);
    expect(billsStill('canceled')).toBe(false);
  });
});
