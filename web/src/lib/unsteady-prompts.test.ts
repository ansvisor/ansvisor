import { describe, expect, it } from 'vitest';
import { parseUnsteadyPrompts, unsteadyByPrompt, unsteadyShares } from './unsteady-prompts';

const answer = [
  { prompt_id: 'a', platform: 'chatgpt', answers: 30, named: 15, answers_7: 7, named_7: 2 },
  { prompt_id: 'a', platform: 'gemini', answers: 30, named: 9, answers_7: 7, named_7: 0 },
  { prompt_id: 'b', platform: 'gemini', answers: 20, named: 8, answers_7: 5, named_7: 3 },
  { prompt_id: 7, platform: 'gemini' },
  null,
];

describe('parseUnsteadyPrompts', () => {
  it('lists the platforms of each prompt and drops what is not one', () => {
    const prompts = parseUnsteadyPrompts(answer)!;
    expect(Object.keys(prompts)).toEqual(['a', 'b']);
    expect(prompts.a.map((p) => p.platform)).toEqual(['chatgpt', 'gemini']);
    expect(prompts.b).toEqual([
      { platform: 'gemini', answers: 20, named: 8, answers7: 5, named7: 3 },
    ]);
  });

  it('is null for a brand the caller cannot see', () => {
    expect(parseUnsteadyPrompts(null)).toBeNull();
  });
});

describe('unsteadyByPrompt', () => {
  it('keeps only the prompts unsteady on the platform picked', () => {
    const prompts = parseUnsteadyPrompts(answer)!;
    expect([...unsteadyByPrompt(prompts).keys()]).toEqual(['a', 'b']);
    const chatgpt = unsteadyByPrompt(prompts, 'chatgpt');
    expect([...chatgpt.keys()]).toEqual(['a']);
    expect(chatgpt.get('a')).toHaveLength(1);
  });
});

describe('unsteadyShares', () => {
  it('adds the platforms up, the last 7 days apart from the 30', () => {
    const { a } = parseUnsteadyPrompts(answer)!;
    expect(unsteadyShares(a)).toEqual({ week: 2 / 14, month: 24 / 60 });
    expect(unsteadyShares([])).toEqual({ week: 0, month: 0 });
  });
});
