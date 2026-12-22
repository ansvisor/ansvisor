// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { amberHeat } from './heat-pill';

describe('amberHeat', () => {
  it('mixes more amber the closer a value is to the best', () => {
    const mix = (v: number | null, max: number) => amberHeat(v, max)?.backgroundColor;
    expect(mix(0, 80)).toBe('color-mix(in oklab, var(--color-amber-500) 12%, transparent)');
    expect(mix(40, 80)).toBe('color-mix(in oklab, var(--color-amber-500) 36%, transparent)');
    expect(mix(80, 80)).toBe('color-mix(in oklab, var(--color-amber-500) 60%, transparent)');
  });

  it('leaves a missing value, or a table with nothing, uncoloured', () => {
    expect(amberHeat(null, 80)).toBeUndefined();
    expect(amberHeat(0, 0)).toBeUndefined();
  });
});
