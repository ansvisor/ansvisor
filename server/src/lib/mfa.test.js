import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hasVerifiedTotp, needsMfaCode, tokenClaims } from './mfa.js';

const getUser = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { auth: { getUser: (t) => getUser(t) } } }));
vi.mock('../lib/logger.js', () => ({ default: { error: vi.fn(), warn: vi.fn() } }));

const { default: Middleware } = await import('../middleware/index.js');

function jwt(claims) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part(claims)}.sig`;
}

const VERIFIED = { factors: [{ factor_type: 'totp', status: 'verified' }] };

describe('tokenClaims', () => {
  it('reads the claims of a JWT', () => {
    expect(tokenClaims(jwt({ aal: 'aal2' }))).toEqual({ aal: 'aal2' });
  });

  it('answers null for anything that is not one', () => {
    expect(tokenClaims(undefined)).toBeNull();
    expect(tokenClaims('nodots')).toBeNull();
    expect(tokenClaims('a.%%%.c')).toBeNull();
  });
});

describe('hasVerifiedTotp', () => {
  it('counts only a verified authenticator', () => {
    expect(hasVerifiedTotp(VERIFIED)).toBe(true);
    expect(hasVerifiedTotp({ factors: [{ factor_type: 'totp', status: 'unverified' }] })).toBe(
      false,
    );
    expect(hasVerifiedTotp({ factors: [{ factor_type: 'phone', status: 'verified' }] })).toBe(
      false,
    );
    expect(hasVerifiedTotp({})).toBe(false);
    expect(hasVerifiedTotp(null)).toBe(false);
  });
});

describe('needsMfaCode', () => {
  it('asks for the code when an aal1 session has an authenticator', () => {
    expect(needsMfaCode(VERIFIED, jwt({ aal: 'aal1' }))).toBe(true);
  });

  it('lets an aal2 session through', () => {
    expect(needsMfaCode(VERIFIED, jwt({ aal: 'aal2' }))).toBe(false);
  });

  it('never asks a person without an authenticator', () => {
    expect(needsMfaCode({ factors: [] }, jwt({ aal: 'aal1' }))).toBe(false);
  });
});

describe('Middleware.decodeToken with two-factor', () => {
  function makeRes() {
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    return res;
  }

  async function run(token, user) {
    getUser.mockResolvedValue({ data: { user }, error: null });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = makeRes();
    const next = vi.fn();
    await Middleware.decodeToken(req, res, next);
    return { req, res, next };
  }

  beforeEach(() => getUser.mockReset());

  it('answers 401 mfa_required for an aal1 session with an authenticator', async () => {
    const { res, next } = await run(jwt({ aal: 'aal1' }), { id: 'u1', ...VERIFIED });
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'mfa_required' }));
  });

  it('lets an aal2 session through', async () => {
    const { req, next } = await run(jwt({ aal: 'aal2' }), { id: 'u1', ...VERIFIED });
    expect(next).toHaveBeenCalledOnce();
    expect(req.user.id).toBe('u1');
  });

  it('lets a person without an authenticator through', async () => {
    const { next } = await run(jwt({ aal: 'aal1' }), { id: 'u2', factors: [] });
    expect(next).toHaveBeenCalledOnce();
  });

  it('refuses the socket handshake of an aal1 session with an authenticator', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1', ...VERIFIED } }, error: null });
    const socket = { handshake: { auth: { token: jwt({ aal: 'aal1' }) } } };
    const next = vi.fn();
    await Middleware.decodeTokenForSocket(socket, next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
    expect(socket.user).toBeUndefined();
  });

  it('reads the socket token from the handshake auth, never from the address (#4040)', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u2', factors: [] } }, error: null });
    const token = jwt({ aal: 'aal1' });
    const socket = { handshake: { auth: { token } } };
    const next = vi.fn();
    await Middleware.decodeTokenForSocket(socket, next);
    expect(getUser).toHaveBeenCalledWith(token);
    expect(next).toHaveBeenCalledWith();
    expect(socket.user.id).toBe('u2');

    getUser.mockClear();
    for (const handshake of [
      { query: { authorization: token }, auth: {} },
      { auth: { token: { a: 1 } } },
    ]) {
      const refused = { handshake };
      const refusedNext = vi.fn();
      await Middleware.decodeTokenForSocket(refused, refusedNext);
      expect(refusedNext).toHaveBeenCalledWith(expect.any(Error));
      expect(refused.user).toBeUndefined();
    }
    expect(getUser).not.toHaveBeenCalled();
  });
});
