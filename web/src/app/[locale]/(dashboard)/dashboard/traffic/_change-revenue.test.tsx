import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { parseChangeRevenue } from '@/lib/ai-ledger-changes';
import { rawChange, rawChangeRevenue, rawWindow } from '@/lib/__fixtures__/ai-ledger-changes';

/**
 * Revenue ledger › AI revenue on changed pages (the owner's mockup of 12 Dec
 * 2026, section 2; 00620): one row per change with its proof and its page's
 * 30 days before and after, the days so far while they fill, each currency
 * and each kind on its own line, and the footer that says the revenue isn't
 * all the change's. No card without a change with ledger data.
 */

const getTrafficChangeRevenue = vi.fn();
vi.mock('@/lib/actions/traffic', () => ({}));
vi.mock('@/lib/traffic-reads', () => ({
  getTrafficChangeRevenue: (...args: unknown[]) => getTrafficChangeRevenue(...args),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));

const { ChangeRevenueCard, CHANGE_REVENUE_PAGE_SIZE } = await import('./_change-revenue');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const BRAND = '33333333-3333-3333-3333-333333333333';
let container: HTMLDivElement;
let root: Root;

async function render(raw: unknown) {
  getTrafficChangeRevenue.mockResolvedValue(parseChangeRevenue(raw));
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChangeRevenueCard brandId={BRAND} />
      </NextIntlClientProvider>,
    );
  });
}

const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];
const row = (id: string) => $(`[data-change="${id}"]`);
// Intl puts a no-break space between a currency code and its amount.
const cells = (id: string) =>
  [...row(id)!.querySelectorAll('td')].map((td) => td.textContent?.replace(/\u00a0/g, ' '));

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  getTrafficChangeRevenue.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('ChangeRevenueCard', () => {
  it('reads the brand’s changes, not the page’s range', async () => {
    await render(rawChangeRevenue());
    expect(getTrafficChangeRevenue).toHaveBeenCalledWith(BRAND);
    expect($('[data-slot="change-revenue"] #change-revenue-title')?.textContent).toBe(
      'AI revenue on changed pages',
    );
    expect($$('thead th').map((th) => th.textContent)).toEqual([
      'Change',
      'Proof',
      'Previous 30 days',
      'Next 30 days',
    ]);
  });

  it('shows a proven change with its confidence, and the 30 days before and after', async () => {
    await render(rawChangeRevenue());
    const [change, proof, before, after] = cells('ship-1');
    expect(change).toBe('FAQ block on the gift guide' + 'AC-112·/gift-guide');
    expect(row('ship-1')!.querySelector('a')?.getAttribute('href')).toContain('action-112');
    expect(proof).toBe('Proven +7.3 pts' + 'High confidence');
    expect(before).toBe('9 orders' + 'TRY 18,400');
    expect(after).toBe('17 orders' + 'TRY 33,700');
    // A full window says no days.
    expect(row('ship-1')!.querySelector('[data-slot="days-so-far"]')).toBeNull();
  });

  it('says the days so far while the after window fills, and when the verdict comes', async () => {
    await render(rawChangeRevenue());
    const [, proof, , after] = cells('ship-2');
    expect(proof).toBe('Measuring' + 'Verdict Dec 16');
    expect(after).toBe('6 orders' + 'TRY 7,050' + '12 days so far');
  });

  it('keeps forms and deals apart from each other, and from orders', async () => {
    await render(rawChangeRevenue());
    const [, proof, before, after] = cells('ship-3');
    expect(proof).toBe('No meaningful change');
    expect(before).toBe('2 forms');
    expect(after).toBe('3 forms' + '1 won deal' + 'TRY 28,000');
    expect(
      [...row('ship-3')!.querySelectorAll('td:last-child [data-fact]')].map(
        (el) => (el as HTMLElement).dataset.fact,
      ),
    ).toEqual(['forms', 'won']);
  });

  it('never adds two currencies together', async () => {
    await render(
      rawChangeRevenue({
        changes: [
          rawChange({
            after: rawWindow({
              orders: 3,
              revenue: [
                { currency: 'EUR', count: 2, amount: 400 },
                { currency: 'USD', count: 1, amount: 150 },
              ],
            }),
          }),
        ],
      }),
    );
    const [, , , after] = cells('ship-1');
    expect(after).toBe('3 orders' + '€400' + '$150');
  });

  it('says None for an empty window, and the footer under the list', async () => {
    await render(rawChangeRevenue({ changes: [rawChange({ before: rawWindow() })] }));
    expect(cells('ship-1')[2]).toBe('None');
    expect($('[data-slot="change-revenue-footer"]')?.textContent).toBe(
      'Revenue is what AI visits to the changed page brought. Not all of the difference may come from the change: seasons, campaigns and prices play a part too.',
    );
  });

  it('is hidden when no change has ledger data, or the read fails', async () => {
    await render(
      rawChangeRevenue({ changes: [rawChange({ before: rawWindow(), after: rawWindow() })] }),
    );
    expect($('[data-slot="change-revenue"]')).toBeNull();
    await render(rawChangeRevenue({ changes: [] }));
    expect($('[data-slot="change-revenue"]')).toBeNull();
    getTrafficChangeRevenue.mockRejectedValue(new Error('down'));
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ChangeRevenueCard brandId="44444444-4444-4444-4444-444444444444" />
        </NextIntlClientProvider>,
      );
    });
    expect($('[data-slot="change-revenue"]')).toBeNull();
  });

  it('pages a long list', async () => {
    const changes = Array.from({ length: CHANGE_REVENUE_PAGE_SIZE + 2 }, (_, i) =>
      rawChange({ id: `ship-${i}`, page: `/p${i}` }),
    );
    await render(rawChangeRevenue({ changes }));
    expect($$('tbody tr')).toHaveLength(CHANGE_REVENUE_PAGE_SIZE);
  });

  it('comes into view when the Proof card’s link opened the tab', async () => {
    window.location.hash = '#change-revenue-title';
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await render(rawChangeRevenue());
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
