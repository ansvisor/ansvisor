import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Brand Visibility's shared layout (the owner's mockup): the header, the run
 * line and the three tabs, which show at once and stay while the tab under
 * them changes; the tabs keep the filters they share, and what they read,
 * and the other tabs are prefetched once the open one is on screen.
 */

const nav = vi.hoisted(() => ({
  pathname: '/dashboard/insights',
  push: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push }),
  Link: ({
    href,
    children,
    prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean | null;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ refresh: nav.refresh }),
}));
const tracking = vi.hoisted(() => ({
  getTrackingWindow: vi.fn(),
  getJobStatus: vi.fn(),
  triggerTrackingCheck: vi.fn(),
  cancelTrackingJob: vi.fn(),
  getBrandPrompts: vi.fn(async () => []),
}));
vi.mock('@/lib/actions/tracking', () => tracking);
// The run line's read goes through the tabs' read route, beside theirs.
vi.mock('@/lib/visibility-reads', () => ({ getTrackingWindow: tracking.getTrackingWindow }));
const access = vi.hoisted(() => ({ isCloud: false, canManage: true, planId: 'starter' }));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ isCloud: access.isCloud, planId: access.planId }),
}));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: access.canManage }),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => unknown) => fn }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// The brand store keeps its state in localStorage, which this jsdom lacks.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, String(value)),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
  // Where the tab left last is kept (lib/visibility-address).
  const session = new Map<string, string>();
  Object.defineProperty(window, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => session.get(key) ?? null,
      setItem: (key: string, value: string) => session.set(key, String(value)),
      removeItem: (key: string) => session.delete(key),
      clear: () => session.clear(),
    },
  });
});

const { BrandVisibilityShellView } = await import('./shell');
const { TabHeaderActions, useBrandRead, useBrandVisibilityShell } = await import('./shell-context');
const { AnswersArrivingNote } = await import('./answers-arriving-note');
const { TabDateRange } = await import('./tab-date-range');
const { TabError } = await import('./tab-error');
const { CitationsSkeleton, MentionsSkeleton, OverviewSkeleton } = await import('./tab-skeleton');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { BrandFreshnessProvider } = await import('@/components/providers/brand-freshness-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const brand = {
  id: 'b1',
  name: 'Brewline Coffee',
  slug: 'brewline',
  domains: [],
  // The demo brand: its pages read its sample data like any brand's.
  isDemo: true,
};

const window1 = {
  anchored: null,
  activeRun: null,
  lastRunAt: new Date(Date.now() - 11 * 3600_000).toISOString(),
  nextRunAt: new Date(Date.now() + 13 * 3600_000).toISOString(),
};

/** A tab: it says when its figures are on screen, as the tabs do. */
function Tab({ label = 'TAB CONTENT', drawn = true }: { label?: string; drawn?: boolean }) {
  const { shown } = useBrandVisibilityShell();
  useEffect(() => {
    if (drawn) shown();
  }, [drawn, shown]);
  return (
    <>
      <TabHeaderActions>
        <button type="button">Export CSV</button>
      </TabHeaderActions>
      <p>{label}</p>
    </>
  );
}

async function render(path: string, tab: React.ReactNode = <Tab />, hidden: string[] = []) {
  const [pathname] = path.split('?');
  nav.pathname = pathname;
  window.history.replaceState(null, '', path);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MenuAccessProvider hidden={hidden} canManageMenus={false}>
          <BrandVisibilityShellView>{tab}</BrandVisibilityShellView>
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    );
  });
}

const tabLink = (name: string) =>
  [...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Visibility"] a')].find(
    (a) => a.textContent === name,
  )!;

