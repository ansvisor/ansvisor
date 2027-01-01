// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Taking a person out of an account (00837): staff only, by their e-mail, in that account only. */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PERSON = '33333333-3333-4333-8333-333333333333';
const STAFF = '44444444-4444-4444-8444-444444444444';

const s = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  removed: true,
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
    from: () => {
      const eq: Record<string, unknown> = {};
      const b = {
        select: () => b,
        eq: (column: string, value: unknown) => ((eq[column] = value), b),
        maybeSingle: async () => ({
          data:
            eq.id === PERSON && eq.organization_id === ORG
              ? { id: PERSON, full_name: 'Ada' }
              : null,
          error: null,
        }),
      };
      return b;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      s.rpc(name, args);
      return { data: s.removed, error: null };
    },
  },
}));

const { removeAccountMember } = await import('./staff-members');

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  s.user = { id: STAFF, email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01' };
  s.removed = true;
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
