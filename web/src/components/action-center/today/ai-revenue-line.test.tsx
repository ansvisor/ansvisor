import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { TodayRevenue } from '@/lib/today-revenue';
import { AiRevenueLine } from './ai-revenue-line';

/**
 * Today's AI revenue line (AI Revenue Ledger PR 5): what AI visitors brought
 * yesterday, linked to AI Traffic › Revenue ledger.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  track.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const revenue = (over: Partial<TodayRevenue> = {}): TodayRevenue => ({
  day: '2026-12-12',
  orders: {
    count: 3,
    money: { currency: 'TRY', amount: 5630, count: 3 },
    moreCurrencies: 0,
    change: null,
    via: 'snippet',
  },
  forms: null,
  keyEvents: null,
  won: null,
  opened: null,
  ...over,
});

async function draw(read: Promise<TodayRevenue | null> | null) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AiRevenueLine read={read} />
      </NextIntlClientProvider>,
    );
  });
}

const line = () => container.querySelector('[data-today-part="ai-revenue"]');

describe('AiRevenueLine', () => {
  it('says yesterday’s orders and revenue, and opens the Revenue ledger', async () => {
    await draw(Promise.resolve(revenue()));
    expect(line()?.textContent).toContain('Yesterday AI brought 3 orders, TRY\u00a05,630.');
    expect(line()?.textContent).toContain('Revenue ledger');
    expect(line()?.getAttribute('href')).toBe('/dashboard/traffic?tab=conversions');
    // jsdom doesn't navigate.
    line()?.addEventListener('click', (event) => event.preventDefault());
    act(() => (line() as HTMLAnchorElement).click());
    expect(track).toHaveBeenCalledWith('today_ai_revenue_clicked', { orders: 3, forms: 0 });
  });

  it('says forms and deals on their own, and other currencies as more, never added up', async () => {
    await draw(
      Promise.resolve(
        revenue({
          orders: {
            count: 4,
            money: { currency: 'TRY', amount: 5630, count: 3 },
            moreCurrencies: 1,
            change: null,
            via: 'snippet',
          },
          forms: 2,
          won: { count: 1, money: { currency: 'USD', amount: 12000, count: 1 } },
          opened: 2,
        }),
      ),
    );
    expect(line()?.textContent).toContain(
      'Yesterday AI brought 4 orders, TRY\u00a05,630 plus 1 more currency · 2 forms · 1 deal won ($12,000) · 2 new deals.',
    );
  });

  it('says Google Analytics’ purchases and key events as its own', async () => {
    await draw(
      Promise.resolve(
        revenue({
          orders: {
            count: 2,
            money: { currency: null, amount: 840, count: 2 },
            moreCurrencies: 0,
            change: null,
            via: 'ga4',
          },
          keyEvents: 1,
        }),
      ),
    );
    expect(line()?.textContent).toContain(
      'Yesterday AI brought 2 purchases in Google Analytics, 840 (currency not known yet) in revenue · 1 key event in Google Analytics.',
    );
  });

  it('is gone without anything yesterday, while it reads and when the read fails', async () => {
    await draw(Promise.resolve(null));
    expect(line()).toBeNull();
    await draw(null);
    expect(line()).toBeNull();
    await draw(Promise.reject(new Error('no ledger')));
    expect(line()).toBeNull();
  });
});
