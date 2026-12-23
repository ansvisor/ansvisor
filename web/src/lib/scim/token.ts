import { createHash, randomBytes } from 'node:crypto';

/**
 * A workspace's SCIM token (00674, #3483): `scim_` and 32 random bytes. The
 * database keeps only its SHA-256 (hex, of the whole token) and its last
 * four characters; the token itself is shown once, to the Admin who made it.
 * The SCIM endpoints (part 6) find the workspace by the same hash.
 */
export const SCIM_TOKEN_PREFIX = 'scim_';

export function hashScimToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateScimToken(): { token: string; hash: string; lastFour: string } {
  const token = `${SCIM_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { token, hash: hashScimToken(token), lastFour: token.slice(-4) };
}