beforeEach(() => {
  vi.useFakeTimers();
  tracking.getTrackingWindow.mockReset().mockResolvedValue(window1);
  nav.push.mockReset();
  nav.refresh.mockReset();
  access.isCloud = false;
  access.canManage = true;
  access.planId = 'starter';
  useBrandStore.setState({ brands: [brand as never], activeBrandId: 'b1', loaded: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
});

describe('Visibility’s header and tabs', () => {
  it('show at once, named Visibility, with the three tabs and the current one marked', async () => {
    tracking.getTrackingWindow.mockReturnValue(new Promise(() => {}));
    await render('/dashboard/mentions');
    expect(container.querySelector('h1')?.textContent).toBe('Visibility');
    expect(
      [...container.querySelectorAll('nav[aria-label="Visibility"] a')].map((a) => [
        a.textContent,
        a.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['Overview', null],
      ['Lost prompts', null],
      ['Mentions', 'page'],
      ['Citations', null],
    ]);
    // The tab is drawn under them while the run line's times are still on their way.
    expect(container.textContent).toContain('TAB CONTENT');
    expect(container.textContent).toContain('Brewline Coffee');
    expect(container.querySelector('[data-testid="run-line-loading"]')).not.toBeNull();
    // The skeleton is a div: no p may hold it (a hydration error in the browser).
    expect(container.querySelector('p [data-testid="run-line-loading"]')).toBeNull();
    expect(container.textContent).not.toContain('Answer Engine Insights');
    expect(container.textContent).not.toContain('Brand Visibility');
  });

  // The left menu has one line for Visibility: its tabs say which page shows.
  it('mark the tab shown as current, on each tab', async () => {
    for (const [path, tab] of [
      ['/dashboard/insights', 'Overview'],
      ['/dashboard/insights/lost', 'Lost prompts'],
      ['/dashboard/mentions', 'Mentions'],
      ['/dashboard/citations', 'Citations'],
    ] as const) {
      await render(path);
      expect(
        [...container.querySelectorAll('nav[aria-label="Visibility"] a[aria-current="page"]')].map(
          (a) => a.textContent,
        ),
        path,
      ).toEqual([tab]);
    }
  });

  it('leave off a tab whose section the person’s menu hides, as the menu does', async () => {
    await render('/dashboard/mentions', <Tab />, ['citations']);
    expect(
      [...container.querySelectorAll('nav[aria-label="Visibility"] a')].map((a) => a.textContent),
    ).toEqual(['Overview', 'Lost prompts', 'Mentions']);
    // Lost this week is a section of its own, though under the Overview's
    // address: hiding one leaves the other.
    await render('/dashboard/mentions', <Tab />, ['insights']);
    expect(
      [...container.querySelectorAll('nav[aria-label="Visibility"] a')].map((a) => a.textContent),
    ).toEqual(['Lost prompts', 'Mentions', 'Citations']);
    await render('/dashboard/mentions', <Tab />, ['insights-lost']);
    expect(
      [...container.querySelectorAll('nav[aria-label="Visibility"] a')].map((a) => a.textContent),
    ).toEqual(['Overview', 'Mentions', 'Citations']);
  });

  it('read the run line at once, beside the tab’s reads, and fill it in', async () => {
    await render('/dashboard/insights', <Tab drawn={false} />);
    // Not after the tab's reads: they are fetches, which run side by side.
    expect(tracking.getTrackingWindow).toHaveBeenCalledTimes(1);
    expect(tracking.getTrackingWindow).toHaveBeenCalledWith('b1');
    expect(container.textContent).toContain('Last run');
    expect(container.querySelector('[data-testid="run-line-loading"]')).toBeNull();
  });

  it('put the tab’s own actions on the tabs’ row, before Reports and Run All', async () => {
    await render('/dashboard/citations');
    const slot = container.querySelector('[data-testid="tab-actions"]')!;
    expect(slot.textContent).toBe('Export CSV');
    // On the tabs' row's right, not in the title's (the redesign's header).
    const actions = container.querySelector('[data-slot="visibility-actions"]')!;
    expect(actions.contains(slot)).toBe(true);
    expect(
      actions.parentElement!.contains(container.querySelector('nav[aria-label="Visibility"]')),
    ).toBe(true);
    expect(container.querySelector('h1')!.parentElement!.contains(slot)).toBe(false);
    // Reports is an icon named on hover, still the link to Reports.
    const reports = actions.querySelector<HTMLAnchorElement>('a[href="/dashboard/reports"]')!;
    expect(reports.getAttribute('aria-label')).toBe('Reports');
    expect(reports.textContent).toBe('');
    // A report's icon (a page with a chart), not a plain page.
    expect(reports.querySelector('svg')!.getAttribute('class')).toContain(
      'lucide-file-chart-column',
    );
    // The run buttons: admins and managers on a self-hosted install. Test
    // Single Prompt is an icon; Run All keeps its word, the one word button.
    const test = actions.querySelector<HTMLButtonElement>(
      'button[aria-label="Test Single Prompt"]',
    )!;
    expect(test.textContent).toBe('');
    const words = [...actions.querySelectorAll('button')].map((b) => b.textContent).filter(Boolean);
    expect(words).toEqual(['Export CSV', 'Run All']);
    // In that order: the tab's, Reports, Test Single Prompt, Run All.
    const order = [...actions.querySelectorAll('a, button')].map(
      (el) => el.getAttribute('aria-label') ?? el.textContent,
    );
    expect(order).toEqual(['Export CSV', 'Reports', 'Test Single Prompt', 'Run All']);
  });

  it('put the tab’s date range at the right of the tabs, before a divider and its actions', async () => {
    function Dated() {
      const [range, setRange] = useState<'7d' | '30d' | 'custom'>('7d');
      return (
        <>
          <TabDateRange
            value={range}
            presets={['7d', '30d', 'custom'] as const}
            onChange={setRange}
            from=""
            to=""
            onFromChange={() => {}}
            onToChange={() => {}}
          />
          <TabHeaderActions>
            <button type="button">Export CSV</button>
          </TabHeaderActions>
          <p>TAB CONTENT</p>
        </>
      );
    }
    await render('/dashboard/citations', <Dated />);
    const actions = container.querySelector('[data-slot="visibility-actions"]')!;
    const group = actions.querySelector<HTMLElement>('[role="group"][aria-label="Date Range"]')!;
    expect(group).not.toBeNull();
    // No label above it on the tabs' row; the group keeps the name.
    expect(actions.querySelector('label')).toBeNull();
    // The range, a thin divider, the tab's actions, then Reports.
    const order = [
      ...actions.querySelectorAll(
        '[role="group"], [data-slot="date-range-divider"], [data-testid="tab-actions"] button, a',
      ),
    ].map((el) =>
      el === group
        ? 'range'
        : el.matches('[data-slot="date-range-divider"]')
          ? 'divider'
          : (el.getAttribute('aria-label') ?? el.textContent),
    );
    expect(order).toEqual(['range', 'divider', 'Export CSV', 'Reports']);
    expect(
      actions.querySelector('[data-slot="date-range-divider"]')!.getAttribute('aria-hidden'),
    ).toBe('true');
    // Custom: its From and To stay in the tab, not on the tabs' row.
    const custom = [...group.querySelectorAll('button')].find((b) => b.textContent === 'Custom')!;
    await act(async () => custom.click());
    expect(custom.getAttribute('aria-pressed')).toBe('true');
    expect(actions.querySelector('[aria-label^="From:"]')).toBeNull();
    expect(container.querySelector('[aria-label^="From:"]')).not.toBeNull();
    expect(container.querySelector('[aria-label^="To:"]')).not.toBeNull();
  });

  it('name Reports and Test Single Prompt on hover', async () => {
    vi.useRealTimers();
    await render('/dashboard/insights');
    for (const name of ['Reports', 'Test Single Prompt']) {
      const icon = container.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
      const trigger = icon.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
      await act(async () => {
        trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        trigger.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        trigger.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
      expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe(name);
      await act(async () => {
        trigger.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
        trigger.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    }
    vi.useFakeTimers();
  });

  it('leave Run All to self-hosted installs', async () => {
    access.isCloud = true;
    await render('/dashboard/insights');
    expect(container.textContent).not.toContain('Run All');
    expect(container.querySelector('[aria-label="Test Single Prompt"]')).toBeNull();
    // Reports is for everyone.
    expect(container.querySelector('a[href="/dashboard/reports"]')).not.toBeNull();
  });
});

/**
 * A brand whose figures are old (lib/brand-freshness): paused, or no run in
 * 36 hours. The run line says the day of its last data, never "11h ago",
 * and the 24h range names that day.
 */
describe('a brand whose figures are old', () => {
  const NOW = new Date('2026-12-12T12:00:00Z');
  const old = {
    anchored: null,
    activeRun: null,
    lastRunAt: '2026-10-08T03:00:00Z',
    nextRunAt: '2026-12-13T03:00:00Z',
  };

  function Dated() {
    const [range, setRange] = useState<'24h' | '7d'>('24h');
    return (
      <>
        <TabDateRange value={range} presets={['24h', '7d'] as const} onChange={setRange} />
        <Tab />
      </>
    );
  }

  async function renderFresh() {
    nav.pathname = '/dashboard/insights';
    window.history.replaceState(null, '', '/dashboard/insights');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <BrandFreshnessProvider>
            <MenuAccessProvider hidden={[]} canManageMenus={false}>
              <BrandVisibilityShellView>
                <Dated />
              </BrandVisibilityShellView>
            </MenuAccessProvider>
          </BrandFreshnessProvider>
        </NextIntlClientProvider>,
      );
    });
  }

  beforeEach(() => {
    vi.setSystemTime(NOW);
    tracking.getTrackingWindow.mockReset().mockResolvedValue(old);
  });

  it('dates a paused brand by its last data, with tracking paused and no next run', async () => {
    useBrandStore.setState({ brands: [{ ...brand, isDemo: false, isActive: false } as never] });
    await renderFresh();
    expect(container.textContent).toContain('Last data Oct 8');
    expect(container.textContent).toContain('tracking paused');
    expect(container.textContent).not.toContain('Last run');
    expect(container.textContent).not.toContain('next run in');
    const day = container.querySelector('[data-preset="24h"]');
    expect(day?.textContent).toBe('Last data: Oct 8');
  });

  it('dates a brand with no run in 36 hours, its next run still said', async () => {
    useBrandStore.setState({ brands: [{ ...brand, isDemo: false, isActive: true } as never] });
    await renderFresh();
    expect(container.textContent).toContain('Last data Oct 8');
    expect(container.textContent).toContain('next run in');
    expect(container.textContent).not.toContain('tracking paused');
  });

  it('leaves a brand with a run last night as it is', async () => {
    tracking.getTrackingWindow.mockResolvedValue({
      ...old,
      lastRunAt: '2026-12-12T01:00:00Z',
    });
    useBrandStore.setState({ brands: [{ ...brand, isDemo: false, isActive: true } as never] });
    await renderFresh();
    expect(container.textContent).toContain('Last run');
    expect(container.textContent).not.toContain('Last data');
    expect(container.querySelector('[data-preset="24h"]')?.textContent).toBe('24h');
  });
});

describe('Run All', () => {
  afterEach(() => tracking.getBrandPrompts.mockReset().mockResolvedValue([]));

  const button = (name: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    )!;

  it('asks first, saying what it runs, and starts only on Run All in the question', async () => {
    tracking.getBrandPrompts.mockResolvedValue([
      {
        id: 'p1',
        text: 'a',
        platforms: ['chatgpt-web', 'perplexity-web'],
        models: [],
        regions: ['US', 'TR'],
      },
      { id: 'p2', text: 'b', platforms: ['chatgpt-web'], models: [], regions: [] },
    ] as never);
    tracking.triggerTrackingCheck.mockReset().mockResolvedValue({ jobId: 'j1' });
    // The started job's progress isn't this test's: it never answers.
    tracking.getJobStatus.mockReset().mockReturnValue(new Promise(() => {}));
    await render('/dashboard/insights');
    await act(async () => button('Run All').click());
    const dialog = document.body.querySelector('[data-slot="run-all-dialog"]')!;
    expect(dialog.textContent).toContain('Run every prompt now?');
    expect(dialog.textContent).toContain('2 prompts on 2 platforms');
    expect(dialog.textContent).toContain('ChatGPT, Perplexity');
    expect(dialog.textContent).toContain('Up to 5 answers');
    expect(tracking.triggerTrackingCheck).not.toHaveBeenCalled();

    await act(async () =>
      dialog.querySelector<HTMLButtonElement>('[data-action="runAll.confirm"]')!.click(),
    );
    expect(tracking.triggerTrackingCheck).toHaveBeenCalledWith('b1');
    // The job this browser saved is gone before the next test.
    window.localStorage.clear();
  });

  it('starts nothing when the question is cancelled', async () => {
    tracking.triggerTrackingCheck.mockReset();
    await render('/dashboard/insights');
    await act(async () => button('Run All').click());
    await act(async () =>
      document.body.querySelector<HTMLButtonElement>('[data-action="runAll.cancel"]')!.click(),
    );
    expect(document.body.querySelector('[data-slot="run-all-dialog"]')).toBeNull();
    expect(tracking.triggerTrackingCheck).not.toHaveBeenCalled();
  });

  it('can’t start with no active prompt', async () => {
    tracking.getBrandPrompts.mockResolvedValue([]);
    await render('/dashboard/insights');
    await act(async () => button('Run All').click());
    const dialog = document.body.querySelector('[data-slot="run-all-dialog"]')!;
    expect(dialog.textContent).toContain('There are no active prompts to run.');
    expect(
      dialog.querySelector<HTMLButtonElement>('[data-action="runAll.confirm"]')!.disabled,
    ).toBe(true);
  });
});

/**
 * While a run brings answers in, the band says how many are in of those
 * expected, as Tracked Prompts does, and a tab with nothing to show says the
 * same in place of "No data".
 */
describe('answers on their way', () => {
  afterEach(() => window.localStorage.clear());

  /** A tab with nothing to show yet: the note while a run goes on. */
  function Empty() {
    const { arriving } = useBrandVisibilityShell();
    return <div data-testid="empty-tab">{arriving ? <AnswersArrivingNote /> : 'No data'}</div>;
  }
  const tab = () => container.querySelector('[data-testid="empty-tab"]')!.textContent;
  const job = (current: number, total: number) => {
    window.localStorage.setItem(
      'aeo:tracking-job',
      JSON.stringify({ jobId: 'j1', brandId: 'b1', startedAt: Date.now() }),
    );
    tracking.getJobStatus.mockReset().mockResolvedValue({
      status: 'active',
      progress: { current, total },
      result: null,
      failedReason: null,
    });
  };

  it('counts the brand’s first answers in the band and the tab', async () => {
    tracking.getTrackingWindow.mockResolvedValue({ ...window1, lastRunAt: null });
    job(16, 300);
    await render('/dashboard/mentions', <Empty />);
    await act(async () => {});
    expect(container.textContent).toContain('Your first answers are arriving (16 of 300)');
    expect(tab()).toBe(
      'Your first answers are arriving (16 of 300). This fills in when tracking finishes.',
    );
  });

  it('says new answers are arriving for a brand that has some', async () => {
    job(3, 40);
    await render('/dashboard/citations', <Empty />);
    await act(async () => {});
    expect(tab()).toBe(
      'New answers are arriving (3 of 40). The numbers here update when tracking finishes.',
    );
  });

  it('says so for a run this browser didn’t start, without a count, and nothing without a run', async () => {
    tracking.getTrackingWindow.mockResolvedValue({
      ...window1,
      activeRun: { startedAt: new Date().toISOString(), source: 'cron' },
    });
    await render('/dashboard/insights', <Empty />);
    expect(tab()).toBe('New answers are arriving. The numbers here update when tracking finishes.');
    tracking.getTrackingWindow.mockResolvedValue(window1);
    act(() => root.unmount());
    root = createRoot(container);
    await render('/dashboard/insights', <Empty />);
    expect(tab()).toBe('No data');
  });
});

describe('the old addresses', () => {
  it('open their tab, and keep their query as it is', async () => {
    for (const [path, tab] of [
      ['/dashboard/insights?range=7d&model=chatgpt-web', 'Overview'],
      ['/dashboard/mentions?tab=perception&range=90d&platform=claude&q=latte', 'Mentions'],
      ['/dashboard/citations?preset=all&platform=perplexity-web&scope=all', 'Citations'],
    ] as const) {
      await render(path);
      expect(tabLink(tab).getAttribute('aria-current'), path).toBe('page');
      expect(`${window.location.pathname}${window.location.search}`).toBe(path);
    }
  });
});

describe('Product Visibility, the fourth tab', () => {
  const tabs = () =>
    [...container.querySelectorAll('nav[aria-label="Visibility"] a')].map((a) => [
      a.textContent,
      a.getAttribute('href'),
      a.getAttribute('aria-current'),
    ]);
  const withBrand = async (
    brandFields: object,
    planId = 'growth',
    path = '/dashboard/insights',
    hidden: string[] = [],
  ) => {
    access.planId = planId;
    useBrandStore.setState({
      brands: [{ ...brand, ...brandFields } as never],
      activeBrandId: 'b1',
      loaded: true,
    });
    await render(path, <Tab />, hidden);
  };

  it('shows for a brand in Shopping mode on a plan with it, on its old address', async () => {
    await withBrand({ shoppingModeEnabled: true });
    expect(tabs()).toEqual([
      ['Overview', '/dashboard/insights', 'page'],
      ['Lost prompts', '/dashboard/insights/lost', null],
      ['Mentions', '/dashboard/mentions', null],
      ['Citations', '/dashboard/citations', null],
      // Named Products on the tab (the redesign), as the menu's entry.
      ['Products', '/dashboard/shopping', null],
    ]);
  });

  it('shows for an e-commerce brand whose Shopping mode is still off', async () => {
    await withBrand({ shoppingModeEnabled: false, siteType: 'ecommerce' });
    expect(tabs().map(([name]) => name)).toContain('Products');
  });

  it('is not there when the member’s menu hides Product Visibility', async () => {
    await withBrand({ shoppingModeEnabled: true }, 'growth', '/dashboard/insights', ['shopping']);
    expect(tabs().map(([name]) => name)).toEqual([
      'Overview',
      'Lost prompts',
      'Mentions',
      'Citations',
    ]);
  });

  it('is not there for another brand, or on a plan without it', async () => {
    await withBrand({ shoppingModeEnabled: false, siteType: 'b2b' });
    expect(tabs().map(([name]) => name)).toEqual([
      'Overview',
      'Lost prompts',
      'Mentions',
      'Citations',
    ]);
    await withBrand({ shoppingModeEnabled: true }, 'starter');
    expect(tabs().map(([name]) => name)).toEqual([
      'Overview',
      'Lost prompts',
      'Mentions',
      'Citations',
    ]);
  });

  it('is the current tab on its address, keeps its view, and carries no filter to the others', async () => {
    await withBrand({ shoppingModeEnabled: true }, 'growth', '/dashboard/shopping?tab=readiness');
    expect(tabs()).toEqual([
      ['Overview', '/dashboard/insights', null],
      ['Lost prompts', '/dashboard/insights/lost', null],
      ['Mentions', '/dashboard/mentions', null],
      ['Citations', '/dashboard/citations', null],
      ['Products', '/dashboard/shopping?tab=readiness', 'page'],
    ]);
  });
});

describe('switching tabs', () => {
  it('keeps the date range, engine, country and topic', async () => {
    await render('/dashboard/insights?range=7d&model=chatgpt-web%2Cgpt-5-chat-latest&topic=t1');
    expect(tabLink('Mentions').getAttribute('href')).toBe(
      '/dashboard/mentions?range=7d&platform=chatgpt-web&topic=t1',
    );
    expect(tabLink('Citations').getAttribute('href')).toBe(
      '/dashboard/citations?preset=7d&platform=chatgpt-web%2Cgpt-5-chat-latest&topic=t1',
    );
  });

  it('follows the filters the tab changed since, which it keeps in the address', async () => {
    await render('/dashboard/mentions');
    // Nothing picked yet: Citations opens on its own default.
    expect(tabLink('Citations').getAttribute('href')).toBe('/dashboard/citations');
    // The tab writes its filters without telling the router (url-state.ts).
    window.history.replaceState(null, '', '/dashboard/mentions?range=90d&platform=claude&topic=t2');
    act(() => {
      tabLink('Citations').click();
    });
    expect(nav.push).toHaveBeenCalledWith(
      '/dashboard/citations?preset=90d&platform=claude&topic=t2',
    );

    // Pointed at or focused, the link itself is up to date too.
    await act(async () => {
      tabLink('Overview').focus();
    });
    expect(tabLink('Overview').getAttribute('href')).toBe(
      '/dashboard/insights?range=90d&model=claude&topic=t2',
    );
  });
});

describe('the other tabs', () => {
  const prefetchOf = (name: string) => tabLink(name).getAttribute('data-prefetch');

  it('are prefetched once the open tab’s figures are on screen, not before', async () => {
    await render('/dashboard/mentions', <Tab drawn={false} />);
    expect([prefetchOf('Overview'), prefetchOf('Mentions'), prefetchOf('Citations')]).toEqual([
      'false',
      'false',
      'false',
    ]);

    await render('/dashboard/mentions', <Tab />);
    // The open tab is already here.
    expect([prefetchOf('Overview'), prefetchOf('Mentions'), prefetchOf('Citations')]).toEqual([
      'true',
      'false',
      'true',
    ]);
  });
});

describe('what a tab read', () => {
  /** A tab showing a read it keeps for the brand. */
  function Reading({ read }: { read: (brandId: string) => Promise<string> }) {
    const value = useBrandRead('topics', 'b1', read);
    return <p data-testid="kept">{value ?? 'LOADING'}</p>;
  }
  const kept = () => container.querySelector('[data-testid="kept"]')?.textContent;

  it('shows at once when the tab is opened again, and is read again quietly', async () => {
    const first = vi.fn(async () => 'Espresso, Filter');
    await render('/dashboard/insights', <Reading read={first} />);
    expect(kept()).toBe('Espresso, Filter');

    // Another tab, then back: the layout stayed, and so did what was read.
    await render('/dashboard/mentions', <Tab />);
    let answer: (value: string) => void = () => {};
    const again = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    await render('/dashboard/insights', <Reading read={again} />);
    expect(kept()).toBe('Espresso, Filter');
    expect(again).toHaveBeenCalledWith('b1');

    await act(async () => answer('Espresso, Filter, Cold brew'));
    expect(kept()).toBe('Espresso, Filter, Cold brew');
  });

  it('keeps what was read when the read again fails', async () => {
    await render('/dashboard/insights', <Reading read={async () => 'Espresso'} />);
    await render('/dashboard/mentions', <Tab />);
    await render(
      '/dashboard/insights',
      <Reading read={() => Promise.reject(new Error('offline'))} />,
    );
    expect(kept()).toBe('Espresso');
  });
});

describe('Visibility left for another page', () => {
  function Reading({ read }: { read: (brandId: string) => Promise<string> }) {
    const value = useBrandRead('topics', 'b1', read);
    return <p data-testid="kept">{value ?? 'LOADING'}</p>;
  }
  const kept = () => container.querySelector('[data-testid="kept"]')?.textContent;

  it('shows what it read at once when opened again, and reads it again quietly', async () => {
    await render('/dashboard/insights', <Reading read={async () => 'Espresso, Filter'} />);
    expect(kept()).toBe('Espresso, Filter');

    // Prompts: the layout is gone, and with it the tabs.
    act(() => root.unmount());
    root = createRoot(container);

    let answer: (value: string) => void = () => {};
    const again = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    await render('/dashboard/insights', <Reading read={again} />);
    expect(kept()).toBe('Espresso, Filter');
    expect(again).toHaveBeenCalledWith('b1');
    await act(async () => answer('Espresso, Filter, Cold brew'));
    expect(kept()).toBe('Espresso, Filter, Cold brew');
  });

  it('keeps the address the tab was left on, as its filters change', async () => {
    window.sessionStorage.clear();
    await render('/dashboard/insights');
    const { rememberedVisibilityAddress } = await import('@/lib/visibility-address');
    expect(rememberedVisibilityAddress('b1')).toEqual({ tab: 'overview', search: '' });

    // The tab writes its filters into the address (url-state.ts).
    const { writeUrlParams } = await import('@/lib/url-state');
    act(() => writeUrlParams({ range: '90d', stage: 'choose' }));
    expect(rememberedVisibilityAddress('b1')).toEqual({
      tab: 'overview',
      search: '?range=90d&stage=choose',
    });
  });
});

describe('a tab that breaks', () => {
  it('says so with Retry, under the header and tabs that stay', async () => {
    const reset = vi.fn();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      '/dashboard/mentions',
      <TabError error={new Error('boom')} reset={reset} title="Couldn't load the mentions" />,
    );
    expect(container.querySelector('h1')?.textContent).toBe('Visibility');
    expect(tabLink('Overview')).toBeDefined();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn't load the mentions",
    );
    const retry = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!;
    await act(async () => retry.click());
    expect(reset).toHaveBeenCalledTimes(1);
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('the tabs’ skeletons', () => {
  it('say they are loading, shaped like each tab, and never say there is no data', async () => {
    for (const [Skeleton, id] of [
      [OverviewSkeleton, 'overview-skeleton'],
      [MentionsSkeleton, 'mentions-skeleton'],
      [CitationsSkeleton, 'citations-skeleton'],
    ] as const) {
      await render('/dashboard/insights', <Skeleton />);
      const shown = container.querySelector(`[data-testid="${id}"]`)!;
      expect(shown.getAttribute('role')).toBe('status');
      expect(shown.getAttribute('aria-busy')).toBe('true');
      expect(shown.textContent).toBe('Loading…');
      expect(container.textContent).not.toMatch(/No (tracking )?data|No results|No citations/);
    }
  });
});
