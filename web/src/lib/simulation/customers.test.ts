import { describe, expect, it } from 'vitest';
import {
  MATTERS,
  MATTERS_VALUE,
  isComplete,
  mattersOf,
  newCustomer,
  sharesOf,
  withShare,
} from './customers';

const needs = [
  { id: 'quiet', label: 'Quiet', kind: null, currency: null, period: null },
  { id: 'price', label: 'Price', kind: 'price' as const, currency: 'EUR', period: null },
];
const of = (...shares: number[]) => shares.map((share) => ({ ...newCustomer(needs), share }));

describe('shares', () => {
  it('are percents of all, on any scale', () => {
    expect(sharesOf(of(1, 3))).toEqual([25, 75]);
  });

  it('move one and keep the others in proportion', () => {
    expect(sharesOf(withShare(of(50, 30, 20), 0, 75))).toEqual([75, 15, 10]);
  });

  it('leave everyone something, and the only one everything', () => {
    const [mine, other] = sharesOf(withShare(of(50, 50), 0, 100));
    expect([mine, other]).toEqual([99, 1]);
    expect(withShare(of(100, 0.001, 0.001), 0, 99).every((p) => p.share > 0)).toBe(true);
    expect(sharesOf(withShare(of(3), 0, 40))).toEqual([100]);
  });
});

it('gives back the word it saved', () => {
  for (const word of MATTERS) expect(mattersOf(MATTERS_VALUE[word])).toBe(word);
  expect(mattersOf(undefined)).toBe('none');
});

it('is complete with a name and something that matters', () => {
  const customer = newCustomer(needs);
  expect(isComplete(customer)).toBe(false);
  expect(isComplete({ ...customer, name: 'In a hurry' })).toBe(true);
  expect(isComplete({ ...customer, name: 'In a hurry', priorities: { quiet: 0 } })).toBe(false);
});

it('spends nothing where no need is a price', () => {
  expect(newCustomer(needs).spends).toBe('average');
  expect(newCustomer(needs.slice(0, 1)).spends).toBe(null);
});
