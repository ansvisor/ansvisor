import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { PortfolioBrand } from '@/lib/portfolio';
import type { PortfolioWorkBrand } from '@/lib/portfolio-work';

/**
 * Portfolio (development plan, item 06): every brand of the account on one
 * screen, for an account with two brands or more, and nothing for one.
 */

const {
  getPortfolio,
  getPortfolioWork,
  setPortfolioDetails,
  pausePortfolioBrand,
  reportPortfolioBrand,
  listMembers,
  role,
  push,
  replace,
  store,
} = vi.hoisted(() => ({
  getPortfolio: vi.fn(),
  getPortfolioWork: vi.fn(),
  setPortfolioDetails: vi.fn(),
  pausePortfolioBrand: vi.fn(),
  reportPortfolioBrand: vi.fn(),
  listMembers: vi.fn(),
  role: { canManage: true },
  push: vi.fn(),
  replace: vi.fn(),
  store: {
    brands: [] as { id: string; isDemo: boolean }[],
    loaded: true,
    setActiveBrand: vi.fn(),
  },
}));
vi.mock('@/lib/actions/portfolio', () => ({
  getPortfolio,
  setPortfolioDetails,
  pausePortfolioBrand,
  reportPortfolioBrand,
}));
vi.mock('@/lib/actions/portfolio-work', () => ({ getPortfolioWork }));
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

const work = (name: string, over: Partial<PortfolioWorkBrand> = {}): PortfolioWorkBrand => ({
  id: name.toLowerCase(),
  name,
  domain: `${name.toLowerCase()}.example`,
  logoUrl: null,
  clientGroup: null,
  ownerId: null,
  suggested: 2,
  toDo: 1,
  inProgress: 1,
  inReview: 0,
  done: 4,
  byAgents: 1,
  measured: 2,
  stuck: 0,
  failed: false,
  ...over,
});

