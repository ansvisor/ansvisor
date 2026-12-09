import { describe, expect, it } from 'vitest';
import { CUSTOM_PLAN_STARTING_PRICE, NO_CARD_TRIAL, PLANS } from '@/config/plans';
import { SLOT_PLATFORMS } from '@/config/tracking-slots';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { PUBLIC_PLANS_VERSION, publicPlanFacts } from './public-plans';

describe('publicPlanFacts', () => {
  const facts = publicPlanFacts({});

  it('gives each plan’s price, brands and prompt locations from config/plans.ts', () => {
    expect(facts.version).toBe(PUBLIC_PLANS_VERSION);
    expect(facts.order).toEqual(['starter', 'growth', 'enterprise']);
    for (const id of ['starter', 'growth'] as const) {
      expect(facts.plans[id]).toMatchObject({
        name: PLANS[id].name,
        priceMonthly: PLANS[id].pricing!.monthly,
        priceAnnual: PLANS[id].pricing!.annual,
        priceFrom: false,
        byContract: false,
        brands: PLANS[id].limits.maxBrands,
        promptLocations: PLANS[id].limits.maxPrompts,
      });
    }
    expect(facts.plans.enterprise).toMatchObject({
      priceMonthly: CUSTOM_PLAN_STARTING_PRICE,
      priceFrom: true,
      priceAnnual: null,
      byContract: true,
      promptLocations: PLANS.enterprise.limits.maxPrompts,
    });
    expect(facts.priceFrom).toBe(PLANS.starter.pricing!.monthly);
  });

  it('names each plan’s engines, as many as the plan tracks', () => {
    expect(facts.plans.starter.engines).toEqual(['ChatGPT', 'Gemini']);
    expect(facts.plans.growth.engines).toEqual([
      'ChatGPT',
      'Gemini',
      'Google AI Overviews',
      'Google AI Mode',
      'Bing AI Mode',
    ]);
    for (const id of ['starter', 'growth'] as const) {
      expect(facts.plans[id].engineCount).toBe(PLANS[id].limits.maxPlatforms);
    }
  });

  it('gives the free trial’s terms', () => {
    expect(facts.trial).toEqual({
      days: TRIAL_DAYS,
      withoutCard: NO_CARD_TRIAL.enabled,
      plan: NO_CARD_TRIAL.startPlan,
      promptLocations: NO_CARD_TRIAL.maxPrompts,
      brands: NO_CARD_TRIAL.maxBrands,
      engines: ['ChatGPT', 'Gemini', 'Google AI Overviews'],
      engineCount: 3,
    });
  });

  it('follows NO_CARD_TRIAL=on|off and the first-month offer’s switch', () => {
    expect(publicPlanFacts({ NO_CARD_TRIAL: 'off' }).trial.withoutCard).toBe(false);
    expect(publicPlanFacts({ NO_CARD_TRIAL: 'on' }).trial.withoutCard).toBe(true);
    const before = process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER;
    try {
      process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER = 'off';
      expect(publicPlanFacts({}).firstMonthPercentOff).toBeNull();
      delete process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER;
      expect(publicPlanFacts({}).firstMonthPercentOff).toBe(50);
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER;
      else process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER = before;
    }
  });

  it('counts every engine a workspace can track, and the answer engines apart from ads', () => {
    expect(facts.enginesAvailableCount).toBe(SLOT_PLATFORMS.length);
    expect(facts.adEngines).toEqual(['ChatGPT with ads']);
    expect(facts.answerEnginesCount).toBe(SLOT_PLATFORMS.length - 1);
    expect(facts.answerEngines).not.toContain('ChatGPT with ads');
    expect(facts.slots.unit).toBe(100);
    expect(facts.slots.prices[0]).toEqual({ engine: 'ChatGPT', usdPerMonth: 15 });
  });

  it('gives nothing the pricing page doesn’t: no AI budgets, daily cap or Stripe ids', () => {
    const text = JSON.stringify(facts);
    for (const word of ['Budget', 'budget', 'dailyCap', 'stripe', 'price_', 'Scrapers']) {
      expect(text).not.toContain(word);
    }
  });
});
