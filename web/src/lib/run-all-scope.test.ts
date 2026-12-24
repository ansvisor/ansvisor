import { describe, expect, it } from 'vitest';
import { runAllScope } from './run-all-scope';

describe('runAllScope', () => {
  it('counts prompts, platforms by name and answers per location', () => {
    expect(
      runAllScope([
        { platforms: ['chatgpt-web', 'perplexity-web'], models: [], regions: ['US', 'TR'] },
        { platforms: ['chatgpt-web'], models: ['gpt-4o-mini'], regions: [] },
      ]),
    ).toEqual({
      prompts: 2,
      platforms: ['ChatGPT', 'Perplexity', 'gpt-4o-mini'],
      // 2 platforms × 2 locations, then 2 × one untargeted answer.
      answers: 6,
    });
  });

  it('is empty without prompts', () => {
    expect(runAllScope([])).toEqual({ prompts: 0, platforms: [], answers: 0 });
  });
});
