import { describe, expect, it } from 'vitest';
import { toneSplit } from './sentiment';

describe('toneSplit', () => {
  it('gives whole shares that add up to 100, with n', () => {
    expect(toneSplit({ positive: 1, neutral: 1, negative: 1 })).toEqual({
      positive: 34,
      neutral: 33,
      negative: 33,
      n: 3,
    });
    expect(toneSplit({ positive: 58, neutral: 34, negative: 8 })).toEqual({
      positive: 58,
      neutral: 34,
      negative: 8,
      n: 100,
    });
  });

  it('keeps a tone with no answers at 0', () => {
    expect(toneSplit({ positive: 0, neutral: 5, negative: 0 })).toEqual({
      positive: 0,
      neutral: 100,
      negative: 0,
      n: 5,
    });
  });

  it('is null with no analysed answers or no counts', () => {
    expect(toneSplit({ positive: 0, neutral: 0, negative: 0 })).toBeNull();
    expect(toneSplit(null)).toBeNull();
    expect(toneSplit(undefined)).toBeNull();
  });
});
