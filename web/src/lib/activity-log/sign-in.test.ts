// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sign-ins in the activity log (#3891): one row per new session, after the
 * page is sent, with how it signed in and nothing of the token.
 */

const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<unknown>)[] }));
vi.mock('next/server', () => ({
  after: (task: () => Promise<unknown>) => void later.tasks.push(task),
}));

const inserted: Record<string, unknown>[] = [];
const filters: [string, unknown][] = [];
let existing: { data: unknown[] | null; error: { message: string } | null };
let insertError: { code?: string; message: string } | null;
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => (filters.push([column, value]), query),
        limit: async () => existing,
        insert: async (row: Record<string, unknown>) => (
          inserted.push(row),
          { error: insertError }
        ),
      };
      return query;
    },
  },
}));

const { SIGN_IN_LOGGED_WITHIN_MS, logSignInOnce, sessionToken, signInOf } =
  await import('./sign-in');

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '33333333-3333-4333-8333-333333333333';
const SESSION = '66666666-6666-4666-8666-666666666666';
const seconds = (ago = 0) => Math.floor((Date.now() - ago) / 1000);
const token = (claims: Record<string, unknown>) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const session = (method = 'password', ago = 0) =>
  token({ session_id: SESSION, amr: [{ method, timestamp: seconds(ago) }] });
const run = async () => {
  await Promise.all(later.tasks.splice(0).map((task) => task()));
};

beforeEach(() => {
  later.tasks.length = 0;
  inserted.length = 0;
  filters.length = 0;
  existing = { data: [], error: null };
  insertError = null;
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('signInOf', () => {
  it.each([
    ['sso/saml', 'sso'],
    ['password', 'password'],
    ['oauth', 'social'],
    ['otp', 'link'],
    ['something_new', null],
  ])('reads %s as %s', (method, expected) => {
    expect(signInOf(session(method))).toEqual({
      sessionId: SESSION,
      method: expected,
      twoFactor: false,
    });
  });

  it('names the sign-in, not its two-factor code, whatever their order', () => {
    const at = seconds();
    for (const amr of [
      [
        { method: 'totp', timestamp: at },
        { method: 'password', timestamp: at - 60 },
      ],
      [
        { method: 'password', timestamp: at - 60 },
        { method: 'totp', timestamp: at },
      ],
    ]) {
      expect(signInOf(token({ session_id: SESSION, amr }))).toEqual({
        sessionId: SESSION,
        method: 'password',
        twoFactor: true,
      });
    }
  });

  it('leaves an older session and a token that says nothing', () => {
    expect(signInOf(session('password', SIGN_IN_LOGGED_WITHIN_MS + 5000))).toBeNull();
    for (const bad of [null, '', 'x', token({}), token({ session_id: SESSION, amr: [] })]) {
      expect(signInOf(bad)).toBeNull();
    }
  });
});

describe('sessionToken', () => {
  it('reads the cookie’s token, and is null rather than an error', async () => {
    const auth = (getSession: () => Promise<{ data: { session: null } }>) => ({
      auth: { getSession },
    });
    expect(
      await sessionToken({
        auth: { getSession: async () => ({ data: { session: { access_token: 'x' } } }) },
      }),
    ).toBe('x');
    expect(await sessionToken(auth(async () => ({ data: { session: null } })))).toBeNull();
    expect(await sessionToken(auth(() => Promise.reject(new Error('no'))))).toBeNull();
  });
});

describe('logSignInOnce', () => {
  let address: string | null = null;
  const log = (accessToken: string | null = session('sso/saml')) =>
    logSignInOnce({ organizationId: ORG, userId: USER, accessToken, address });

  it('writes one row after the page, by the session', async () => {
    log();
    expect(inserted).toEqual([]);
    await run();
    expect(inserted).toEqual([
      {
        organization_id: ORG,
        brand_id: null,
        actor_id: USER,
        action: 'sign_in.signed_in',
        target_type: 'session',
        target_id: SESSION,
        details: { method: 'sso' },
      },
    ]);
    expect(filters).toContainEqual(['organization_id', ORG]);
  });

  it('keeps where the page was opened from', async () => {
    address = '203.0.113.9';
    log();
    await run();
    address = null;
    expect(inserted).toEqual([expect.objectContaining({ ip_address: '203.0.113.9' })]);
  });

  it('writes nothing for a session already in the log, or an old one', async () => {
    existing = { data: [{ id: 'r' }], error: null };
    log();
    log(session('password', SIGN_IN_LOGGED_WITHIN_MS + 5000));
    await run();
    expect(inserted).toEqual([]);
  });

  it('is quiet when another page wrote it first', async () => {
    insertError = { code: '23505', message: 'duplicate key' };
    log();
    await run();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('never throws when the log cannot be read', async () => {
    existing = { data: null, error: { message: 'down' } };
    log();
    await expect(run()).resolves.toBeUndefined();
    expect(inserted).toEqual([]);
  });
});

describe('00714', () => {
  it('keeps one sign-in a session, and changes no row or rule', () => {
    const sql = readFileSync(
      join(process.cwd(), '../supabase/migrations/00714_activity_log_sign_ins.sql'),
      'utf8',
    )
      .replace(/--[^\n]*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    expect(sql).toBe(
      "create unique index if not exists workspace_activity_log_sign_in_session_idx on public.workspace_activity_log (target_id) where action = 'sign_in.signed_in';",
    );
  });
});
