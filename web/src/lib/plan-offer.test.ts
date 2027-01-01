// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  NO_OFFER,
  boughtOfferOf,
  offers,
  parseDeal,
  parseOffer,
  planOfferOf,
  withoutSimulation,
  type PlanDeal,
} from './plan-offer';

const deal: PlanDeal = {
  name: 'Example 2,500',
  monthlyUsd: 1992,
  yearlyUsd: null,
  prompts: 2500,
  brands: 1,
  platforms: ['chatgpt-web', 'gemini-web'],
};

describe('a deal', () => {
  it('is taken whole or not at all', () => {
    expect(parseDeal(deal)).toEqual(deal);
    for (const wrong of [
      { name: ' ' },
      { monthlyUsd: null },
      { monthlyUsd: 0 },
      { monthlyUsd: 10.005 },
      { monthlyUsd: '1992' },
      { prompts: 0 },
      { prompts: 2.5 },
      { brands: -1 },
      { platforms: [] },
      { platforms: ['no-such-platform'] },
    ]) {
      expect(parseDeal({ ...deal, ...wrong }), JSON.stringify(wrong)).toBeNull();
    }
  });
});

describe('a deal’s simulated prompts', () => {
  it('may be missing, as on a deal saved before, and 0 is not missing', () => {
    expect(parseDeal(deal)).not.toHaveProperty('simulatedPrompts');
    expect(parseDeal({ ...deal, simulatedPrompts: null })).toEqual(deal);
    for (const simulatedPrompts of [0, 1, 250])
      expect(parseDeal({ ...deal, simulatedPrompts })).toEqual({ ...deal, simulatedPrompts });
    for (const simulatedPrompts of [-1, 2.5, '5', NaN, 100_001])
      expect(parseDeal({ ...deal, simulatedPrompts })).toBeNull();
  });

  it('are left out of what is shown while simulation is off', () => {
    const offer = { plans: [], deal: { ...deal, simulatedPrompts: 40 }, startTracking: true };
    expect(withoutSimulation(offer).deal?.simulatedPrompts).toBeUndefined();
    expect(withoutSimulation(offer).deal).toMatchObject({ name: deal.name, prompts: 2500 });
    expect(withoutSimulation(null)).toBeNull();
  });
});

describe('an offer', () => {
  it('takes only plans that may be offered', () => {
    expect(parseOffer({ plans: ['growth', 'starter'], deal: null, startTracking: true })).toEqual({
      plans: ['starter', 'growth'],
      deal: null,
      startTracking: true,
    });
    expect(parseOffer({ plans: ['enterprise'], deal: null, startTracking: true })).toBeNull();
    expect(
      parseOffer({ plans: [], deal: { ...deal, prompts: 0 }, startTracking: true }),
    ).toBeNull();
  });

  it('sells what it names, at the periods it has a price for', () => {
    const offer = { plans: ['growth' as const], deal, startTracking: true };
    expect(offers(offer, 'growth', 'year')).toBe(true);
    expect(offers(offer, 'starter', 'month')).toBe(false);
    expect(offers(offer, 'deal', 'month')).toBe(true);
    expect(offers(offer, 'deal', 'year')).toBe(false);
    expect(offers(NO_OFFER, 'deal', 'month')).toBe(false);
  });

  it('shows a handed-over account no plan until staff set one, and others every plan', () => {
    expect(planOfferOf(null)).toBeNull();
    expect(planOfferOf({ maxPrompts: 10 })).toBeNull();
    expect(planOfferOf({ handOver: { access: 'trial' } })).toEqual(NO_OFFER);
    expect(planOfferOf({ trial: {} })).toEqual(NO_OFFER);
    // One that can't be read never opens the public plans.
    expect(planOfferOf({ offer: 'broken' })).toEqual(NO_OFFER);
  });

  it('remembers what was bought from it', () => {
    expect(boughtOfferOf({ bought: { subscription: 'sub1', name: 'Example' } })).toEqual({
      subscription: 'sub1',
      name: 'Example',
    });
    expect(boughtOfferOf({ bought: {} })).toBeNull();
    expect(boughtOfferOf(null)).toBeNull();
  });
});
