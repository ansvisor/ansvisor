import { describe, expect, it } from 'vitest';
import { hasVerifiedTotp, isAal2, needsMfaCode, openWhilePending, sessionClaims } from './gate';

function jwt(claims: object): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part(claims)}.sig`;
}

const VERIFIED = { factors: [{ factor_type: 'totp', status: 'verified' }] };

describe('sessionClaims', () => {
  it('reads a base64url JWT payload', () => {
    expect(sessionClaims(jwt({ aal: 'aal2', sub: 'ü-ß' }))).toEqual({ aal: 'aal2', sub: 'ü-ß' });
  });

  it('answers null for anything that is not a JWT', () => {
    expect(sessionClaims(null)).toBeNull();
    expect(sessionClaims('')).toBeNull();
    expect(sessionClaims('nodots')).toBeNull();
    expect(sessionClaims('a.%%%.c')).toBeNull();
  });
});

describe('hasVerifiedTotp', () => {
  it('counts only a verified authenticator app', () => {
    expect(hasVerifiedTotp(VERIFIED)).toBe(true);
    expect(hasVerifiedTotp({ factors: [{ factor_type: 'totp', status: 'unverified' }] })).toBe(
      false,
    );
    expect(hasVerifiedTotp({ factors: [{ factor_type: 'phone', status: 'verified' }] })).toBe(
      false,
    );
    expect(hasVerifiedTotp({ factors: null })).toBe(false);
    expect(hasVerifiedTotp(null)).toBe(false);
  });
});

describe('needsMfaCode', () => {
  it('asks an aal1 session of a person with an authenticator for the code', () => {
    expect(needsMfaCode(VERIFIED, { aal: 'aal1' })).toBe(true);
    expect(needsMfaCode(VERIFIED, null)).toBe(true);
  });

  it('lets an aal2 session through', () => {
    expect(isAal2({ aal: 'aal2' })).toBe(true);
    expect(needsMfaCode(VERIFIED, { aal: 'aal2' })).toBe(false);
  });

  it('never asks a person without an authenticator', () => {
    expect(needsMfaCode({ factors: [] }, { aal: 'aal1' })).toBe(false);
  });
});

describe('openWhilePending', () => {
  it('keeps the code page, signing in and out, and shared pages open', () => {
    for (const p of ['/two-factor', '/auth/sign-out', '/sign-in', '/reset-password', '/share/x']) {
      expect(openWhilePending(p)).toBe(true);
    }
  });

  it('closes the rest of the app, also look-alike paths', () => {
    for (const p of ['/dashboard', '/onboarding', '/two-factorx', '/sign-inx', '/']) {
      expect(openWhilePending(p)).toBe(false);
    }
  });
});
