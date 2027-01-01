import { expect, it } from 'vitest';
import { gainOf, type PageTraffic } from './page-gain';

const traffic = (over: Partial<PageTraffic> = {}): PageTraffic => ({
  visits: 400,
  sells: true,
  sales: 12,
  revenue: 24_350,
  keyEvents: 90,
  currency: 'TRY',
  ...over,
});
const rise = { from: 20, to: 30 };

it('takes half to all of the rise from the page’s own sales, in round numbers', () => {
  expect(gainOf(rise, traffic())).toEqual({ of: 'money', least: 6100, most: 12_000, few: false });
});

it('never says more than three times as much again', () => {
  expect(gainOf({ from: 1, to: 80 }, traffic({ revenue: 1000 }))).toMatchObject({ most: 3000 });
});

it('counts where there is no amount, and key events where the site doesn’t sell', () => {
  expect(gainOf(rise, traffic({ revenue: -40 }))).toMatchObject({ of: 'sales', least: 3, most: 6 });
  expect(gainOf(rise, traffic({ sells: false, sales: 0, revenue: 0, keyEvents: 4 }))).toEqual({
    of: 'keyEvents',
    least: 1,
    most: 2,
    few: true,
  });
});

it('has no range without anything to work it out from', () => {
  expect(gainOf(null, traffic())).toEqual({ none: 'older' });
  expect(gainOf({ from: 0, to: 40 }, traffic())).toEqual({ none: 'notChosen' });
  expect(gainOf({ from: 20, to: 20 }, traffic())).toEqual({ none: 'noRise' });
  // A store's key events (a basket filled, say) are no sales.
  expect(gainOf(rise, traffic({ sales: 0, revenue: 0 }))).toEqual({ none: 'noSales' });
  expect(gainOf({ from: 20, to: 21 }, traffic({ revenue: 0, sales: 2 }))).toEqual({
    none: 'small',
  });
});
