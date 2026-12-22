import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { ConversionStatus } from '@/lib/conversion-status';
import type { Brand } from '@/types';
import { ConversionTrackingStatus } from './_conversion-status';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

const getConversionStatus = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/conversion-status', () => ({
  getConversionStatus: (...args: unknown[]) => getConversionStatus(...args),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * The conversions card's status rows (00615): the tag on the site, the
 * latest conversion with the last 30 days' count, and the latest test with
 * the Test link that opens the site in test mode.
 */

const NOW = new Date('2026-12-13T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

const brand = (over: Partial<Brand> = {}): Brand => ({
  id: 'b1',
  organizationId: 'o1',
  name: 'Acme',
  slug: 'acme',
  trackingCode: 'abc123',
  shoppingModeEnabled: false,
  industry: 'Technology',
  isActive: true,
  domains: [
    { id: 'd2', brandId: 'b1', domain: 'shop.example.com', isPrimary: false },
    { id: 'd1', brandId: 'b1', domain: 'example.com', isPrimary: true },
  ],
  conversionsEnabled: true,
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  ...over,
});

const status = (over: Partial<ConversionStatus> = {}): ConversionStatus => ({
  tagSeenAt: null,
  lastConversion: null,
  conversionCount: 0,
  test: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  getConversionStatus.mockReset().mockResolvedValue(status());
  openUpgrade.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

async function render(over: Partial<Brand> = {}, isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ConversionTrackingStatus brand={brand(over)} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const rows = () =>
  [...container.querySelectorAll('[data-slot="conversion-status-row"]')].map(
    (row) => row.textContent,
  );
const dots = () =>
  [...container.querySelectorAll('[data-slot="conversion-status-row"] > span')].map(
    (dot) => dot.className,
  );
const testLink = () => container.querySelector<HTMLAnchorElement>('a');

describe('ConversionTrackingStatus', () => {
  it('says it is checking until the status is read, without moving the rows', async () => {
    getConversionStatus.mockReturnValue(new Promise(() => {}));
    await render();
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toContain('Tag on your site');
    expect(rows()[0]).toContain('Checking…');
    expect(rows()[1]).toContain('Checking…');
  });

  it('tells them to put the tag on their site while it was never seen', async () => {
    await render();
    expect(getConversionStatus).toHaveBeenCalledWith('b1');
    expect(rows()[0]).toContain('Not seen yet. Put the tag below on every page of your site');
    expect(dots()[0]).toContain('bg-amber-600');
    expect(dots()[0]).toContain('dark:bg-amber-400');
    expect(rows()[1]).toContain('None from an AI visit yet.');
    expect(rows()[1]).toContain('Last 30 days: 0');
  });

  it('shows when the new tag was last seen', async () => {
    getConversionStatus.mockResolvedValue(status({ tagSeenAt: minutesAgo(12) }));
    await render();
    expect(rows()[0]).toContain('New tag seen · 12m ago');
    expect(dots()[0]).toContain('bg-emerald-600');
  });

  it('shows the last conversion: when, its goal, page and AI source, and the 30 days’ count', async () => {
    getConversionStatus.mockResolvedValue(
      status({
        tagSeenAt: minutesAgo(1),
        lastConversion: {
          at: minutesAgo(180),
          goal: 'demo',
          path: '/pricing/thanks',
          source: 'chatgpt.com',
        },
        conversionCount: 1234,
      }),
    );
    await render();
    expect(rows()[1]).toContain('3h ago · Demo form · /pricing/thanks · from ChatGPT');
    expect(rows()[1]).toContain('Last 30 days: 1,234');
    expect(container.querySelector('code')?.textContent).toBe('/pricing/thanks');
  });

  it('shows the latest test, else how to run one', async () => {
    await render();
    expect(rows()[2]).toContain('Open your site with Test, send a form');
    expect(dots()[2]).toContain('bg-muted-foreground/40');

    getConversionStatus.mockResolvedValue(
      status({ test: { at: minutesAgo(2), goal: 'signup', path: '/welcome' } }),
    );
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(rows()[2]).toContain(
      'Test conversion received · 2m ago · Signup · /welcome · not counted',
    );
    expect(rows()[2]).not.toContain('Open your site with Test');
    expect(dots()[2]).toContain('bg-emerald-600');
  });

  it('opens the primary domain in a new tab in test mode', async () => {
    await render();
    const link = testLink()!;
    expect(link.getAttribute('href')).toBe('https://example.com/?ansvisor_test=1');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.textContent).toBe('Test');
    expect(link.getAttribute('aria-label')).toBe('Test: opens your site in a new tab');
  });

  it('asks for a domain when the brand has none', async () => {
    await render({ domains: [] });
    expect(testLink()).toBeNull();
    expect(rows()[2]).toContain('Add your site under Domains to test it.');
  });

  it('opens the upgrade dialog instead in a read-only workspace', async () => {
    await render({}, true);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => void testLink()!.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(openUpgrade).toHaveBeenCalledWith('Testing conversion tracking needs a plan');
  });

  it('leaves the link alone while the plan is active', async () => {
    await render();
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    // After the card's own handler: jsdom can't open the tab.
    testLink()!.addEventListener('click', (e) => e.preventDefault());
    await act(async () => void testLink()!.dispatchEvent(event));
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('reads it again when the tab is shown, as after a test in the other tab', async () => {
    await render();
    expect(getConversionStatus).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(getConversionStatus).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(getConversionStatus).toHaveBeenCalledTimes(2);
  });

  it('says it couldn’t check, and keeps what it read when a later read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getConversionStatus.mockRejectedValue(new Error('offline'));
    await render();
    expect(container.textContent).toContain("Couldn't check it.");

    getConversionStatus.mockResolvedValue(status({ tagSeenAt: minutesAgo(5) }));
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(rows()[0]).toContain('New tag seen · 5m ago');
    expect(container.textContent).not.toContain("Couldn't check it.");

    getConversionStatus.mockRejectedValue(new Error('offline'));
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(rows()[0]).toContain('New tag seen · 5m ago');
    expect(container.textContent).not.toContain("Couldn't check it.");
  });
});
