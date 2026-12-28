import { describe, expect, it } from 'vitest';
import { roundEstimate, roundSizes, sharePicks, spreadPrompts, usualRound } from './keyword-spread';

const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
const sized = (...sizes: number[]) => sizes.map((size) => ({ size, volume: null }));

describe('roundSizes', () => {
  it('ends at the plan’s cap, and starts at a hundred or less', () => {
    expect(roundSizes(25)).toEqual([25]);
    expect(roundSizes(50)).toEqual([25, 50]);
    expect(roundSizes(250)).toEqual([25, 50, 100, 250]);
    expect(roundSizes(500)).toEqual([50, 100, 250, 500]);
    expect(roundSizes(75)).toEqual([25, 50, 75]);
    expect([25, 50, 75, 100, 250, 500].map(usualRound)).toEqual([25, 50, 75, 100, 100, 100]);
  });
});

describe('spreadPrompts', () => {
  it('gives every group the same in a mix, the best ones what is over', () => {
    const groups = sized(...Array(68).fill(12));
    const counts = spreadPrompts(groups, { spread: 'mix', total: 100 });
    expect(sum(counts)).toBe(100);
    expect(counts[0]).toBe(2);
    expect(counts[67]).toBe(1);
  });

  it('gives no small group more than it has room for, and what is left to the others', () => {
    expect(spreadPrompts(sized(3, 40), { spread: 'mix', total: 30 })).toEqual([5, 25]);
    expect(spreadPrompts(sized(3, 3), { spread: 'mix', total: 100 })).toEqual([5, 5]);
  });

  it('gives more to the groups with more keywords, or more searches where known', () => {
    const bySize = spreadPrompts(sized(40, 10, 3), { spread: 'auto', total: 20 });
    expect(sum(bySize)).toBe(20);
    expect(bySize[0]).toBeGreaterThan(bySize[1]);
    expect(bySize[1]).toBeGreaterThan(bySize[2]);
    const [few, searched] = spreadPrompts(
      [
        { size: 40, volume: 100 },
        { size: 10, volume: 90_000 },
      ],
      { spread: 'auto', total: 10 },
    );
    expect(searched).toBeGreaterThan(few);
  });

  it('gives each keyword its number, like ones once, up to the total', () => {
    const groups = [{ size: 6, distinct: 4, volume: null }, ...sized(10, 10)];
    const each = (total: number) => spreadPrompts(groups, { spread: 'each', total, perKeyword: 3 });
    expect(each(500)).toEqual([12, 30, 30]);
    // Whole keywords only: no keyword gets a part of its number.
    expect(each(25)).toEqual([12, 12, 0]);
  });
});

describe('roundEstimate', () => {
  it('follows the calls a round makes', () => {
    expect(roundEstimate(10, Array(50).fill(5), 250)).toBe(10);
    expect(roundEstimate(10, [5], 250)).toBe(1);
    // A prompt for each of many groups takes more calls than its prompts alone.
    expect(roundEstimate(10, Array(50).fill(1), 250)).toBe(5);
    expect(roundEstimate(3, [5], 0)).toBe(3);
  });
});

describe('sharePicks', () => {
  it('gives each picked keyword its prompts until the plan’s cap', () => {
    expect(sharePicks(2, 50, 250)).toEqual([50, 50]);
    expect(sharePicks(4, 25, 60)).toEqual([25, 25, 10, 0]);
    expect(sharePicks(0, 25, 60)).toEqual([]);
  });
});
