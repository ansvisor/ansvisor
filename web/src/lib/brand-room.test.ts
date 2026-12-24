import { describe, expect, it } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';
import { brandRoom } from './brand-room';

const withBrands = (plan: Plan, maxBrands: number): Plan => ({
  ...plan,
  limits: { ...plan.limits, maxBrands },
});

describe('brandRoom', () => {
  it('has room below the limit, and none at it', () => {
    const starter = withBrands(PLANS.starter, 2);
    expect(brandRoom(starter, 1, true)).toEqual({ full: false });
    expect(brandRoom(starter, 2, true)).toEqual({
      full: true,
      max: 2,
      planName: PLANS.starter.name,
      upgrade: 'billing',
    });
  });

  it('offers Growth a brand added to its plan instead of an upgrade', () => {
    expect(brandRoom(withBrands(PLANS.growth, 4), 4, true)).toMatchObject({
      full: true,
      upgrade: 'add_on',
    });
  });

  it('is never full without a limit, and offers no way to more self-hosted', () => {
    expect(brandRoom(withBrands(PLANS.growth, -1), 500, true)).toEqual({ full: false });
    expect(brandRoom(withBrands(PLANS.starter, 1), 1, false)).toMatchObject({
      full: true,
      upgrade: null,
    });
  });
});
