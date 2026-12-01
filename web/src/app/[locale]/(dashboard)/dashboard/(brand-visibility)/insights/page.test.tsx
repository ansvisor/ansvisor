import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { InsightsData, InsightsSection, InsightsSectionsData } from '@/lib/actions/tracking';

/**
 * Brand Visibility's Overview tab while its data loads, and when a read
 * fails (the owner's ask): the skeleton until the read is back, never "No
 * tracking data yet" before it; a failed read says so with Retry; a section
 * whose own read failed isn't shown as "none". Its reads go out side by
 * side, and opened again it shows what it read at once.
 */

const actions = vi.hoisted(() => ({
  getInsightsData: vi.fn(),
  getInsightsSections: vi.fn(),
  getBrandFilterOptions: vi.fn(async () => ({ regions: [], models: [] })),
  getInsightsOpportunities: vi.fn(async () => ({
    suggestions: [],
    trackedTopicIds: [],
    contentUsage: null,
  })),
  exportPromptResults: vi.fn(),
  getTopics: vi.fn(async () => []),
}));
vi.mock('@/lib/visibility-reads', () => ({
  getInsightsData: actions.getInsightsData,
  getInsightsSections: actions.getInsightsSections,
  getBrandFilterOptions: actions.getBrandFilterOptions,
  getInsightsOpportunities: actions.getInsightsOpportunities,
  getTopics: actions.getTopics,
  // Data health's own read: nothing tracked, so its card shows its empty state.
  getDataHealth: async () => ({ rows: [], expected: 0, received: 0, missing: 0, percent: null }),
}));
vi.mock('@/lib/actions/tracking', () => ({ exportPromptResults: actions.exportPromptResults }));
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => null }));
// What the page tells Chat's side panel, last.
const chatPage = vi.hoisted(() => ({ last: undefined as unknown }));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPageContext: (page: unknown) => {
    chatPage.last = page;
  },
}));
const plan = vi.hoisted(() => ({ isCloud: true }));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ isCloud: plan.isCloud }),
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
// The sections themselves have their own tests: here, which of them shows.
vi.mock('./_kpi-cards', () => ({ KpiRows: () => <div>KPI CARDS</div> }));
vi.mock('./_summary-line', () => ({ SummaryLine: () => <p>SUMMARY</p> }));
vi.mock('./_trend-card', () => ({ TrendCard: () => <div>TREND</div> }));
vi.mock('./_leaderboard', () => ({ Leaderboard: () => <div>LEADERBOARD</div> }));
vi.mock('./_platform-table', () => ({ PlatformTable: () => <div>PLATFORMS</div> }));
vi.mock('./_why-changed', () => ({ WhyChanged: () => <div>WHY</div> }));
vi.mock('./_topic-heatmap', () => ({ TopicHeatmap: () => <div>TOPICS</div> }));
vi.mock('./_opportunities', () => ({ Opportunities: () => <div>OPPORTUNITIES</div> }));
vi.mock('./_metric-breakdown-sheet', () => ({ MetricBreakdownSheet: () => null }));
// The ChatGPT Business Hub card reads for itself: with BUSINESS_HUB_ENABLED off
// it reads nothing, so a Supabase client asked for here is a failure.
const supabaseAsked = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => {
    supabaseAsked();
    throw new Error('read with BUSINESS_HUB_ENABLED off');
  },
}));
vi.mock('./_formula-dialog', () => ({
  FormulaDialog: () => <button type="button">Formulas</button>,
}));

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
});

