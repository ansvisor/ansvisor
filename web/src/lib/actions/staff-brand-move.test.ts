// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Handing a brand over (00830): staff only, the account's own brand, its name
 * typed; a new account starts stopped and goes again when nothing moved; the
 * first person is invited only while nobody is in the account.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NEW = '44444444-4444-4444-8444-444444444444';
const BRAND = '33333333-3333-4333-8333-333333333333';

type Row = Record<string, unknown>;
const s = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  answer: { ok: true, returned: false } as Record<string, unknown>,
  rpcError: null as { message: string } | null,
  members: [] as { id: string; role: string }[],
  handOver: null as Record<string, unknown> | null,
  writes: [] as { table: string; kind: string; payload?: Record<string, unknown> }[],
  rpc: vi.fn(),
  email: vi.fn(async () => true),
  insertOrg: vi.fn(),
  search: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: s.user } }) } }),
}));
vi.mock('@/lib/invite-send', () => ({
  emailInvitation: s.email,
  inviteEmailRedirect: (url: string, token: string) => `${url}/${token}`,
}));
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async (ids: string[]) =>
    new Map(ids.map((id) => [id, `${id}@Customer.example`])),
}));
vi.mock('@/lib/organization-insert', () => ({ insertOrganization: s.insertOrg }));
vi.mock('@/lib/staff-accounts', () => ({
  isUuid: (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v),
  searchAccounts: s.search,
}));

function from(table: string) {
  const eq: Row = {};
  let kind = 'read';
  let payload: Row | undefined;
  const done = () => {
    if (kind !== 'read') s.writes.push({ table, kind, payload });
    if (table === 'profiles') return { data: s.members, error: null };
    if (table === 'invitations') return { data: { id: 'inv' }, error: null };
    if (table === 'organizations')
      return { data: { id: eq.id, plan_overrides: { handOver: s.handOver } }, error: null };
    const own = table === 'brands' && eq.id === BRAND && eq.organization_id === ORG;
    return { data: own ? { id: BRAND, name: 'Example Brand' } : null, error: null };
  };
  const b = {
    select: () => b,
    eq: (column: string, value: unknown) => ((eq[column] = value), b),
    update: (p: Row) => ((kind = 'update'), (payload = p), b),
    insert: (p: Row) => ((kind = 'insert'), (payload = p), b),
    delete: () => ((kind = 'delete'), b),
    maybeSingle: async () => done(),
    single: async () => done(),
    then: (resolve: (value: unknown) => unknown) => resolve(done()),
  };
  return b;
}
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from,
    rpc: async (name: string, args: Row) => {
      s.rpc(name, args);
      return { data: s.rpcError ? null : s.answer, error: s.rpcError };
    },
  },
}));

const { findAccountToMoveTo, inviteAccountAdmin, moveBrand } = await import('./staff-brand-move');

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  s.user = { id: 'u1', email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01' };
  s.answer = { ok: true, returned: false };
  s.rpcError = null;
  s.members = [];
  s.handOver = null;
  s.writes = [];
  vi.clearAllMocks();
  s.insertOrg.mockResolvedValue(NEW);
  s.email.mockResolvedValue(true);
});

const toOther = { kind: 'existing', organizationId: OTHER } as const;
const toNew = { kind: 'new', name: '  Customer  Inc ' } as const;

