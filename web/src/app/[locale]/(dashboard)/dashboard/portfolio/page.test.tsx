import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { PortfolioBrand } from '@/lib/portfolio';

/**
 * Portfolio (development plan, item 06): every brand of the account on one
 * screen, for an account with two brands or more, and nothing for one.
 */

const { getPortfolio, setPortfolioDetails, listMembers, role, push, replace, store } = vi.hoisted(
  () => ({
    getPortfolio: vi.fn(),
    setPortfolioDetails: vi.fn(),
    listMembers: vi.fn(),
    role: { canManage: true },
    push: vi.fn(),
    replace: vi.fn(),
    store: {
      brands: [] as { id: string; isDemo: boolean }[],
      loaded: true,
      setActiveBrand: vi.fn(),
    },
  }),
);
vi.mock('@/lib/actions/portfolio', () => ({ getPortfolio, setPortfolioDetails }));
vi.mock('@/lib/actions/team', () => ({ listMembers }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push, replace }) }));

const { default: PortfolioPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (name: string, over: Partial<PortfolioBrand> = {}): PortfolioBrand => ({
  id: name.toLowerCase(),
  name,
  domain: `${name.toLowerCase()}.example`,
  logoUrl: null,
  isActive: true,
  clientGroup: null,
  ownerId: null,
  visibility: 40,
  trend: [38, 39, 41, 40],
  change: -1,
  lostPrompts: 0,
  openActions: 2,
  lastReport: null,
  aiRevenue: null,
  failed: false,
  ...over,
});

const BRANDS = [
  row('Orkide', { visibility: 58.2, change: 0.6, lostPrompts: 2, openActions: 4 }),
  row('Sedir', {
    visibility: 46.9,
    trend: [50, 49.5, 49.5, 46.9],
    change: -2.6,
    lostPrompts: 4,
    openActions: 5,
    lastReport: '2026-12-08T10:00:00Z',
  }),
  row('Kivilcim', { visibility: 38.8, change: -0.8, lostPrompts: 2, openActions: 4 }),
];

let container: HTMLDivElement;
let root: Root;

async function render() {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PortfolioPage />
      </NextIntlClientProvider>,
    ),
  );
}

