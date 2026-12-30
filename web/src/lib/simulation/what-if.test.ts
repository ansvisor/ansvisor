import { expect, it } from 'vitest';
import { verdictOf, whatIfQuery } from './what-if';

const side = (share: number, low: number | null, high: number | null) => ({
  share,
  low,
  high,
  outcomes: { own: share, rival: 0, asked: 0, kept_looking: 0, nobody: 0 },
});

it('puts each change in the query, and a price only when there is one', () => {
  expect(whatIfQuery({ on: ['first', 'need:a b'], price: 49.9 })).toBe(
    'on=first&on=need%3Aa+b&price=49.9',
  );
  expect(whatIfQuery({ on: [], price: null })).toBe('');
});

it('calls a difference clear only when the ranges are apart', () => {
  expect(verdictOf(side(10, 5, 15), side(30, 20, 40))).toBe('clear');
  expect(verdictOf(side(10, 5, 25), side(30, 20, 40))).toBe('unsure');
  expect(verdictOf(side(10, null, null), side(30, 20, 40))).toBe('unsure');
  expect(verdictOf(side(10, 5, 15), side(10, 5, 15))).toBe('none');
});
