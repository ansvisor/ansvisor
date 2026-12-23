import { describe, expect, it } from 'vitest';
import { suggestionCountMax, suggestionListMax } from './suggestion-counts';

describe('suggestionListMax', () => {
  const plan = { trialEndsAt: null, noCardTrial: false };
  it('lists 50 on a plan that tracks up to 50 prompts, 100 on a larger one', () => {
    expect(suggestionListMax({ ...plan, planId: 'starter' })).toBe(50);
    expect(suggestionListMax({ ...plan, planId: 'growth' })).toBe(100);
  });

  it('lists 100 in a trial, whichever plan', () => {
    expect(suggestionListMax({ ...plan, planId: 'starter', noCardTrial: true })).toBe(100);
    expect(
      suggestionListMax({ ...plan, planId: 'starter', trialEndsAt: '2026-12-29T00:00:00Z' }),
    ).toBe(100);
  });
});

describe('suggestionCountMax', () => {
  const plan = { trialEndsAt: null, noCardTrial: false };
  it('lets Enterprise and plans without a limit pick 250', () => {
    expect(suggestionCountMax({ ...plan, planId: 'enterprise' })).toBe(250);
    expect(suggestionCountMax({ ...plan, planId: 'self_hosted' })).toBe(250);
  });

  it("keeps smaller plans and every trial at their list's size", () => {
    expect(suggestionCountMax({ ...plan, planId: 'growth' })).toBe(100);
    expect(suggestionCountMax({ ...plan, planId: 'starter' })).toBe(50);
    expect(suggestionCountMax({ ...plan, planId: 'enterprise', noCardTrial: true })).toBe(100);
    expect(
      suggestionCountMax({ ...plan, planId: 'enterprise', trialEndsAt: '2026-12-29T00:00:00Z' }),
    ).toBe(100);
  });
});
