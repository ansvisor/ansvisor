import { describe, expect, it } from 'vitest';
import { businessQuestionsRule, ruleStages } from './business-questions.js';

describe('businessQuestionsRule', () => {
  it('asks for half the prompts when the generator names no stage', () => {
    const rule = businessQuestionsRule();
    expect(rule).toContain('WHAT THE PERSON IS AFTER');
    expect(rule).toContain('at least half of the prompts');
    expect(rule).toContain('a listings or classifieds site');
  });

  it('holds back "which site" for listings sites alone', () => {
    const lines = businessQuestionsRule().split('\n');
    const about = lines.filter((l) => l.includes('which site to use'));
    expect(about).toHaveLength(1);
    expect(about[0]).toContain('a listings or classifieds site');
    // For software and services, choosing one is what people ask.
    expect(lines.find((l) => l.includes('software or an app'))).toContain('which tool to choose');
    expect(lines.find((l) => l.includes('a clinic'))).toContain('which provider to choose');
  });

  it('asks for prices in every kind, and for prompts that are not all alike', () => {
    for (const stages of [null, ['choose'], ['learn', 'compare', 'choose']]) {
      const rule = businessQuestionsRule({ stages });
      expect(rule).toContain('PRICE matters in every kind');
      expect(rule).toContain('NOT ALL ALIKE');
    }
  });

  it("keeps the examples' subjects out of other brands' prompts", () => {
    expect(businessQuestionsRule()).toContain('The examples show the form, not the subject');
    expect(businessQuestionsRule()).toContain("currency from the brand's own market");
  });

  it('gives each stage its share, and leaves Learn as it is', () => {
    const rule = businessQuestionsRule({ stages: ['learn', 'compare', 'choose'] });
    expect(rule).toContain('two of every three CHOOSE prompts');
    expect(rule).toContain('one of every three COMPARE prompts');
    expect(rule).toContain('LEARN prompts stay');
    const choose = businessQuestionsRule({ stages: ['choose'] });
    expect(choose).toContain('CHOOSE');
    expect(choose).not.toMatch(/COMPARE|LEARN/);
  });

  it('says nothing for Learn alone', () => {
    expect(businessQuestionsRule({ stages: ['learn'] })).toBe('');
  });
});

describe('ruleStages', () => {
  it('reads a pick of a stage', () => {
    expect(ruleStages(undefined)).toBeNull();
    expect(ruleStages('balanced')).toEqual(['learn', 'compare', 'choose']);
    expect(ruleStages('choose')).toEqual(['choose']);
  });
});
