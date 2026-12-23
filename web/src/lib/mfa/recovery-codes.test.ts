import { describe, expect, it } from 'vitest';
import {
  RECOVERY_CODE_COUNT,
  hashRecoveryCode,
  newRecoveryCode,
  newRecoveryCodes,
  normalizeRecoveryCode,
} from './recovery-codes';

describe('recovery codes', () => {
  it('makes codes of two groups of five, without look-alikes', () => {
    for (let i = 0; i < 50; i++) {
      expect(newRecoveryCode()).toMatch(/^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
    }
  });

  it('makes a full set of different codes', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
  });

  it('reads a code however it is typed', () => {
    expect(normalizeRecoveryCode(' K7M2P - X9RT4 ')).toBe('k7m2px9rt4');
    expect(normalizeRecoveryCode('k7m2px9rt4')).toBe('k7m2px9rt4');
  });

  it('refuses what cannot be one of ours', () => {
    expect(normalizeRecoveryCode(undefined)).toBeNull();
    expect(normalizeRecoveryCode('k7m2p')).toBeNull();
    expect(normalizeRecoveryCode('k7m2p-x9rt0')).toBeNull();
    expect(normalizeRecoveryCode('k7m2p-x9rt4-a')).toBeNull();
  });

  it('stores the same hash for the same code typed differently', () => {
    const hash = hashRecoveryCode('k7m2p-x9rt4');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRecoveryCode('K7M2P X9RT4')).toBe(hash);
    expect(hashRecoveryCode('k7m2p-x9rt5')).not.toBe(hash);
    expect(() => hashRecoveryCode('nope')).toThrow();
  });
});
