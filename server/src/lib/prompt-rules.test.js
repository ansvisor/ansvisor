import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The brand's rules for prompt suggestions (00764): read, written into instructions, checked. */

let answer;
const generateObject = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
vi.mock('ai', () => ({ generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./logger.js', () => ({ logger: { warn }, default: { warn } }));
vi.mock('./retry.js', () => ({ withRetry: (run) => run() }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => {
          if (answer instanceof Error) throw answer;
          return answer;
        },
      };
      return chain;
    },
  },
}));

const { keepByPromptRules, promptRulesSection, readPromptRules } =
  await import('./prompt-rules.js');

beforeEach(() => {
  warn.mockReset();
  generateObject.mockReset();
});

describe('readPromptRules', () => {
  it('reads the brand’s rules, and none before 00764, quietly', async () => {
    answer = { data: { prompt_rules: [' Only buying questions '] }, error: null };
    expect(await readPromptRules('b1')).toEqual(['Only buying questions']);
    answer = {
      data: null,
      error: { code: '42703', message: 'column brands.prompt_rules does not exist' },
    };
    expect(await readPromptRules('b1')).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    answer = new Error('socket');
    expect(await readPromptRules('b1')).toEqual([]);
    expect(await readPromptRules(null)).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('promptRulesSection', () => {
  it('adds nothing without rules, and each rule on its line with some', () => {
    expect(promptRulesSection([])).toBe('');
    expect(promptRulesSection(undefined)).toBe('');
    const section = promptRulesSection(['Keep them short', 'Name the city']);
    expect(section).toContain('\n- Keep them short\n- Name the city');
    expect(section).toContain('never change how many prompts');
  });
});

describe('keepByPromptRules', () => {
  const items = ['a', 'b', 'c'].map((q) => ({ q }));
  const textOf = (item) => item.q;

  it('asks no model without rules', async () => {
    expect(await keepByPromptRules(items, [], { textOf })).toBe(items);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('leaves out the ones that break a rule, in order', async () => {
    generateObject.mockResolvedValue({ object: { breaking: [2, 9] } });
    expect(await keepByPromptRules(items, ['No rentals'], { textOf })).toEqual([
      { q: 'a' },
      { q: 'c' },
    ]);
    expect(generateObject.mock.calls[0][0].prompt).toBe('1. a\n2. b\n3. c');
    expect(generateObject.mock.calls[0][0].system).toContain('- No rentals');
  });

  it('keeps them all when the check fails', async () => {
    generateObject.mockRejectedValue(new Error('down'));
    expect(await keepByPromptRules(items, ['No rentals'], { textOf })).toEqual(items);
    expect(warn).toHaveBeenCalledOnce();
  });
});
