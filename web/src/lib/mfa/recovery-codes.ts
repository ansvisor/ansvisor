import { createHash, randomInt } from 'node:crypto';

/**
 * Two-factor recovery codes (00679): ten one-time codes a person saves when
 * they turn two-factor on, for signing in without their phone. Each is two
 * groups of five characters (about 49 bits), from an alphabet without the
 * look-alikes 0/o, 1/l/i. Only the SHA-256 of a code is stored.
 */

export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const GROUP = 5;

/** One new code, e.g. `k7m2p-x9rt4`. */
export function newRecoveryCode(): string {
  let code = '';
  for (let i = 0; i < GROUP * 2; i++) {
    if (i === GROUP) code += '-';
    code += ALPHABET[randomInt(ALPHABET.length)];
  }
  return code;
}

/** A full set of new codes, all different. */
export function newRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(newRecoveryCode());
  return [...codes];
}

/**
 * A code as typed, made comparable: lower case, without spaces or dashes.
 * Null when it can't be one of ours.
 */
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const code = input.toLowerCase().replace(/[\s-]/g, '');
  if (code.length !== GROUP * 2) return null;
  for (const ch of code) if (!ALPHABET.includes(ch)) return null;
  return code;
}

/** What is stored for a code: the SHA-256 (hex) of its normalized form. */
export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) throw new Error('Not a recovery code');
  return createHash('sha256').update(normalized).digest('hex');
}
