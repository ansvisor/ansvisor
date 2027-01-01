import { expect, it } from 'vitest';
import { fromPacks, planLeft, shortOf } from './allowance';
import { askedForPacks, packsFor, packsHref, simulationCart } from './packs';

const SIZES = [
  { units: 100, priceCents: 7900 },
  { units: 250, priceCents: 18900 },
  { units: 500, priceCents: 35900 },
];

it('opens the cart with the smallest pack that covers what is missing', () => {
  expect(packsFor(SIZES, null)).toEqual({});
  expect(packsFor(SIZES, 1)).toEqual({ 100: 1 });
  expect(packsFor(SIZES, 100)).toEqual({ 100: 1 });
  expect(packsFor(SIZES, 101)).toEqual({ 250: 1 });
  expect(packsFor(SIZES, 501)).toEqual({ 500: 2 });
  expect(packsFor(SIZES, 1_000_000)).toEqual({ 500: 10 });
  expect(packsFor([], 5)).toEqual({});
});

it('adds up the cart', () => {
  expect(simulationCart(SIZES, { 100: 2, 500: 1, 250: 0 })).toMatchObject({
    lines: [
      { count: 2, cents: 15800 },
      { count: 1, cents: 35900 },
    ],
    units: 700,
    cents: 51700,
  });
});

it('keeps in the address where someone came from and what they need, and nothing else', () => {
  const href = packsHref('agents', 30);
  expect(href).toBe('/dashboard/settings/billing?view=addons&back=agents&need=30#simulation-packs');
  expect(askedForPacks(new URL(href, 'https://x.test').search)).toEqual({
    from: 'agents',
    need: 30,
  });
  expect(askedForPacks('?back=https://evil.test&need=-5')).toEqual({ from: null, need: null });
  expect(askedForPacks('')).toEqual({ from: null, need: null });
});

it('takes the plan’s number first, then packs', () => {
  const allowance = {
    limit: 50,
    used: 40,
    left: 70,
    resetsAt: null,
    packs: { left: 60, until: '2027-09-01T00:00:00Z' },
  };
  expect(planLeft(allowance)).toBe(10);
  expect([5, 10, 25, 70].map((n) => fromPacks(allowance, n))).toEqual([0, 0, 15, 60]);
  expect(fromPacks({ ...allowance, left: 10, packs: undefined }, 25)).toBe(0);
  expect(shortOf(allowance, 70)).toBeNull();
  expect(shortOf(allowance, 71)).toBe('over');
});
