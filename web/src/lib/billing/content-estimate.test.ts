// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { FAQ_PAGES_PER_CONTENT } from '@/lib/content-usage';
import { PLANS } from '@/config/plans';
import { FAQ_PAGES_PER_CONTENT as SERVER_FAQ_PAGES } from '../../../../server/src/config/faqs.js';
import { contentEstimate, packEstimate, packSize } from './content-estimate';

/** The packs as sold (00546): what each grants. */
const PACKS = [
  { multiplier: 5, opportunities: 50 },
  { multiplier: 10, opportunities: 100 },
  { multiplier: 20, opportunities: 200 },
];

describe('packEstimate', () => {
  it('says what each pack is enough for, from its grants', () => {
    expect(PACKS.map(packEstimate)).toEqual([
      { pages: 125, optimizations: 250, faqPages: 150 },
      { pages: 250, optimizations: 500, faqPages: 300 },
      { pages: 500, optimizations: 1000, faqPages: 600 },
    ]);
  });

  it('follows the grant when it changes', () => {
    expect(packEstimate({ multiplier: 3, opportunities: 10 })).toEqual({
      pages: 75,
      optimizations: 150,
      faqPages: 30,
    });
  });

  it('counts FAQ pages as the server charges them', () => {
    expect(FAQ_PAGES_PER_CONTENT).toBe(SERVER_FAQ_PAGES);
  });
});

describe('contentEstimate', () => {
  it('gives a plan and a pack with the same AI usage the same numbers', () => {
    const { starter, growth } = PLANS;
    const multiple = growth.limits.improveMonthlyBudgetUsd / starter.limits.improveMonthlyBudgetUsd;
    expect(contentEstimate(1)).toEqual({ pages: 25, optimizations: 50 });
    expect(contentEstimate(multiple)).toEqual({ pages: 125, optimizations: 250 });
  });
});

describe('packSize', () => {
  it('names the three packs, and no other', () => {
    expect(PACKS.map((p) => packSize(p.multiplier))).toEqual(['small', 'medium', 'large']);
    expect(packSize(7)).toBeNull();
  });
});
