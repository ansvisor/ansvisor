import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { classifyVisibilityFall, samePromptRates } = await import('./metrics.js');

/** One platform's week against week, as ae_same_prompt_weeks returns it. */
const platform = (key, cur, prev) => ({
  key,
  cur_answers: 1000,
  prev_answers: 1000,
  cur_mentions: cur,
  prev_mentions: prev,
  cur_citations: 0,
  prev_citations: 0,
  cur_inv_position: 0,
  prev_inv_position: 0,
  cur_positions: 0,
  prev_positions: 0,
});

describe('samePromptRates', () => {
  it('adds the platforms up and scores each side over its own answers', () => {
    const same = samePromptRates({
      prompts: 40,
      platforms: [platform('chatgpt', 300, 400), platform('gemini', 100, 200)],
      competitors: [platform('c1', 500, 500)],
    });
    expect(same.prompts).toBe(40);
    // 0.6 of the mention rate: 400 of 2,000 now, 600 of 2,000 before.
    expect(same.brand).toEqual({ cur: 12, prev: 18 });
    expect(same.competitors.get('c1')).toEqual({ cur: 15, prev: 15 });
  });

  it('has nothing to compare when no prompt was asked in both weeks', () => {
    const same = samePromptRates({ prompts: 0, platforms: [], competitors: [] });
    const { prev: from, cur: to } = same.brand;
    expect(classifyVisibilityFall({ from, to, promptCount: same.prompts })).toBeNull();
    expect(samePromptRates(null).prompts).toBe(0);
  });
});
