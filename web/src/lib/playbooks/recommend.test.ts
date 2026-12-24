import { describe, expect, it } from 'vitest';
import { PLAYBOOKS } from './definitions';
import { MIN_PROMPTS_WITH_INTENT, OPTION_INTENTS, recommendOption } from './recommend';

const prompts = (...rows: [string | null, number | null][]) =>
  rows.map(([intent, volume]) => ({ intent, volume }));

describe('recommendOption', () => {
  it('gives every option the questions it answers', () => {
    for (const pb of Object.values(PLAYBOOKS))
      for (const o of pb.options) expect(OPTION_INTENTS[o.key]?.length, o.key).toBeGreaterThan(0);
  });

  it('picks the option with the biggest share of the AI searches, with that share', () => {
    const rec = recommendOption(
      'ecommerce',
      prompts(
        ['comparison', 300],
        ['vs-review', 100],
        ['best-top', 200],
        ['how-to', 100],
        ['what-is', 100],
        ['recommendation', null],
      ),
    );
    // Comparing: 400 of 801.
    expect(rec.option).toBe('rival');
    expect(rec.share).toBeCloseTo(400 / 801);
  });

  it('reads the options of the brand’s own type', () => {
    const demand = prompts(
      ['how-to', 50],
      ['how-to', 50],
      ['what-is', 50],
      ['best-top', 10],
      ['comparison', 10],
    );
    // B2B's routes don't answer how-to questions: comparing and choosing tie, so its first route.
    expect(recommendOption('b2b', demand).option).toBe('compare');
    expect(recommendOption('app', demand).option).toBe('features');
  });

  it('keeps the type’s order on a tie', () => {
    const tie = prompts(
      ['best-top', 10],
      ['best-top', 10],
      ['comparison', 10],
      ['comparison', 10],
      ['x', 0],
    );
    expect(recommendOption('ecommerce', tie).option).toBe('shelf');
  });

  it('falls back on the type’s first option with too little data, saying so', () => {
    const few = prompts(
      ...Array.from(
        { length: MIN_PROMPTS_WITH_INTENT - 1 },
        () => ['comparison', 100] as [string, number],
      ),
      [null, 900],
    );
    expect(recommendOption('b2c', few)).toEqual({ option: 'recommend', share: null });
    expect(recommendOption('app', [])).toEqual({ option: 'best', share: null });
    // Intents none of the options answer: the first option, with no share.
    expect(
      recommendOption(
        'b2b',
        prompts(...Array.from({ length: 6 }, () => ['other', 5] as [string, number])),
      ),
    ).toEqual({
      option: 'compare',
      share: null,
    });
  });
});
