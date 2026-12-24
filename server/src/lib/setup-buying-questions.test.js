import { describe, expect, it } from 'vitest';
import {
  buyingPromptsRule,
  buyingTopicsKeepRule,
  buyingTopicsRule,
  onlineStoreSignal,
  storeChoiceRule,
  MIN_STORE_CHOICE,
} from './setup-buying-questions.js';

/** An online store's setup asks buying questions (Lacoste setup, 1 Dec 2026). */

const brand = { brandName: 'Lacoste', langName: 'Turkish' };

describe('onlineStoreSignal', () => {
  it('is yes for a store, maybe while the type is unknown, nothing for another kind', () => {
    expect(onlineStoreSignal('ecommerce')).toBe('yes');
    expect(onlineStoreSignal(undefined)).toBe('maybe');
    expect(onlineStoreSignal(null)).toBe('maybe');
    expect(onlineStoreSignal('b2b')).toBeNull();
    expect(onlineStoreSignal('app')).toBeNull();
  });
});

describe("an online store's topics", () => {
  it('are a third the product categories it sells, short, generic and in its language', () => {
    const rule = buyingTopicsRule({ ...brand, store: 'yes' });
    expect(rule).toContain('"Lacoste" sells products online');
    expect(rule).toContain('at least a third of the topics must be PRODUCT CATEGORIES it sells');
    expect(rule).toContain('a category or product type of 1-3 words');
    expect(rule).toContain('never a question');
    // The buying questions are the category's prompts, not its name.
    for (const kind of ['best brands', 'comparisons', 'budget', 'originals', 'which model']) {
      expect(rule).toContain(kind);
    }
    expect(rule).toContain('never the name "Lacoste"');
    expect(rule).toContain('Write them in Turkish');
    expect(rule).not.toContain('ignore this rule');
  });

  it('are asked of the research when the type is unknown, if it finds a store', () => {
    const rule = buyingTopicsRule({ ...brand, store: 'maybe' });
    expect(rule).toContain('if your research shows "Lacoste" sells products online');
    expect(rule).toContain("If it doesn't sell online, ignore this rule.");
  });

  it('change nothing for another kind of site', () => {
    expect(buyingTopicsRule({ ...brand, store: null })).toBe('');
    expect(buyingTopicsRule({ ...brand, store: undefined })).toBe('');
    expect(buyingTopicsKeepRule(null)).toBe('');
  });

  it('are kept by the structuring step', () => {
    expect(buyingTopicsKeepRule('yes')).toContain('at least a third of the topics');
    expect(buyingTopicsKeepRule('yes')).toContain('never a buying question');
    expect(buyingTopicsKeepRule('maybe')).toContain('If the research says the brand sells');
  });
});

describe("an online store's prompts", () => {
  it('are at least 2 of 5 buying questions per topic, generic and in its language', () => {
    const rule = buyingPromptsRule(brand);
    expect(rule).toMatch(/^- This brand is an online store/);
    expect(rule).toContain("at least 2 of each topic's 5 prompts must be BUYING questions");
    for (const kind of ['best brands', ' vs ', 'budget', 'original or authentic', 'which model']) {
      expect(rule).toContain(kind);
    }
    expect(rule).toContain('never the name "Lacoste"');
    expect(rule).toContain('Turkish');
  });
});

describe('storeChoiceRule', () => {
  it('asks an online store for questions where the answer picks a store', () => {
    const rule = storeChoiceRule({ store: true, brandName: 'Acme' });
    expect(rule).toContain('WHERE SHOPPERS BUY');
    expect(rule).toContain(`At least ${MIN_STORE_CHOICE} suggestions`);
    expect(rule).toContain('original or warranted');
    expect(rule).toContain('never the name "Acme" nor another store\'s name');
  });

  it('asks nothing of a brand that is not an online store', () => {
    expect(storeChoiceRule({ store: false, brandName: 'Acme' })).toBe('');
  });
});
