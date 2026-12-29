import { describe, expect, it } from 'vitest';
import { slotDiscount } from './slot-discount';

describe('slotDiscount', () => {
  it('gives nothing up to $1,000 a month', () => {
    expect(slotDiscount(0, 'month')).toMatchObject({ percentOff: 0, discountCents: 0 });
    expect(slotDiscount(100_000, 'month')).toMatchObject({ percentOff: 0, discountCents: 0 });
  });

  it('takes each step’s rate off only the part above it', () => {
    // $2,000: 2% of $1,000 = $20, 1%.
    expect(slotDiscount(200_000, 'month')).toMatchObject({ percentOff: 1, discountCents: 2_000 });
    // $7,000: $40 + $90 + $50 = $180, 2.571…%.
    expect(slotDiscount(700_000, 'month')).toMatchObject({
      percentOff: 2.57,
      discountCents: 17_990,
    });
  });

  it('rounds the rate down to two decimals', () => {
    // $1,500: $10 is 0.666…%.
    expect(slotDiscount(150_000, 'month')).toMatchObject({ percentOff: 0.66, discountCents: 990 });
  });

  it('never costs less for more', () => {
    let paid = 0;
    for (let cents = 0; cents <= 1_500_000; cents += 2_000) {
      const { listCents, discountCents } = slotDiscount(cents, 'month');
      expect(listCents - discountCents).toBeGreaterThanOrEqual(paid);
      paid = listCents - discountCents;
    }
  });

  it('reads a yearly price’s steps on a month', () => {
    expect(slotDiscount(2_000_000, 'year')).toMatchObject({
      percentOff: 1,
      discountCents: 20_000,
    });
    expect(slotDiscount(1_000_000, 'year').percentOff).toBe(0);
  });

  it('names the step reached and what is left to the next one', () => {
    expect(slotDiscount(150_000, 'month')).toMatchObject({
      step: { fromCents: 100_000, percent: 2 },
      next: { step: { fromCents: 300_000, percent: 3 }, remainingCents: 150_000 },
    });
    expect(slotDiscount(1_500_000, 'year').next).toEqual({
      step: { fromCents: 300_000, percent: 3 },
      remainingCents: 1_500_000,
    });
    expect(slotDiscount(600_000, 'month')).toMatchObject({
      step: { percent: 5 },
      next: null,
    });
  });
});