describe('moveBrand', () => {
  it('is for staff only', async () => {
    s.user = { id: 'u2', email: 'someone@else.example', email_confirmed_at: '2026-01-01' };
    await expect(moveBrand(ORG, BRAND, toOther, 'Example Brand')).rejects.toThrow('Not found');
    await expect(inviteAccountAdmin(ORG, 'a@b.co')).rejects.toThrow('Not found');
    await expect(findAccountToMoveTo('x')).rejects.toThrow('Not found');
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.writes).toEqual([]);
  });

  it('moves the brand, paused, to an account that exists', async () => {
    expect(await moveBrand(ORG, BRAND, toOther, ' Example Brand ')).toEqual({
      ok: true,
      organizationId: OTHER,
      returned: false,
    });
    expect(s.rpc).toHaveBeenCalledWith('move_brand_to_organization', {
      p_brand_id: BRAND,
      p_from_organization_id: ORG,
      p_to_organization_id: OTHER,
      p_staff_email: 'staff@ansvisor.example',
      p_pause: true,
    });
  });

  it("refuses another account's brand, a wrong name and a bad target before moving", async () => {
    const reason = async (...args: Parameters<typeof moveBrand>) => {
      const result = await moveBrand(...args);
      return result.ok ? null : result.reason;
    };
    expect(await reason(OTHER, BRAND, toNew, 'Example Brand')).toBe('not_found');
    expect(await reason(ORG, BRAND, toNew, 'Example')).toBe('name_mismatch');
    expect(await reason(ORG, BRAND, { kind: 'new', name: ' ' }, 'Example Brand')).toBe('invalid');
    expect(
      await reason(ORG, BRAND, { kind: 'existing', organizationId: 'x' }, 'Example Brand'),
    ).toBe('invalid');
    expect(s.rpc).not.toHaveBeenCalled();
    expect(s.insertOrg).not.toHaveBeenCalled();
  });

  it('makes a new account that starts stopped', async () => {
    expect(await moveBrand(ORG, BRAND, toNew, 'Example Brand')).toMatchObject({
      organizationId: NEW,
    });
    expect(s.insertOrg.mock.calls[0][1]).toBe('Customer Inc');
    expect(s.writes).toEqual([
      {
        table: 'organizations',
        kind: 'update',
        payload: {
          plan: 'enterprise',
          subscription_status: 'canceled',
          staff_stopped_at: expect.any(String),
          staff_stopped_status: 'active',
          plan_overrides: {
            handOver: { access: 'read_only', days: 7, opened: null, until: null },
          },
        },
      },
    ]);
  });

  it('removes the new account again when nothing moved', async () => {
    s.answer = { ok: false, reason: 'busy', busy: 'tracking' };
    expect(await moveBrand(ORG, BRAND, toNew, 'Example Brand')).toEqual({
      ok: false,
      reason: 'busy_tracking',
    });
    expect(s.writes.at(-1)).toMatchObject({ table: 'organizations', kind: 'delete' });

    s.writes = [];
    s.rpcError = { message: 'boom' };
    await expect(moveBrand(ORG, BRAND, toNew, 'Example Brand')).rejects.toThrow('boom');
    expect(s.writes.at(-1)).toMatchObject({ table: 'organizations', kind: 'delete' });
  });

  it('never removes an account that existed', async () => {
    s.answer = { ok: false, reason: 'busy', busy: 'jobs' };
    expect(await moveBrand(ORG, BRAND, toOther, 'Example Brand')).toMatchObject({
      reason: 'busy_jobs',
    });
    s.answer = { ok: false, reason: 'busy', busy: 'simulation' };
    expect(await moveBrand(ORG, BRAND, toOther, 'Example Brand')).toMatchObject({
      reason: 'busy_simulation',
    });
    expect(s.writes).toEqual([]);
  });
});

describe('findAccountToMoveTo', () => {
  it('answers only when one account matches', async () => {
    const account = { id: OTHER, name: 'Customer', ownerEmail: null, planId: 'starter' };
    s.search.mockResolvedValue([account]);
    expect(await findAccountToMoveTo('cust')).toEqual({
      id: OTHER,
      name: 'Customer',
      ownerEmail: null,
    });
    s.search.mockResolvedValue([account, account]);
    expect(await findAccountToMoveTo('cust')).toBeNull();
  });
});

describe('inviteAccountAdmin', () => {
  it('invites the first person as admin and replaces a waiting invitation', async () => {
    const result = await inviteAccountAdmin(NEW, ' Person@Customer.example ');
    expect(result).toMatchObject({ ok: true, emailSent: true });
    expect(s.writes.map(({ table, kind }) => `${table}:${kind}`)).toEqual([
      'invitations:update',
      'invitations:insert',
      'staff_account_changes:insert',
    ]);
    // The staff's log never keeps the address.
    expect(JSON.stringify(s.writes[2].payload)).not.toContain('customer.example');
    expect(s.writes[0].payload).toEqual({ status: 'revoked' });
    expect(s.writes[1].payload).toMatchObject({
      organization_id: NEW,
      email: 'person@customer.example',
      role: 'admin',
      brand_scope: 'all',
    });
  });

  it('refuses an account with people in it, and a bad address', async () => {
    expect(await inviteAccountAdmin(NEW, 'person')).toEqual({ ok: false, reason: 'invalid_email' });
    s.members = [{ id: 'm1', role: 'admin' }];
    expect(await inviteAccountAdmin(NEW, 'a@b.example')).toEqual({
      ok: false,
      reason: 'has_members',
    });
    expect(s.writes).toEqual([]);
    expect(s.email).not.toHaveBeenCalled();
  });

  it('invites one more admin where a brand was handed over, or no admin is left', async () => {
    s.members = [{ id: 'm1', role: 'admin' }];
    s.handOver = { access: 'trial', days: 14 };
    expect(await inviteAccountAdmin(NEW, 'm1@customer.example')).toEqual({
      ok: false,
      reason: 'already_member',
    });
    expect(s.writes).toEqual([]);
    expect(await inviteAccountAdmin(NEW, 'new@customer.example')).toMatchObject({ ok: true });

    s.handOver = null;
    s.members = [{ id: 'm2', role: 'analyst' }];
    expect(await inviteAccountAdmin(NEW, 'new@customer.example')).toMatchObject({ ok: true });
  });
});
