import { describe, expect, it } from 'vitest';
import { businessQuestionsRule, ruleStages } from './business-questions.js';

describe('businessQuestionsRule', () => {
  it('asks for half the prompts when the generator names no stage', () => {
    const rule = businessQuestionsRule();
    expect(rule).toContain('WHAT THE PERSON IS AFTER');
    expect(rule).toContain('at least half of the prompts');
    expect(rule).toContain('a listings or classifieds site');
  });

  it('asks for the thing itself, not for the site to find it on', () => {
    expect(businessQuestionsRule()).toContain('Do not ask which website');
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