const { default: InsightsPage } = await import('./page');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { useMenuStateStore } = await import('@/stores/use-menu-state-store');
const { BrandVisibilityShellContext } = await import('@/components/brand-visibility/shell-context');
const { createReadCache } = await import('@/components/brand-visibility/read-cache');
type Shell = import('@/components/brand-visibility/shell-context').BrandVisibilityShell;

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function insights(overrides: Partial<InsightsData> = {}): InsightsData {
  return {
    summary: {
      avgVisibilityScore: 52,
      totalMentions: 214,
      totalCitations: 96,
      positiveSentimentPct: 71,
      totalResults: 120,
      lastCheckedAt: '2026-11-04T08:00:00.000Z',
      platformBreakdown: [],
      visibilityChange: null,
      mentionsChange: null,
      citationsChange: null,
      prevMentions: null,
      prevCitations: null,
      sentimentChange: null,
      citationRate: null,
      citationRateChange: null,
      negativeSentimentPct: null,
    } as unknown as InsightsData['summary'],
    competitors: {
      brands: [{ name: 'Brewline' }, { name: 'Crema Club' }],
      providerRows: [],
    } as unknown as InsightsData['competitors'],
    sov: { overallSov: 0, overallSovChange: null, byPlatform: [], trend: [] },
    trackedPrompts: { activeInPeriod: 12, quotaUsed: 12, quotaLimit: 50 },
    hasAnyData: true,
    trend: null,
    comparison: null,
    coverage: null,
    kpiSeries: null,
    platformChanges: null,
    platforms: null,
    whyChanged: null,
    trendMarkers: null,
    topicCompetitors: null,
    failedSections: [],
    trackingWindow: null,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

/** Visibility's shared layout, as far as the tab sees it: here, what it keeps. */
function shellWith(over: Partial<Shell> = {}): Shell {
  return {
    actionsSlot: undefined,
    dateRangeSlot: undefined,
    refreshes: 0,
    isRunning: false,
    arriving: false,
    reportRunWindow: () => {},
    reportData: () => {},
    cache: createReadCache(),
    shown: () => {},
    ...over,
  };
}

async function render(shell?: Shell) {
  const page = (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <InsightsPage />
    </NextIntlClientProvider>
  );
  await act(async () => {
    root.render(
      shell ? (
        <BrandVisibilityShellContext.Provider value={shell}>
          {page}
        </BrandVisibilityShellContext.Provider>
      ) : (
        page
      ),
    );
  });
}

/** The tab closed and opened again, under the same layout. */
async function reopen(shell: Shell) {
  act(() => root.unmount());
  root = createRoot(container);
  await render(shell);
}

const retryButton = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry');

beforeEach(() => {
  plan.isCloud = true;
  useMenuStateStore.setState({ read: null });
  actions.getInsightsData.mockReset();
  // By default a section read again fails again.
  actions.getInsightsSections.mockReset();
  actions.getInsightsSections.mockImplementation(
    async (_brand: string, _opts: unknown, asked: InsightsSection[]) => sectionsRead({}, asked),
  );
  actions.getTopics.mockClear();
  actions.getBrandFilterOptions.mockClear();
  actions.getInsightsOpportunities.mockClear();
  window.history.replaceState(null, '', '/dashboard/insights');
  useBrandStore.setState({
    brands: [{ id: 'b1', name: 'Brewline Coffee', slug: 'brewline', domains: [] } as never],
    activeBrandId: 'b1',
    loaded: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

// The owner's plan (2026-11-16, item 8): Overview has no list, so it sends no rows; its range,
// platform, region and topic are its chips, and the side panel adds its URL's state.
describe("what Chat's side panel sees of Overview", () => {
  it('sends its chips and no view of rows', async () => {
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(chatPage.last).toMatchObject({ pageName: expect.any(String) });
    expect(chatPage.last).not.toHaveProperty('view');
  });
});

describe('the Overview tab while it loads', () => {
  it('shows its skeleton until the read is back, never an empty state', async () => {
    let answer: (data: InsightsData) => void = () => {};
    actions.getInsightsData.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render();
    expect(container.querySelector('[data-testid="overview-skeleton"]')).not.toBeNull();
    expect(container.textContent).not.toContain('No tracking data yet');
    expect(container.textContent).not.toContain('No results');

    await act(async () => answer(insights()));
    expect(container.querySelector('[data-testid="overview-skeleton"]')).toBeNull();
    expect(container.textContent).toContain('KPI CARDS');
  });

  it('sends its reads side by side: the figures, the filters’ choices and topics, the Opportunities card', async () => {
    // None of them answers: every read is out before any is back.
    actions.getInsightsData.mockReturnValue(new Promise(() => {}));
    actions.getBrandFilterOptions.mockReturnValueOnce(new Promise(() => {}));
    actions.getTopics.mockReturnValueOnce(new Promise(() => {}));
    actions.getInsightsOpportunities.mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(1);
    expect(actions.getBrandFilterOptions).toHaveBeenCalledWith('b1');
    expect(actions.getTopics).toHaveBeenCalledWith('b1');
    expect(actions.getInsightsOpportunities).toHaveBeenCalledWith('b1');
    // The figures' read asks for neither the choices nor the card: they don't depend on the window.
    expect(actions.getInsightsData.mock.calls[0][1]).toMatchObject({ anchor24h: true });
  });

  it('shows the Opportunities card from its own read', async () => {
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(container.textContent).toContain('OPPORTUNITIES');
  });

  it('says there is no data only once the read came back with none', async () => {
    actions.getInsightsData.mockResolvedValue(
      insights({
        hasAnyData: false,
        summary: { ...insights().summary, totalResults: 0 },
      }),
    );
    await render();
    expect(container.textContent).toContain('No tracking data yet');
  });
});

// The redesign: the date range at the right of Visibility's tabs, and under the tabs
// compact buttons with their name inside ("Region: All") instead of a label above each.
describe('the Overview’s filters', () => {
  const trigger = (name: string) =>
    container.querySelector<HTMLElement>(`[role="combobox"][aria-label="${name}"]`);

  it('are compact buttons named Topic, Region and AI model, showing All', async () => {
    actions.getTopics.mockResolvedValueOnce([{ id: 't1', name: 'Espresso' }] as never);
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    for (const name of ['Topic', 'Region', 'AI Model']) {
      const button = trigger(name)!;
      expect(button, name).not.toBeNull();
      // Its name, then the choice (then the select's arrow).
      expect(button.querySelector('[data-slot="select-value"]')!.textContent).toBe('All');
      expect(button.textContent!.startsWith(`${name}:All`)).toBe(true);
      expect(button.className).toContain('h-8');
    }
    // In that order, and with no label above them.
    expect(
      [...container.querySelectorAll('[role="combobox"]')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Topic', 'Region', 'AI Model']);
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).not.toContain(
      'Region',
    );
  });

  it('leave Topic out when the brand has no topics, and show the value picked', async () => {
    window.history.replaceState(null, '', '/dashboard/insights?region=us');
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(trigger('Topic')).toBeNull();
    expect(trigger('Region')!.textContent).toMatch(/^Region:.*United States/);
  });

  it('put the date range on Visibility’s tabs row, with no label, and keep it working', async () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    actions.getInsightsData.mockResolvedValue(insights());
    await render(shellWith({ dateRangeSlot: slot }));
    const group = slot.querySelector<HTMLElement>('[role="group"][aria-label="Date Range"]')!;
    expect(group).not.toBeNull();
    expect(slot.querySelector('label')).toBeNull();
    expect(container.querySelector('[role="group"][aria-label="Date Range"]')).toBeNull();
    expect(group.querySelector('[aria-pressed="true"]')!.textContent).toBe('24h');
    const sevenDays = [...group.querySelectorAll('button')].find((b) => b.textContent === '7d')!;
    await act(async () => sevenDays.click());
    expect(window.location.search).toBe('?range=7d');
    expect(actions.getInsightsData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ anchor24h: false }),
    );
    slot.remove();
  });
});

// UX-12: on the cloud the daily run asks the prompts, and there is no Run button.
describe('the Overview tab with no data yet', () => {
  const empty = () =>
    insights({ hasAnyData: false, summary: { ...insights().summary, totalResults: 0 } });
  const link = (text: string) =>
    [...container.querySelectorAll('a')].find((a) => a.textContent === text);
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === text);

  it('says on the cloud when answers arrive, and links to Tracked Prompts to add some', async () => {
    actions.getInsightsData.mockResolvedValue(empty());
    await render(shellWith({ runAll: vi.fn() }));
    expect(container.textContent).toContain(
      'Your first answers arrive within a day of adding prompts.',
    );
    expect(container.textContent).not.toContain('Run your prompts');
    expect(link('Add prompts')?.getAttribute('href')).toBe('/dashboard/prompts/tracked');
    expect(button('Run Prompts Now')).toBeUndefined();
  });

  it('links to the waiting prompts when the brand has some', async () => {
    useMenuStateStore.setState({
      read: { key: 'k', brandId: 'b1', at: 0, state: { waitingPrompts: 2 } as never },
    });
    actions.getInsightsData.mockResolvedValue(empty());
    await render();
    expect(container.textContent).toContain('2 prompts are waiting because your plan is full');
    expect(link('See waiting prompts')?.getAttribute('href')).toBe(
      '/dashboard/prompts/tracked?status=waiting',
    );
    expect(link('Add prompts')).toBeUndefined();
  });

  it('ignores another brand’s waiting prompts', async () => {
    useMenuStateStore.setState({
      read: { key: 'k', brandId: 'b2', at: 0, state: { waitingPrompts: 2 } as never },
    });
    actions.getInsightsData.mockResolvedValue(empty());
    await render();
    expect(link('Add prompts')).toBeDefined();
  });

  it('keeps the Run button on a self-hosted install', async () => {
    plan.isCloud = false;
    const runAll = vi.fn();
    actions.getInsightsData.mockResolvedValue(empty());
    await render(shellWith({ runAll }));
    expect(container.textContent).toContain('Run your prompts');
    expect(link('Add prompts')).toBeUndefined();
    await act(async () => button('Run Prompts Now')!.click());
    expect(runAll).toHaveBeenCalled();
  });
});

describe('the ChatGPT Business Hub card', () => {
  it('isn’t there, and reads nothing, while BUSINESS_HUB_ENABLED is off', async () => {
    vi.stubEnv('BUSINESS_HUB_ENABLED', '');
    actions.getInsightsData.mockResolvedValue(
      insights({ whyChanged: { status: 'steady' } as unknown as InsightsData['whyChanged'] }),
    );
    await render();
    await act(async () => {});
    expect(container.textContent).toContain('WHY');
    expect(container.querySelector('[data-testid="business-hub-card"]')).toBeNull();
    expect(container.textContent).not.toContain('ChatGPT Business Hub');
    expect(supabaseAsked).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});

/** Lets the page's own second read of the failed sections run (at most 3.5 s later). */
async function afterAutoRetry() {
  await act(async () => {
    vi.advanceTimersByTime(3_500);
  });
  await act(async () => {});
}

/** What reading some sections again gives: these fields, and these sections failed again. */
function sectionsRead(
  sections: InsightsSectionsData['sections'],
  failedSections: InsightsSection[] = [],
  over: Partial<InsightsSectionsData> = {},
): InsightsSectionsData {
  return { sections, failedSections, samePromptComparison: null, trackingWindow: null, ...over };
}

const twoBrands = {
  brands: [{ name: 'Brewline' }, { name: 'Crema Club' }],
  providerRows: [],
} as unknown as InsightsData['competitors'];

describe('a failed read', () => {
  it('says so with Retry, not "No tracking data yet", and Retry reads again', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    actions.getInsightsData.mockRejectedValueOnce(new Error('statement timeout'));
    await render();
    expect(container.textContent).toContain("Couldn't load the overview");
    expect(container.textContent).not.toContain('No tracking data yet');
    expect(container.textContent).not.toContain('KPI CARDS');

    actions.getInsightsData.mockResolvedValueOnce(insights());
    await act(async () => retryButton()!.click());
    expect(actions.getInsightsData).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('KPI CARDS');
    expect(retryButton()).toBeUndefined();
    spy.mockRestore();
  });

  it('of the competitors isn’t shown as "No competitors tracked yet"', async () => {
    actions.getInsightsData.mockResolvedValue(
      insights({
        competitors: { brands: [], providerRows: [] } as unknown as InsightsData['competitors'],
        failedSections: ['competitors', 'platforms'],
      }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    // Read again by itself first: loading, nothing said yet.
    expect(container.querySelector('[data-slot="insights-section-retrying"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Some sections couldn't load");
    await afterAutoRetry();
    vi.useRealTimers();
    // Only the failed sections were read again, not the whole page.
    expect(actions.getInsightsData).toHaveBeenCalledTimes(1);
    expect(actions.getInsightsSections).toHaveBeenCalledTimes(1);
    expect(actions.getInsightsSections).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ anchor24h: true, samePrompts: true }),
      ['competitors', 'platforms'],
    );
    expect(container.textContent).toContain("Couldn't load the competitor comparison");
    expect(container.textContent).not.toContain('No competitors tracked yet');
    // The rest of the tab is there, and says some of it couldn't load.
    expect(container.textContent).toContain('KPI CARDS');
    expect(container.textContent).toContain("Some sections couldn't load");
  });

  it('of the trend isn’t shown as "no trend data"', async () => {
    actions.getInsightsData.mockResolvedValue(insights({ failedSections: ['trend'] }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    expect(container.textContent).not.toContain("Couldn't load the visibility trend");
    await afterAutoRetry();
    vi.useRealTimers();
    expect(container.textContent).toContain("Couldn't load the visibility trend");
    expect(container.textContent).not.toContain('TREND');
    expect(container.textContent).toContain('LEADERBOARD');
  });

  it('reads only the failed sections again by itself, keeps the rest, and says nothing when that read works', async () => {
    actions.getInsightsData.mockResolvedValueOnce(
      insights({
        competitors: { brands: [], providerRows: [] } as unknown as InsightsData['competitors'],
        whyChanged: { status: 'steady' } as unknown as InsightsData['whyChanged'],
        failedSections: ['competitors', 'trend'],
      }),
    );
    actions.getInsightsSections.mockResolvedValueOnce(
      sectionsRead({ competitors: twoBrands, trend: null }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    expect(container.querySelector('[data-slot="insights-section-retrying"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Couldn't load");
    await afterAutoRetry();
    vi.useRealTimers();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(1);
    expect(actions.getInsightsSections).toHaveBeenCalledWith('b1', expect.anything(), [
      'competitors',
      'trend',
    ]);
    expect(container.querySelector('[data-slot="insights-section-retrying"]')).toBeNull();
    expect(container.textContent).not.toContain("Couldn't load");
    expect(container.textContent).not.toContain("Some sections couldn't load");
    // The section read again is in, and what had worked is still there.
    expect(container.textContent).toContain('LEADERBOARD');
    expect(container.textContent).toContain('WHY');
    expect(container.textContent).toContain('KPI CARDS');
  });

  it('waits 2 to 3.5 seconds before reading again, so open tabs don’t read in step', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(1);
    actions.getInsightsData.mockResolvedValue(insights({ failedSections: ['trend'] }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    await act(async () => {
      vi.advanceTimersByTime(3_400);
    });
    expect(actions.getInsightsSections).not.toHaveBeenCalled();
    await afterAutoRetry();
    vi.useRealTimers();
    random.mockRestore();
    expect(actions.getInsightsSections).toHaveBeenCalledTimes(1);
  });

  it('reads again by itself only once', async () => {
    actions.getInsightsData.mockResolvedValue(insights({ failedSections: ['trend'] }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    await afterAutoRetry();
    await afterAutoRetry();
    vi.useRealTimers();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(1);
    expect(actions.getInsightsSections).toHaveBeenCalledTimes(1);
  });

  it('reads only the failed sections again on Retry, too', async () => {
    actions.getInsightsData.mockResolvedValue(insights({ failedSections: ['trend'] }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    await afterAutoRetry();
    vi.useRealTimers();
    expect(container.textContent).toContain("Couldn't load the visibility trend");

    let answer: (read: InsightsSectionsData) => void = () => {};
    actions.getInsightsSections.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await act(async () => retryButton()!.click());
    // Loading while it reads.
    expect(container.querySelector('[data-slot="insights-section-retrying"]')).not.toBeNull();
    await act(async () => answer(sectionsRead({ trend: null })));
    expect(actions.getInsightsData).toHaveBeenCalledTimes(1);
    expect(actions.getInsightsSections).toHaveBeenCalledTimes(2);
    expect(actions.getInsightsSections).toHaveBeenLastCalledWith('b1', expect.anything(), [
      'trend',
    ]);
    expect(container.textContent).not.toContain("Couldn't load");
  });

  it('doesn’t read the failed sections again once a newer read is sent', async () => {
    const shell = shellWith();
    actions.getInsightsData.mockResolvedValueOnce(insights({ failedSections: ['trend'] }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render(shell);
    // A run's refresh: the page is read again before the timer fires.
    actions.getInsightsData.mockResolvedValueOnce(insights());
    await render({ ...shell, refreshes: 1 });
    await afterAutoRetry();
    vi.useRealTimers();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(2);
    expect(actions.getInsightsSections).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Couldn't load");
  });

  it('reads the whole page again when a run finished in between (a new 24h window)', async () => {
    const window = (lastRunAt: string) =>
      ({
        anchored: null,
        activeRun: null,
        lastRunAt,
        nextRunAt: null,
      }) as InsightsData['trackingWindow'];
    actions.getInsightsData
      .mockResolvedValueOnce(
        insights({ failedSections: ['trend'], trackingWindow: window('2026-11-04T08:00:00Z') }),
      )
      .mockResolvedValueOnce(insights({ trackingWindow: window('2026-11-05T08:00:00Z') }));
    actions.getInsightsSections.mockResolvedValueOnce(
      sectionsRead({ trend: null }, [], { trackingWindow: window('2026-11-05T08:00:00Z') }),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await render();
    await afterAutoRetry();
    vi.useRealTimers();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("Couldn't load");
  });
});

describe('opened again under the same layout', () => {
  it('shows the figures it read at once, reads them again quietly, and tells the layout', async () => {
    const shown = vi.fn();
    const shell = shellWith({ shown });
    actions.getInsightsData.mockResolvedValueOnce(insights());
    await render(shell);
    expect(container.textContent).toContain('KPI CARDS');
    expect(shown).toHaveBeenCalled();

    // Back on the tab: the figures before the read is back, no skeleton, no overlay.
    let answer: (data: InsightsData) => void = () => {};
    actions.getInsightsData.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await reopen(shell);
    expect(container.querySelector('[data-testid="overview-skeleton"]')).toBeNull();
    expect(container.textContent).toContain('KPI CARDS');
    expect(container.querySelector('.opacity-60')).toBeNull();
    expect(actions.getInsightsData).toHaveBeenCalledTimes(2);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => answer(insights({ failedSections: ['trend'] })));
    await afterAutoRetry();
    vi.useRealTimers();
    expect(container.textContent).toContain("Couldn't load the visibility trend");
  });

  it('keeps the figures when the quiet read fails', async () => {
    const shell = shellWith();
    actions.getInsightsData.mockResolvedValueOnce(insights());
    await render(shell);
    actions.getInsightsData.mockRejectedValueOnce(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await reopen(shell);
    expect(container.textContent).toContain('KPI CARDS');
    expect(container.textContent).not.toContain("Couldn't load the overview");
    warn.mockRestore();
  });

  it('doesn’t show another brand’s figures', async () => {
    const shell = shellWith();
    actions.getInsightsData.mockResolvedValueOnce(insights());
    await render(shell);
    act(() => root.unmount());
    root = createRoot(container);
    useBrandStore.setState({
      brands: [{ id: 'b2', name: 'Crema Club', slug: 'crema', domains: [] } as never],
      activeBrandId: 'b2',
    });
    actions.getInsightsData.mockReturnValueOnce(new Promise(() => {}));
    await render(shell);
    expect(container.querySelector('[data-testid="overview-skeleton"]')).not.toBeNull();
    expect(actions.getInsightsData).toHaveBeenLastCalledWith('b2', expect.anything());
  });
});

describe('on the demo brand', () => {
  it('shows the demo’s figures, read like any brand’s', async () => {
    useBrandStore.setState({
      brands: [
        {
          id: 'demo',
          name: 'Brewline Coffee',
          slug: 'brewline',
          domains: [],
          isDemo: true,
        } as never,
      ],
      activeBrandId: 'demo',
    });
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(actions.getInsightsData).toHaveBeenCalledWith('demo', expect.anything());
    expect(container.textContent).toContain('KPI CARDS');
    expect(container.textContent).not.toContain('No tracking data yet');
  });
});
