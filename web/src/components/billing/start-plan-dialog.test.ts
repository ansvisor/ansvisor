import { afterEach, describe, expect, it, vi } from 'vitest';
import { chargeToday, dollars, yearlySavingPercent } from './start-plan-dialog';

afterEach(() => vi.unstubAllEnvs());

describe('chargeToday', () => {
  it('takes half off a monthly first month to the cent, as Stripe charges it', () => {
    expect(chargeToday('starter', 'month')).toBe(24.5);
    expect(chargeToday('growth', 'month')).toBe(124.5);
  });

  it('charges the full price yearly, or monthly with the offer off', () => {
    expect(chargeToday('starter', 'year')).toBe(470);
    vi.stubEnv('NEXT_PUBLIC_FIRST_MONTH_OFFER', 'off');
    expect(chargeToday('starter', 'month')).toBe(49);
  });
});

describe('dollars', () => {
  it('shows whole dollars bare and anything else to the cent', () => {
    expect(dollars(49)).toBe('49');
    expect(dollars(24.5)).toBe('24.50');
    expect(dollars(2390)).toBe('2,390');
  });
});

describe('yearlySavingPercent', () => {
  it('says what a year saves on twelve months, in whole percent', () => {
    // 470 against 12 × 49 = 588; 2,390 against 12 × 249 = 2,988.
    expect(yearlySavingPercent('starter')).toBe(20);
    expect(yearlySavingPercent('growth')).toBe(20);
  });
});
