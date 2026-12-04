import { describe, expect, it } from 'vitest';
import { PLANS, applyNoCardTrial } from './plans.js';

describe('applyNoCardTrial', () => {
  const trial = { subscription_status: 'trialing', trial_without_card: true };

  it('caps prompts and brands and withholds agents and the API while it runs', () => {
    const plan = applyNoCardTrial(PLANS.starter, trial);
    expect(plan.noCardTrial).toBe(true);
    expect(plan.limits.maxPrompts).toBe(25);
    expect(plan.limits.maxBrands).toBe(1);
    expect(plan.limits.features).not.toContain('api_access');
    expect(plan.limits.features).not.toContain('ai_agent');
  });

  it('adds Google AI Overviews to a trial started from Growth', () => {
    const plan = applyNoCardTrial(PLANS.starter, { ...trial, no_card_trial_plan: 'growth' });
    expect(plan.limits.allowedScrapers).toEqual(['chatgpt-web', 'gemini-web', 'google-aio']);
    expect(plan.limits.maxPlatforms).toBe(3);
  });

  it('keeps the trial limits when a $0 invoice left it reading active', () => {
    const plan = applyNoCardTrial(PLANS.starter, { ...trial, subscription_status: 'active' });
    expect(plan.limits.maxPrompts).toBe(25);
  });

  it('leaves every other organization its plan', () => {
    expect(applyNoCardTrial(PLANS.starter, { subscription_status: 'active' })).toBe(PLANS.starter);
    expect(applyNoCardTrial(PLANS.growth, null)).toBe(PLANS.growth);
  });
});