const WORK = [
  work('Orkide', { suggested: 5, done: 10, byAgents: 6, stuck: 1, inReview: 2 }),
  work('Sedir', { suggested: 0, stuck: 3, ownerId: 'u1' }),
  work('Kivilcim'),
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
/** Save as a picture (#3892). */
const pictures = () =>
  container.querySelectorAll(`button[aria-label="${messages.cardImage.label}"]`);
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
  window.history.replaceState(null, '', '/');
  getPortfolio.mockReset().mockResolvedValue(BRANDS);
  getPortfolioWork.mockReset().mockResolvedValue(WORK);
  setPortfolioDetails.mockReset();
  pausePortfolioBrand.mockReset().mockResolvedValue({ outcome: 'done' });
  reportPortfolioBrand.mockReset().mockResolvedValue({ outcome: 'done' });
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
      '-2.6 since last week',
    );
    expect(sedir.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe(
      'Visibility by week: 50.0, 49.5, 49.5, 46.9',
    );
    expect(sedir.textContent).toContain('Dec 8');
    expect(container.querySelector('tr[data-brand="orkide"]')?.textContent).toContain(
      'No report yet',
    );
  });

  it('saves the figures and the table as pictures, on both tabs, and no empty table', async () => {
    await render();
    expect(pictures()).toHaveLength(2);
    // What a manager ticks and edits is no part of the picture.
    const kept = [...container.querySelectorAll('tr[data-brand="sedir"] td')].filter(
      (td) => !td.closest('[data-card-image="skip"]'),
    );
    expect(kept.some((td) => td.querySelector('button, input'))).toBe(false);
    window.history.replaceState(null, '', '/?tab=work');
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(pictures()).toHaveLength(2);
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
      { ...BRANDS[0], aiRevenue: { currency: 'USD', current: 12480.4, previous: 9984 } },
      { ...BRANDS[1], aiRevenue: { currency: null, current: 300, previous: 0 } },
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
    // Whole units, in the Analytics property's currency (00758).
    expect(cell('orkide').textContent).toBe('$12,480+25%');
    expect(cell('orkide').querySelector('[data-change]')?.getAttribute('aria-label')).toBe(
      '+25% against the weeks before',
    );
    // Nothing before to compare with, and no currency read yet: said, never guessed.
    expect(cell('sedir').textContent).toBe('300Currency not known yet');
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

  describe('bulk actions (growth plan item 20)', () => {
    const click = (el: Element) => act(async () => (el as HTMLElement).click());
    const tick = (id: string) =>
      click(container.querySelector(`tr[data-brand="${id}"] [data-action="portfolio.select"]`)!);
    const selectAll = () => click(container.querySelector('[data-action="portfolio.selectAll"]')!);
    const bar = () => container.querySelector('[data-testid="portfolio-bulk-bar"]');
    const dialog = () => document.body.querySelector<HTMLElement>('[data-slot="dialog-content"]');
    const line = (id: string) =>
      dialog()!.querySelector(`[data-testid="portfolio-bulk-brands"] [data-brand="${id}"]`);
    const button = (action: string) =>
      document.body.querySelector<HTMLButtonElement>(`[data-action="portfolio.bulk.${action}"]`)!;

    it('offers no ticking to an Analyst or a Viewer', async () => {
      role.canManage = false;
      await render();
      expect(container.querySelector('[data-action="portfolio.select"]')).toBeNull();
      expect(container.querySelector('[data-action="portfolio.selectAll"]')).toBeNull();
      expect(bar()).toBeNull();
    });

    it('ticks brands one by one, or all shown, without opening them', async () => {
      await render();
      expect(bar()).toBeNull();
      await tick('sedir');
      expect(push).not.toHaveBeenCalled();
      expect(bar()?.textContent).toContain('1 brand selected');
      await selectAll();
      expect(bar()?.textContent).toContain('3 brands selected');
      expect(
        container
          .querySelector('[data-action="portfolio.selectAll"]')
          ?.getAttribute('aria-checked'),
      ).toBe('true');
      // All ticked: the header's box clears them.
      await selectAll();
      expect(bar()).toBeNull();
    });

    it('clears the selection when a filter changes', async () => {
      getPortfolio.mockResolvedValue([
        { ...BRANDS[0], clientGroup: 'Acme Group' },
        ...BRANDS.slice(1),
      ]);
      await render();
      await selectAll();
      expect(bar()?.textContent).toContain('3 brands selected');
      await click(container.querySelector('[aria-label="Filter by client"]')!);
      const acme = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        (o) => o.textContent === 'Acme Group',
      )!;
      await act(async () => {
        acme.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      });
      await click(acme);
      expect(names()).toEqual(['Orkide']);
      expect(bar()).toBeNull();
    });

    it('asks before pausing, naming the count, and skips brands already paused', async () => {
      getPortfolio.mockResolvedValue([BRANDS[0], BRANDS[1], { ...BRANDS[2], isActive: false }]);
      pausePortfolioBrand.mockImplementation(async (id: string) =>
        id === 'kivilcim' ? { outcome: 'skipped' } : { outcome: 'done' },
      );
      await render();
      await selectAll();
      await click(button('pause'));
      expect(dialog()?.textContent).toContain('Pause tracking for 3 brands?');
      expect(document.body.querySelector('[data-testid="portfolio-bulk-skips"]')?.textContent).toBe(
        '1 brand is already paused and will be skipped.',
      );
      expect(button('confirm').textContent).toBe('Pause 2 brands');
      // Nothing changes before the confirmation.
      expect(pausePortfolioBrand).not.toHaveBeenCalled();

      await click(button('confirm'));
      expect(pausePortfolioBrand).toHaveBeenCalledTimes(3);
      expect(line('sedir')?.textContent).toContain('Paused');
      expect(line('kivilcim')?.textContent).toContain('Skipped: already paused');
      expect(dialog()?.querySelector('[data-testid="portfolio-bulk-summary"]')?.textContent).toBe(
        '2 done · 1 skipped · 0 failed',
      );

      await click(button('close'));
      expect(bar()).toBeNull();
      expect(container.querySelector('tr[data-brand="sedir"]')?.textContent).toContain('Paused');
      expect(container.querySelector('tr[data-brand="orkide"]')?.textContent).toContain('Paused');
    });

    it('changes nothing when the confirmation is cancelled', async () => {
      await render();
      await tick('orkide');
      await click(button('pause'));
      const cancel = [...dialog()!.querySelectorAll('button')].find(
        (b) => b.textContent === 'Cancel',
      )!;
      await click(cancel);
      expect(pausePortfolioBrand).not.toHaveBeenCalled();
      expect(bar()?.textContent).toContain('1 brand selected');
    });

    it('makes one report per brand with the chosen template, and shows it in Last report', async () => {
      await render();
      await tick('orkide');
      await tick('kivilcim');
      await click(button('report'));
      expect(dialog()?.textContent).toContain('Generate Weekly Visibility Summary for 2 brands?');
      // The Reports page's template cards, in their order.
      expect(
        [...dialog()!.querySelectorAll('[data-template]')].map((el) =>
          el.getAttribute('data-template'),
        ),
      ).toEqual(['weekly_visibility', 'executive_summary', 'citation_sources', 'board_report']);
      await click(dialog()!.querySelector('[data-template="citation_sources"]')!);
      expect(dialog()?.textContent).toContain('Generate Citation & Sources Report for 2 brands?');
      expect(dialog()?.textContent).toContain('Period: Last 30 days.');
      expect(button('confirm').textContent).toBe('Generate 2 reports');
      await click(button('confirm'));
      expect(reportPortfolioBrand.mock.calls).toEqual([
        ['kivilcim', 'citation_sources'],
        ['orkide', 'citation_sources'],
      ]);
      expect(line('orkide')?.textContent).toContain('Report made');
      await click(button('close'));
      expect(container.querySelector('tr[data-brand="orkide"]')?.textContent).not.toContain(
        'No report yet',
      );
    });

    it("shows each brand's failure beside the others' results, and goes on", async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      reportPortfolioBrand.mockImplementation(async (id: string) => {
        if (id === 'sedir') throw new Error('offline');
        if (id === 'kivilcim') return { outcome: 'failed', reason: 'notAllowed' };
        return { outcome: 'done' };
      });
      await render();
      await selectAll();
      await click(button('report'));
      await click(button('confirm'));
      spy.mockRestore();
      expect(reportPortfolioBrand).toHaveBeenCalledTimes(3);
      expect(line('sedir')?.textContent).toContain('Failed');
      expect(line('kivilcim')?.textContent).toContain('Failed: no access');
      expect(line('orkide')?.textContent).toContain('Report made');
      expect(dialog()?.querySelector('[data-testid="portfolio-bulk-summary"]')?.textContent).toBe(
        '1 done · 0 skipped · 2 failed',
      );
    });
  });
});

