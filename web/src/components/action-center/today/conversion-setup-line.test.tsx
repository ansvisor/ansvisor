import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { ConversionSetup } from '@/lib/conversion-setup';
import type { TodayRevenue } from '@/lib/today-revenue';
import { ConversionSetupLine } from './conversion-setup-line';

/**
 * Today's conversion set-up line (conversion setup, part 5): for an admin or
 * manager whose AI visits come in with nothing measuring customers.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let canManage = true;
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ role: canManage ? 'manager' : 'analyst', canManage, canAdmin: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  canManage = true;
  track.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const setup = (over: Partial<ConversionSetup> = {}): ConversionSetup => ({
  firstVisitAt: '2026-12-01T09:00:00Z',
  visits7d: 31,
  sources: { conversions: false, google_analytics: false, hubspot: false, shopify: false },
  ready: false,
  ...over,
});

/** Yesterday's revenue: none to say, unless a test gives some. */
async function draw(
  read: Promise<ConversionSetup | null> | null,
  revenue: Promise<TodayRevenue | null> | null = Promise.resolve(null),
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ConversionSetupLine read={read} revenue={revenue} />
      </NextIntlClientProvider>,
    );
  });
}

const someRevenue: TodayRevenue = {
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
};

const line = () => container.querySelector('[data-today-part="conversion-setup"]');

describe('ConversionSetupLine', () => {
  it('says how many AI visits came with no conversion measured, and links to setup', async () => {
    await draw(Promise.resolve(setup()));
    expect(line()?.textContent).toContain(
      '31 AI visits in the last 7 days, 0 measured conversions',
    );
    const link = line()?.querySelector('a');
    expect(link?.textContent).toBe('Set up');
    expect(link?.getAttribute('href')).toBe('/dashboard/traffic?tab=conversions');
    // jsdom doesn't navigate.
    link?.addEventListener('click', (event) => event.preventDefault());
    act(() => link?.click());
    expect(track).toHaveBeenCalledWith('today_conversion_setup_clicked', { visits: 31 });
  });

  it('says one visit as one', async () => {
    await draw(Promise.resolve(setup({ visits7d: 1 })));
    expect(line()?.textContent).toContain('1 AI visit in the last 7 days');
  });

  it('is gone once a source is ready', async () => {
    await draw(
      Promise.resolve(
        setup({ ready: true, sources: { ...setup().sources, google_analytics: true } }),
      ),
    );
    expect(line()).toBeNull();
  });

  it('is gone before the first AI visit, and in a week without one', async () => {
    await draw(Promise.resolve(setup({ firstVisitAt: null, visits7d: 0 })));
    expect(line()).toBeNull();
    await draw(Promise.resolve(setup({ visits7d: 0 })));
    expect(line()).toBeNull();
  });

  it('is shown to no one who isn’t an admin or a manager', async () => {
    canManage = false;
    await draw(Promise.resolve(setup()));
    expect(line()).toBeNull();
  });

  it('never shows beside the AI revenue line: it steps aside when yesterday has revenue', async () => {
    await draw(Promise.resolve(setup()), Promise.resolve(someRevenue));
    expect(line()).toBeNull();
  });

  it('waits for yesterday’s revenue before it shows, and shows when that read fails', async () => {
    await draw(Promise.resolve(setup()), new Promise<TodayRevenue | null>(() => {}));
    expect(line()).toBeNull();
    await draw(Promise.resolve(setup()), null);
    expect(line()).toBeNull();
    await draw(Promise.resolve(setup()), Promise.reject(new Error('no ledger')));
    expect(line()?.textContent).toContain('31 AI visits in the last 7 days');
  });

  it('stays away while loading and when the read fails', async () => {
    await draw(null);
    expect(line()).toBeNull();
    await draw(Promise.resolve(null));
    expect(line()).toBeNull();
    await draw(Promise.reject(new Error('no function')));
    expect(line()).toBeNull();
  });
});
