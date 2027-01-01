// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Taking a person out of an account (00837): staff only, by their e-mail, in that account only. */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PERSON = '33333333-3333-4333-8333-333333333333';
const INVITE = '55555555-5555-4555-8555-555555555555';
const STAFF = '44444444-4444-4444-8444-444444444444';

const s = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  removed: true,
  canceled: [] as Record<string, unknown>[],
  rpc: vi.fn(),
  activity: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/activity-log/record', () => ({ recordActivity: s.activity }));
vi.mock('@/lib/member-emails', () => ({
  readMemberEmails: async (ids: string[]) => new Map(ids.map((id) => [id, 'Ada@Customer.example'])),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: s.user } }) } }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const eq: Record<string, unknown> = {};
      let update: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        update: (payload: Record<string, unknown>) => ((update = payload), b),
        eq: (column: string, value: unknown) => ((eq[column] = value), b),
        maybeSingle: async () => {
          if (!update) return person();
          s.canceled.push({ table, ...update, where: { ...eq } });
          const own = eq.id === INVITE && eq.organization_id === ORG && eq.status === 'pending';
          return { data: own ? { id: INVITE } : null, error: null };
        },
      };
      const person = () => ({
        data:
          eq.id === PERSON && eq.organization_id === ORG ? { id: PERSON, full_name: 'Ada' } : null,
        error: null,
      });
      return b;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      s.rpc(name, args);
      return { data: s.removed, error: null };
    },
  },
}));

const { cancelAccountInvitation, removeAccountMember } = await import('./staff-members');

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  s.user = { id: STAFF, email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01' };
  s.removed = true;
  s.canceled = [];
  vi.clearAllMocks();
});

describe('removeAccountMember', () => {
  it('tells anyone but staff that nothing is there', async () => {
    s.user = { id: PERSON, email: 'ada@customer.example', email_confirmed_at: '2026-01-01' };
    await expect(removeAccountMember(ORG, PERSON, 'ada@customer.example')).rejects.toThrow(
      'Not found',
    );
    s.user = null;
    await expect(removeAccountMember(ORG, PERSON, 'ada@customer.example')).rejects.toThrow(
      'Not found',
    );
    expect(s.rpc).not.toHaveBeenCalled();
  });

  it('takes the person out and says so in the workspace’s own log, without an address', async () => {
    expect(await removeAccountMember(ORG, PERSON, ' ada@customer.example ')).toEqual({ ok: true });
    expect(s.rpc).toHaveBeenCalledWith('remove_account_member', {
      p_organization_id: ORG,
      p_user_id: PERSON,
      p_staff_email: 'staff@ansvisor.example',
    });
    expect(s.activity).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG,
        actorId: null,
        details: { byAnsvisor: true },
      }),
    );
    expect(JSON.stringify(s.activity.mock.calls)).not.toContain('@');
  });

  it('refuses another account’s person, a wrong address, themself and bad ids', async () => {
    const reason = async (...args: Parameters<typeof removeAccountMember>) =>
      ((await removeAccountMember(...args)) as { reason?: string }).reason;
    expect(await reason(OTHER, PERSON, 'ada@customer.example')).toBe('not_found');
    expect(await reason(ORG, PERSON, 'someone@customer.example')).toBe('mismatch');
    expect(await reason(ORG, STAFF, 'staff@ansvisor.example')).toBe('self');
    expect(await reason(ORG, 'nope', '')).toBe('invalid');
    expect(s.rpc).not.toHaveBeenCalled();
  });
});

describe('cancelAccountInvitation', () => {
  it('cancels a waiting invitation of that account only, and only for staff', async () => {
    expect(await cancelAccountInvitation(ORG, INVITE)).toBe(true);
    expect(s.canceled).toEqual([
      {
        table: 'invitations',
        status: 'revoked',
        where: { id: INVITE, organization_id: ORG, status: 'pending' },
      },
    ]);
    expect(s.activity).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'team.invite_revoked', details: { byAnsvisor: true } }),
    );
    s.activity.mockClear();
    expect(await cancelAccountInvitation(OTHER, INVITE)).toBe(false);
    expect(await cancelAccountInvitation(ORG, 'nope')).toBe(false);
    expect(s.activity).not.toHaveBeenCalled();

    s.user = { id: PERSON, email: 'ada@customer.example', email_confirmed_at: '2026-01-01' };
    await expect(cancelAccountInvitation(ORG, INVITE)).rejects.toThrow('Not found');
  });
});
