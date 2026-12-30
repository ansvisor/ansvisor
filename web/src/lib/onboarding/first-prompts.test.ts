import { describe, expect, it } from 'vitest';
import { firstAnswersOf, firstPromptsGoal, isNewBrand, pickTheRest } from './first-prompts';

const s = (id: string, funnelStage: 'learn' | 'compare' | 'choose' | null, topicId = 't') => ({
  id,
  funnelStage,
  topicId,
});

describe('firstPromptsGoal', () => {
  it('is 50, less on a smaller plan, and 50 with no limit', () => {
    expect(firstPromptsGoal(250)).toBe(50);
    expect(firstPromptsGoal(10)).toBe(10);
    expect(firstPromptsGoal(-1)).toBe(50);
    expect(firstPromptsGoal(null)).toBe(50);
  });
});

it('counts a brand as new for two weeks', () => {
  const now = Date.parse('2026-12-27T00:00:00Z');
  expect(isNewBrand('2026-12-20T00:00:00Z', now)).toBe(true);
  expect(isNewBrand('2026-12-01T00:00:00Z', now)).toBe(false);
  expect(isNewBrand(undefined, now)).toBe(false);
});

describe('pickTheRest', () => {
  it('mixes two near a purchase, two comparing and one learning', () => {
    const list = [
      ...['l1', 'l2', 'l3', 'l4'].map((id) => s(id, 'learn')),
      ...['c1', 'c2', 'c3', 'c4'].map((id) => s(id, 'compare')),
      ...['b1', 'b2', 'b3', 'b4'].map((id) => s(id, 'choose')),
    ];
    expect(pickTheRest(list, 5).map((p) => p.id)).toEqual(['b1', 'c1', 'b2', 'c2', 'l1']);
  });

  it('spreads them over the topics', () => {
    const list = [s('a1', 'choose', 'a'), s('a2', 'choose', 'a'), s('b1', 'choose', 'b')];
    expect(pickTheRest(list, 2).map((p) => p.id)).toEqual(['a1', 'b1']);
  });

  it('takes what there is, the ones without a stage last', () => {
    const list = [s('n1', null), s('l1', 'learn')];
    expect(pickTheRest(list, 9).map((p) => p.id)).toEqual(['l1', 'n1']);
    expect(pickTheRest([], 3)).toEqual([]);
  });
});

describe('firstAnswersOf', () => {
  const now = Date.parse('2026-12-27T10:00:00Z');
  const answer = (prompt_id: string, secondsAgo: number) => ({
    prompt_id,
    created_at: new Date(now - secondsAgo * 1000).toISOString(),
  });

  it('is ready once every prompt is answered and nothing more comes', () => {
    const answers = [answer('a', 200), answer('a', 100), answer('b', 95)];
    expect(firstAnswersOf(['a', 'b'], answers, now)).toEqual({
      prompts: 2,
      answered: 2,
      ready: true,
    });
    expect(firstAnswersOf(['a', 'b'], [...answers, answer('b', 20)], now).ready).toBe(false);
  });

  it('waits for the rest, but not for ever', () => {
    expect(firstAnswersOf(['a', 'b'], [answer('a', 300)], now)).toEqual({
      prompts: 2,
      answered: 1,
      ready: false,
    });
    expect(firstAnswersOf(['a', 'b'], [answer('a', 700)], now).ready).toBe(true);
  });

  it('is not ready with no prompts or no answers, and leaves other prompts out', () => {
    expect(firstAnswersOf([], [], now).ready).toBe(false);
    expect(firstAnswersOf(['a'], [answer('z', 700)], now)).toEqual({
      prompts: 1,
      answered: 0,
      ready: false,
    });
  });
});