const names = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('p span')?.textContent);
const cards = () =>
  [...container.querySelectorAll('[data-slot="portfolio-card"]')].map((c) => c.textContent);

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  store.brands = [
    { id: 'orkide', isDemo: false },
    { id: 'sedir', isDemo: false },
    { id: 'demo', isDemo: true },
  ];
  store.loaded = true;
  store.setActiveBrand.mockReset();
  getPortfolio.mockReset().mockResolvedValue(BRANDS);
  setPortfolioDetails.mockReset();
  listMembers
    .mockReset()
    .mockResolvedValue([{ userId: 'u1', fullName: 'Ayşe Demir', email: 'ayse@agency.example' }]);
  role.canManage = true;
  push.mockReset();
  replace.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PortfolioPage', () => {
  it('sums the account up, and lists its brands with the biggest drop first', async () => {
    await render();
    expect(container.querySelector('h1')?.textContent).toBe('Portfolio');
    expect(cards()).toEqual([
      'Account brands3The brands you can see',
      'Average visibility48.0-0.9this week',
      'Brands down this week28 lost prompts in all',
      'Open actions13New, in progress or on hold',
    ]);
    expect(names()).toEqual(['Sedir', 'Kivilcim', 'Orkide']);
    const sedir = container.querySelector('tr[data-brand="sedir"]')!;
    expect(sedir.textContent).toContain('46.9');
    expect(sedir.querySelector('[data-change]')?.getAttribute('aria-label')).toBe(
      '-2.6 points since last week',
    );
    expect(sedir.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe(
      'Visibility by week: 50.0, 49.5, 49.5, 46.9',
    );
    expect(sedir.textContent).toContain('Dec 8');
    expect(container.querySelector('tr[data-brand="orkide"]')?.textContent).toContain(
      'No report yet',
    );
  });

  it('sorts by visibility, open actions or name', async () => {
    await render();
    const sortBy = async (key: string) =>
      act(async () => container.querySelector<HTMLButtonElement>(`[data-sort="${key}"]`)!.click());
    await sortBy('visibility');
    expect(names()).toEqual(['Orkide', 'Sedir', 'Kivilcim']);
    await sortBy('actions');
    expect(names()).toEqual(['Sedir', 'Kivilcim', 'Orkide']);
    await sortBy('name');
    expect(names()).toEqual(['Kivilcim', 'Orkide', 'Sedir']);
    expect(container.querySelector('[data-sort="name"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it("opens a brand's Visibility from its row, by click or Enter", async () => {
    await render();
    const orkide = container.querySelector<HTMLElement>('tr[data-brand="orkide"]')!;
    await act(async () => orkide.click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('orkide');
    expect(push).toHaveBeenCalledWith('/dashboard/insights');

    const sedir = container.querySelector<HTMLElement>('tr[data-brand="sedir"]')!;
    await act(async () =>
      sedir.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
    );
    expect(store.setActiveBrand).toHaveBeenLastCalledWith('sedir');
  });

  it("says when a brand's figures couldn't be read, beside the others", async () => {
    getPortfolio.mockResolvedValue([
      ...BRANDS,
      row('Toprak', {
        failed: true,
        visibility: null,
        trend: [null, null, null, null],
        change: null,
        lostPrompts: null,
        openActions: null,
      }),
    ]);
    await render();
    const toprak = container.querySelector('tr[data-brand="toprak"]')!;
    expect(toprak.textContent).toContain("Couldn't read this brand's figures");
    expect(names()).toHaveLength(4);
  });

  it('says when the portfolio could not be read, and reads it again', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    getPortfolio.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(container.textContent).toContain("Couldn't load the portfolio.");
    const again = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => again.click());
    spy.mockRestore();
    expect(getPortfolio).toHaveBeenCalledTimes(2);
    expect(names()).toHaveLength(3);
  });

  it('shows nothing to an account with one brand of its own, and opens Visibility', async () => {
    store.brands = [
      { id: 'orkide', isDemo: false },
      { id: 'demo', isDemo: true },
    ];
    await render();
    expect(container.textContent).toBe('');
    expect(getPortfolio).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith('/dashboard/insights');
  });

  it("shows each brand's client and owner, and offers filters once a brand has one", async () => {
    await render();
    expect(container.querySelector('[data-testid="portfolio-filters"]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    getPortfolio.mockResolvedValue([
      { ...BRANDS[0], clientGroup: 'Acme Group', ownerId: 'u1' },
      ...BRANDS.slice(1),
    ]);
    await render();
    const orkide = container.querySelector('tr[data-brand="orkide"]')!;
    expect(orkide.querySelector('[data-col="client"]')?.textContent).toBe('Acme Group');
    expect(orkide.querySelector('[data-col="owner"]')?.textContent).toBe('Ayşe Demir');
    const sedir = container.querySelector('tr[data-brand="sedir"]')!;
    expect(sedir.querySelector('[data-col="client"]')?.textContent).toBe('—');
    expect(container.querySelector('[data-testid="portfolio-filters"]')).not.toBeNull();
  });

  it("lets a manager set a brand's client and owner without opening the brand", async () => {
    setPortfolioDetails.mockResolvedValue({ ok: true, clientGroup: 'Acme Group', ownerId: null });
    await render();
    const edit = container.querySelector<HTMLButtonElement>(
      'tr[data-brand="orkide"] [data-action="portfolio.details"]',
    )!;
    await act(async () => edit.click());
    expect(push).not.toHaveBeenCalled();
    const input = document.body.querySelector<HTMLInputElement>(
      '[data-action="portfolio.details.client"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Acme Group',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      document.body
        .querySelector<HTMLButtonElement>('[data-action="portfolio.details.save"]')!
        .click(),
    );
    expect(setPortfolioDetails).toHaveBeenCalledWith('orkide', {
      clientGroup: 'Acme Group',
      ownerId: null,
    });
    expect(
      container.querySelector('tr[data-brand="orkide"] [data-col="client"]')?.textContent,
    ).toBe('Acme Group');
  });

  it("shows each brand's AI revenue in its own currency, never a total (growth plan item 12)", async () => {
    getPortfolio.mockResolvedValue([
      { ...BRANDS[0], aiRevenue: { current: 12480.4, previous: 9984 } },
      { ...BRANDS[1], aiRevenue: { current: 300, previous: 0 } },
      BRANDS[2],
    ]);
    await render();
    const header = [...container.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(header.some((text) => text?.startsWith('AI revenue · 4 weeks'))).toBe(true);
    expect(
      container.querySelector('thead [aria-label="Where AI revenue comes from"]'),
    ).not.toBeNull();
    const cell = (id: string) =>
      container.querySelector(`tr[data-brand="${id}"] [data-col="aiRevenue"]`)!;
    // Whole units, no currency sign: Analytics keeps no currency code.
    expect(cell('orkide').textContent).toBe('12,480+25%');
    expect(cell('orkide').querySelector('[data-change]')?.getAttribute('aria-label')).toBe(
      '+25% against the weeks before',
    );
    // Nothing before to compare with: the amount alone.
    expect(cell('sedir').textContent).toBe('300');
    // No Analytics data or no purchases from AI.
    expect(cell('kivilcim').textContent).toBe('—');
    // The cards add up visibility, drops and actions, never revenue.
    expect(cards().join(' ')).not.toContain('12,480');
  });

  it('offers no editing to someone who is not a manager', async () => {
    role.canManage = false;
    await render();
    expect(container.querySelector('[data-action="portfolio.details"]')).toBeNull();
  });
});