describe('Portfolio › Work (unified work, PR 7)', () => {
  const tab = (key: string) =>
    container.querySelector<HTMLButtonElement>(`[data-action="portfolio.tab.${key}"]`)!;
  const workNames = () =>
    [...container.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('p')?.textContent);

  it('opens on Visibility and reads no work until Work is picked', async () => {
    await render();
    expect(tab('visibility').getAttribute('aria-selected')).toBe('true');
    expect(getPortfolioWork).not.toHaveBeenCalled();
    await act(async () => tab('work').click());
    expect(getPortfolioWork).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe('?tab=work');
  });

  it('opens on Work from the address, stuck brands first, with the totals', async () => {
    window.history.replaceState(null, '', '/?tab=work');
    await render();
    expect(getPortfolio).not.toHaveBeenCalled();
    expect(workNames()).toEqual(['Sedir', 'Orkide', 'Kivilcim']);
    const totals = cards();
    expect(totals[0]).toContain('18');
    expect(totals[0]).toContain('8 by agents · 10 by the team');
    expect(totals[1]).toContain('7');
    expect(totals[1]).toContain('Suggested across 2 brands');
    expect(totals[2]).toContain('2');
    expect(totals[3]).toContain('4');
    expect(container.textContent).toContain('2 in review');
  });

  it("opens a brand's Actions summary from its row", async () => {
    window.history.replaceState(null, '', '/?tab=work');
    await render();
    await act(async () => container.querySelector<HTMLElement>('tr[data-brand="orkide"]')!.click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('orkide');
    expect(push).toHaveBeenCalledWith('/dashboard/action-center/actions?view=summary');
  });

  it('says so when the work cannot be read, and tries again', async () => {
    window.history.replaceState(null, '', '/?tab=work');
    getPortfolioWork.mockRejectedValueOnce(new Error('down'));
    await render();
    expect(container.textContent).toContain("Couldn't load the brands' work.");
    const retry = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => retry.click());
    expect(workNames()).toHaveLength(3);
  });
});
