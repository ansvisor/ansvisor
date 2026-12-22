import { describe, expect, it } from 'vitest';
import { PLANS, applyNoCardTrial, noCardTrialScrapers } from './plans.js';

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

  it('lifts an extended trial to 50 prompts on the chosen plan’s platforms (00655)', () => {
    const extended = { ...trial, no_card_trial_extended_at: '2026-12-22T10:00:00Z' };
    const growth = applyNoCardTrial(PLANS.starter, { ...extended, no_card_trial_plan: 'growth' });
    expect(growth.trialExtended).toBe(true);
    expect(growth.limits.maxPrompts).toBe(50);
    expect(growth.limits.maxBrands).toBe(1);
    expect(growth.limits.maxPlatforms).toBe(5);
    expect(growth.limits.allowedScrapers).toEqual([
      'chatgpt-web',
      'gemini-web',
      'google-aio',
      'google-aimode',
      'copilot-web',
    ]);
    // Agents and the API stay withheld.
    expect(growth.limits.features).not.toContain('api_access');
    expect(growth.limits.features).not.toContain('ai_agent');

    const starter = applyNoCardTrial(PLANS.starter, { ...extended, no_card_trial_plan: 'starter' });
    expect(starter.limits.maxPrompts).toBe(50);
    expect(starter.limits.allowedScrapers).toEqual(['chatgpt-web', 'gemini-web']);
    expect(starter.limits.maxPlatforms).toBe(2);
  });

  it('gives the extension nothing once the trial is paid', () => {
    const paid = { subscription_status: 'active', trial_without_card: false };
    const plan = applyNoCardTrial(PLANS.growth, { ...paid, no_card_trial_extended_at: 'x' });
    expect(plan).toBe(PLANS.growth);
  });

  it('names the platforms of each kind of trial', () => {
    expect(noCardTrialScrapers({})).toBeNull();
    expect(noCardTrialScrapers({ no_card_trial_plan: 'growth' })).toHaveLength(3);
    expect(
      noCardTrialScrapers({ no_card_trial_plan: 'growth', no_card_trial_extended_at: 'x' }),
    ).toHaveLength(5);
    expect(noCardTrialScrapers({ no_card_trial_extended_at: 'x' })).toHaveLength(2);
  });

  it('leaves every other organization its plan', () => {
    expect(applyNoCardTrial(PLANS.starter, { subscription_status: 'active' })).toBe(PLANS.starter);
    expect(applyNoCardTrial(PLANS.growth, null)).toBe(PLANS.growth);
  });
});
