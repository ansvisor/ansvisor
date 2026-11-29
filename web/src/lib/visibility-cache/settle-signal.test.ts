import { describe, expect, it } from 'vitest';
import { settledBySignal, signalSettles, withSettleSignal } from './settle-signal';

/** The server's word that a brand's rollups are refreshed for its latest stamp (settle-signal.ts). */

const signal = { brandId: 'b1', completedAt: '2026-11-29T11:59:00.000Z' };
const version = { completedAt: '2026-11-29T11:59:00+00:00', resultAt: '2026-11-29T11:58:00Z' };

describe('signalSettles', () => {
  it('holds for the brand’s latest stamp with no answer after it', () => {
    expect(signalSettles(signal, 'b1', version)).toBe(true);
    expect(signalSettles(signal, 'b1', { ...version, resultAt: null })).toBe(true);
    expect(signalSettles(signal, 'b1', { ...version, resultAt: signal.completedAt })).toBe(true);
  });

  it('does not hold for another brand, a later stamp, or an answer after the stamp', () => {
    expect(signalSettles(null, 'b1', version)).toBe(false);
    expect(signalSettles(signal, 'b2', version)).toBe(false);
    expect(signalSettles(signal, 'b1', { ...version, completedAt: '2026-11-29T12:10:00Z' })).toBe(
      false,
    );
    expect(signalSettles(signal, 'b1', { ...version, completedAt: null })).toBe(false);
    expect(signalSettles(signal, 'b1', { ...version, resultAt: '2026-11-29T11:59:00.001Z' })).toBe(
      false,
    );
    expect(signalSettles({ ...signal, completedAt: 'soon' }, 'b1', version)).toBe(false);
  });
});

describe('settledBySignal', () => {
  it('reads the signal in scope only', async () => {
    expect(settledBySignal('b1', version)).toBe(false);
    await withSettleSignal(signal, async () => {
      expect(settledBySignal('b1', version)).toBe(true);
    });
    expect(settledBySignal('b1', version)).toBe(false);
  });
});
