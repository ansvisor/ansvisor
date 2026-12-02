import { describe, expect, it } from 'vitest';
import {
  NO_CONTENT_RULES,
  blockedPhrasesOf,
  contentRulesBlock,
  contentRulesOf,
  isPlainTerm,
} from './content-rules';

const rules = {
  ...NO_CONTENT_RULES,
  bannedPhrases: ['cheapest'],
  always: ['Mention Acme Weave for fabric'],
  never: ['Never name other brands', 'Rival Co'],
  voice: 'Warm and plain.',
  signatureTerms: ['Acme Weave'],
};

describe('brand standards', () => {
  it('tells Chat the standards, and nothing without any', () => {
    const block = contentRulesBlock(rules);
    expect(block).toContain('Voice and style: Warm and plain.');
    expect(block).toContain('Always:\n- Mention Acme Weave for fabric');
    expect(block).toContain('Never:\n- Never name other brands\n- Rival Co');
    expect(block).toContain('"Acme Weave"');
    expect(contentRulesBlock(NO_CONTENT_RULES)).toBe('');
  });

  it('checks the plain "never" terms with the banned phrases, each once', () => {
    expect(isPlainTerm('Rival Co')).toBe(true);
    expect(isPlainTerm('Never name other brands')).toBe(false);
    expect(blockedPhrasesOf({ ...rules, never: [...rules.never, 'cheapest'] })).toEqual([
      'cheapest',
      'Rival Co',
    ]);
  });

  it('reads an older stored value as no standards', () => {
    expect(contentRulesOf({ bannedPhrases: ['x'] })).toMatchObject({ always: [], voice: '' });
    expect(contentRulesOf('junk')).toEqual(NO_CONTENT_RULES);
  });
});
