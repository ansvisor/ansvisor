// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A company sign-in joining its workspace, with SCIM (00675, #3483 part 6):
 * someone the identity provider turned off is kept out before anything else;
 * someone who comes in is tied to their SCIM identity.
 */

const ORG = 'b0000000-0000-4000-8000-000000000001';
const USER = 'a0000000-0000-4000-8000-000000000001';

const db = vi.hoisted(() => ({
  profileOrg: null as string | null,
  scim: 'none' as string,
  scimError: null as { code: string; message: string } | null,
  join: { joined: true } as Record<string, unknown>,
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
}));

function from(table: string) {
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({
      data:
        table === 'sso_connections' ? { organization_id: ORG } : { organization_id: db.profileOrg },
      error: null,
    }),
    then: (resolve: (v: unknown) => void) => resolve({ count: 1, error: null }),
  };
  return chain;
}

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (t: string) => from(t),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcs.push({ fn, args });
      if (fn === 'scim_identity_at_sign_in') {
        return db.scimError ? { data: null, error: db.scimError } : { data: db.scim, error: null };
      }
      return { data: db.join, error: null };
    },
  },
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: async () => ({}) }));
vi.mock('@/config/plans', () => ({ isWithinLimit: () => true }));
const recordActivity = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => true));
vi.mock('@/lib/activity-log/record', async (original) => ({
  ...(await original<typeof import('@/lib/activity-log/record')>()),
  recordActivity,
}));

const { joinSsoWorkspace } = await import('./sso-join');

beforeEach(() => {
  db.profileOrg = null;
  db.scim = 'none';
  db.scimError = null;
  db.join = { joined: true };
  db.rpcs = [];
  recordActivity.mockClear();
});

const fns = () => db.rpcs.map((r) => r.fn);

describe('joinSsoWorkspace with SCIM', () => {
  it('keeps out someone the provider turned off, before joining', async () => {
    db.scim = 'inactive';
    expect(await joinSsoWorkspace(USER, 'p1')).toBe('deactivated');
    expect(fns()).toEqual(['scim_identity_at_sign_in']);
    expect(db.rpcs[0].args).toEqual({ p_organization_id: ORG, p_user_id: USER, p_link: false });
  });

  it('ties someone who joins to their identity', async () => {
    db.scim = 'active';
    expect(await joinSsoWorkspace(USER, 'p1')).toBe('joined');
    expect(fns()).toEqual([
      'scim_identity_at_sign_in',
      'join_sso_organization',
      'scim_identity_at_sign_in',
    ]);
    expect(db.rpcs[2].args).toMatchObject({ p_organization_id: ORG, p_link: true });
  });

  it('ties a member who signs in again', async () => {
    db.profileOrg = ORG;
    expect(await joinSsoWorkspace(USER, 'p1')).toBe('member');
    expect(db.rpcs.at(-1)).toMatchObject({
      fn: 'scim_identity_at_sign_in',
      args: { p_link: true },
    });
  });

  it('goes on without SCIM before its migration, and fails closed otherwise', async () => {
    db.scimError = { code: 'PGRST202', message: 'missing' };
    expect(await joinSsoWorkspace(USER, 'p1')).toBe('joined');
    db.scimError = { code: '57014', message: 'timeout' };
    await expect(joinSsoWorkspace(USER, 'p1')).rejects.toThrow('timeout');
  });
});

describe('the activity log (#3891)', () => {
  it('has someone who joins, not a member who signs in again', async () => {
    await joinSsoWorkspace(USER, 'p1');
    expect(recordActivity).toHaveBeenCalledExactlyOnceWith({
      organizationId: ORG,
      actorId: USER,
      action: 'team.member_joined',
      target: { type: 'member', id: USER },
      details: { via: 'sso' },
    });
    recordActivity.mockClear();
    db.profileOrg = ORG;
    await joinSsoWorkspace(USER, 'p1');
    expect(recordActivity).not.toHaveBeenCalled();
  });
});
