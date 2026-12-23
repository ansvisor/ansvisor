// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SCIM_TOKEN_PREFIX, generateScimToken, hashScimToken } from './token';

/** A workspace's SCIM token (00674): shown once, kept as its SHA-256 and last four characters. */
describe('generateScimToken', () => {
  it('makes a scim_ token of 32 random bytes, with its hash and last four', () => {
    const { token, hash, lastFour } = generateScimToken();
    expect(token.startsWith(SCIM_TOKEN_PREFIX)).toBe(true);
    // 32 bytes in base64url: 43 characters.
    expect(token).toMatch(/^scim_[A-Za-z0-9_-]{43}$/);
    expect(hash).toBe(createHash('sha256').update(token).digest('hex'));
    // The database's check (00674).
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(lastFour).toBe(token.slice(-4));
  });

  it('never makes the same token twice', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateScimToken().token));
    expect(tokens.size).toBe(50);
  });

  it('hashes a token the same way every time', () => {
    expect(hashScimToken('scim_abc')).toBe(hashScimToken('scim_abc'));
    expect(hashScimToken('scim_abc')).not.toBe(hashScimToken('scim_abd'));
  });
});
