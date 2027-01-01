import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { emptyLedger, ledgerEntry } from '@/lib/__fixtures__/ai-ledger';
import type { AiLedger } from '@/lib/ai-ledger';

/** "Sales from AI" › Purchases: the ledger's purchases, by day, assistant and page. */

const getTrafficLedger = vi.fn();
vi.mock('@/lib/traffic-reads', () => ({
  getTrafficLedger: (...args: unknown[]) => getTrafficLedger(...args),
}));

const { AiPurchases } = await import('./_ai-purchases');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const WINDOW = { dateFrom: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  // Dates of another year carry their year: these are read within theirs.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const render = async (fromAnalytics = true) => {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AiPurchases brandId="b1" dateWindow={WINDOW} fromAnalytics={fromAnalytics} />
      </NextIntlClientProvider>,
    );
  });
};
const rows = () =>
  [...container.querySelectorAll('tbody tr')].map((r) =>
    [...r.querySelectorAll('td')].map((td) => td.textContent),
  );

const gaLedger = (days: number, purchases = days): AiLedger =>
  emptyLedger({
    entries: Array.from({ length: days }, (_, i) =>
      ledgerEntry({
        id: `d${i}`,
        occurredAt: `2026-12-${String(20 - i).padStart(2, '0')}T00:00:00Z`,
        kind: 'ga_day',
        source: 'ga4',
        landing: i === 1 ? null : '/gift-guide',
        value: 80,
        currency: 'EUR',
        purchases: 1,
      }),
    ),
    totals: {
      ...emptyLedger().totals,
      ga: { purchases, revenue: 80 * purchases, sessions: 90, currency: 'EUR', prev: null },
    },
  });

describe('AiPurchases', () => {
  it('lists five, says which page isn’t named, and opens the rest', async () => {
    getTrafficLedger.mockResolvedValue(gaLedger(7));
    await render();
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toEqual(['Dec 20', 'ChatGPT', '/gift-guide', '1', '€80']);
    expect(rows()[1][2]).toBe('Page not named');
    await act(async () => container.querySelector('button')!.click());
    expect(rows()).toHaveLength(7);
    expect(container.querySelector('button')!.textContent).toBe('Show fewer');
  });

  it('adds the year to a day that isn’t this year’s', async () => {
    const ledger = gaLedger(2);
    ledger.entries[1].occurredAt = '2024-12-19T00:00:00Z';
    ledger.entries[0].occurredAt = `${new Date().getUTCFullYear()}-01-02T00:00:00Z`;
    getTrafficLedger.mockResolvedValue(ledger);
    await render();
    expect(rows().map((r) => r[0])).toEqual(['Jan 2', 'Dec 19, 2024']);
  });

  it('says when the range holds more purchases than the list', async () => {
    getTrafficLedger.mockResolvedValue(gaLedger(3, 9));
    await render();
    expect(container.textContent).toContain('The list holds the newest 3 of 9 purchases.');
  });

  it('says when the list is the snippet’s orders and the total Google Analytics’', async () => {
    const orders = emptyLedger({
      entries: [ledgerEntry({ id: 'o1' })],
      totals: { ...emptyLedger().totals, orders: { count: 1, revenue: [], prev: null } },
    });
    getTrafficLedger.mockResolvedValue(orders);
    await render();
    expect(container.textContent).toContain("the total above is Google Analytics'");
    await render(false);
    expect(container.textContent).not.toContain('the total above');
  });

  it('says so with none, and when the read failed', async () => {
    getTrafficLedger.mockResolvedValue(emptyLedger());
    await render();
    expect(container.textContent).toBe('No purchases in this range.');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getTrafficLedger.mockRejectedValue(new Error('timeout'));
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).toContain("Couldn't load the purchases");
  });
});
