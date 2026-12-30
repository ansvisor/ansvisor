import { describe, expect, it } from 'vitest';
import {
  beginningChange,
  isLowPlaceSample,
  parseAnswerPlace,
  parseAnswerPlaces,
  placeShares,
} from './answer-place';

const raw = (over: Record<string, unknown> = {}) => ({
  key: 'chatgpt',
  named: 120,
  read: 110,
  beginning: 50,
  middle: 30,
  ending: 20,
  same_beginning: 40,
  same_placed: 80,
  same_prev_beginning: 30,
  same_prev_placed: 75,
  ...over,
});
const row = (over: Record<string, unknown> = {}) =>
  parseAnswerPlaces({ platforms: [raw(over)] })!.platforms[0];

describe('answer place', () => {
  it('reads the function’s rows, and null without any', () => {
    expect(parseAnswerPlaces(null)).toBeNull();
    const places = parseAnswerPlaces({
      counted_from: '2026-12-28',
      prev_complete: false,
      platforms: [raw()],
      brands: [raw({ key: '', name: null }), raw({ key: 'c1', name: 'Rival' })],
    })!;
    expect(places.countedFrom).toBe('2026-12-28');
    expect(places.previousComplete).toBe(false);
    expect(places.platforms[0].counts).toEqual({ beginning: 50, middle: 30, end: 20 });
    expect(places.brands.map((b) => [b.key, b.name])).toEqual([
      ['', null],
      ['c1', 'Rival'],
    ]);
  });

  it('labels only a beginning, middle or end', () => {
    expect(parseAnswerPlace('middle')).toBe('middle');
    for (const other of ['short', 'unknown', null, undefined]) {
      expect(parseAnswerPlace(other)).toBeNull();
    }
  });

  it('takes the shares over the answers placed, short ones left out', () => {
    expect(placeShares(row())).toEqual({ beginning: 50, middle: 30, end: 20 });
    expect(placeShares(row({ beginning: 0, middle: 0, ending: 0 }))).toBeNull();
    expect(isLowPlaceSample(row({ beginning: 10, middle: 5, ending: 4 }))).toBe(true);
  });

  it('compares on the prompts both windows answered, from 20 answers', () => {
    expect(beginningChange(row())).toBeCloseTo(10);
    expect(beginningChange(row({ same_prev_placed: 19 }))).toBeNull();
    expect(beginningChange(row({ same_placed: 5 }))).toBeNull();
  });
});
