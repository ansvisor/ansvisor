import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashRecoveryCode } from '@/lib/mfa/recovery-codes';

/**
 * Two-factor (00679, #3482): the actions act on the signed-in person alone,
 * only from a session that entered its code where it matters, and a
 * recovery code works once.
 */

function jwt(claims: object): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part(claims)}.sig`;
}

const FACTOR = { id: 'f1', status: 'verified', factor_type: 'totp', created_at: '2026-12-23' };

let user: { id: string; factors: (typeof FACTOR)[] } | null;
let aal: 'aal1' | 'aal2';
let requireMfa: boolean;
let unusedMatches: boolean;
const calls: string[] = [];
const deleteFactor = vi.fn(async (args: { id: string; userId: string }) => {
  calls.push(`deleteFactor ${args.id} ${args.userId}`);
  return { error: null };
});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({ data: { user } }),
      getSession: async () => ({ data: { session: { access_token: jwt({ aal }) } } }),
    },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let op = 'select';
      const filters: string[] = [];
      const chain: Record<string, unknown> = {};
      Object.assign(chain, {
        select: () => chain,
        delete: () => ((op = 'delete'), chain),
        insert: (rows: { user_id: string; code_hash: string }[]) => {
          calls.push(`insert ${table} ${rows.length} ${rows[0]?.user_id}`);
          return Promise.resolve({ error: null });
        },
        update: () => ((op = 'update'), chain),
        eq: (col: string, val: string) => (filters.push(`${col}=${val}`), chain),
        is: () => chain,
        maybeSingle: async () => ({
          data: { organizations: { require_mfa: requireMfa } },
          error: null,
        }),
        then: (resolve: (v: unknown) => void) => {
          if (op === 'delete') calls.push(`delete ${table} ${filters.join(' ')}`);
          if (op === 'update') {
            calls.push(`update ${table} ${filters.join(' ')}`);
            return resolve({ data: unusedMatches ? [{ id: 'c1' }] : [], error: null });
          }
          return resolve({ count: 7, error: null });
        },
      });
      return chain;
    },
    auth: { admin: { mfa: { deleteFactor } } },
  },
}));

const { createRecoveryCodes, getTwoFactorStatus, redeemRecoveryCode, turnOffTwoFactor } =
  await import('./two-factor');

beforeEach(() => {
  user = { id: 'u1', factors: [FACTOR] };
  aal = 'aal2';
  requireMfa = false;
  unusedMatches = true;
  calls.length = 0;
  deleteFactor.mockClear();
});

describe('getTwoFactorStatus', () => {
  it("reports the person's authenticator and codes", async () => {
    expect(await getTwoFactorStatus()).toEqual({
      enabled: true,
      addedAt: '2026-12-23',
      codesLeft: 7,
      codesTotal: 10,
      required: false,
    });
  });

  it('answers null when signed out', async () => {
    user = null;
    expect(await getTwoFactorStatus()).toBeNull();
  });
});

describe('createRecoveryCodes', () => {
  it('replaces the codes of the signed-in person from an aal2 session', async () => {
    const result = await createRecoveryCodes();
    expect(result.ok && result.codes).toHaveLength(10);
    expect(calls).toEqual([
      'delete mfa_recovery_codes user_id=u1',
      'insert mfa_recovery_codes 10 u1',
    ]);
  });

  it('refuses a session that has not entered its code', async () => {
    aal = 'aal1';
    expect(await createRecoveryCodes()).toEqual({ ok: false, reason: 'code_needed' });
    expect(calls).toEqual([]);
  });

  it('refuses a person without an authenticator', async () => {
    user = { id: 'u1', factors: [] };
    expect(await createRecoveryCodes()).toEqual({ ok: false, reason: 'no_factor' });
  });
});

describe('turnOffTwoFactor', () => {
  it('removes the authenticator and codes from an aal2 session', async () => {
    expect(await turnOffTwoFactor()).toEqual({ ok: true });
    expect(calls).toEqual(['deleteFactor f1 u1', 'delete mfa_recovery_codes user_id=u1']);
  });

  it('refuses an aal1 session', async () => {
    aal = 'aal1';
    expect(await turnOffTwoFactor()).toEqual({ ok: false, reason: 'code_needed' });
    expect(deleteFactor).not.toHaveBeenCalled();
  });

  it('refuses while the workspace requires two-factor', async () => {
    requireMfa = true;
    expect(await turnOffTwoFactor()).toEqual({ ok: false, reason: 'required' });
    expect(deleteFactor).not.toHaveBeenCalled();
  });
});

describe('redeemRecoveryCode', () => {
  it('uses up an unused code and removes the authenticator', async () => {
    aal = 'aal1';
    expect(await redeemRecoveryCode('K7M2P-X9RT4')).toEqual({ ok: true });
    expect(calls[0]).toBe(
      `update mfa_recovery_codes user_id=u1 code_hash=${hashRecoveryCode('k7m2px9rt4')}`,
    );
    expect(deleteFactor).toHaveBeenCalledWith({ id: 'f1', userId: 'u1' });
  });

  it('changes nothing for a wrong or used code', async () => {
    aal = 'aal1';
    unusedMatches = false;
    expect(await redeemRecoveryCode('k7m2p-x9rt4')).toEqual({ ok: false, reason: 'invalid' });
    expect(deleteFactor).not.toHaveBeenCalled();
  });

  it('refuses what cannot be a code without asking the database', async () => {
    expect(await redeemRecoveryCode('hello')).toEqual({ ok: false, reason: 'invalid' });
    expect(calls).toEqual([]);
  });
});
