import { act, type ReactNode } from 'react';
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
/** The alerts' reads: nothing to say, unless a test says otherwise. */
const alerts = vi.hoisted(() => ({ getBrandChanges: vi.fn(), getRivalSignals: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => ({
  getInsightsData: actions.getInsightsData,
  getInsightsSections: actions.getInsightsSections,
  getBrandFilterOptions: actions.getBrandFilterOptions,
  getInsightsOpportunities: actions.getInsightsOpportunities,
  getTopics: actions.getTopics,
  // The cards' "N open actions" (lib/insights-kpi-actions.ts): none here.
  getOpenActionCountsByKpi: async () => ({}),
  getVisibilityGoal: async () => ({ goal: null, scoreTarget: null }),
  readUserBrandState: (...args: unknown[]) => userState.readUserBrandState(...args),
  // The cards' other reads, each with tests of its own: they answer nothing here.
  getBrandChanges: () => alerts.getBrandChanges(),
  getRivalSignals: () => alerts.getRivalSignals(),
  getThisMonthWork: async () => ({ ok: false }),
  getBusinessHubCard: vi.fn(),
  getInsightsAnswers: vi.fn(),
  getInsightsBreakdown: vi.fn(),
  getLocationQuota: vi.fn(async () => null),
  // Data health's own read: nothing tracked, so its card shows its empty state.
  getDataHealth: async () => ({
    rows: [],
    expected: 0,
    received: 0,
    caughtUp: 0,
    missing: 0,
    percent: null,
  }),
  getRepeatGaps: async () => ({ gaps: [], noOverview: [] }),
  getRunProgress: async () => null,
  // The first times in AI have their own tests: none here.
  getFirstTimes: async () => ({ times: null, closed: false, open: false }),
}));
vi.mock('@/lib/actions/tracking', () => ({ exportPromptResults: actions.exportPromptResults }));
// The Export menu's background exports (00633): none here.
vi.mock('@/lib/actions/answer-exports', () => ({
  listAnswerExports: vi.fn(async () => ({ ok: true, exports: [] })),
  startAnswerExport: vi.fn(),
  estimateAnswerExport: vi.fn(async () => ({ ok: true, answers: 0, bytes: 0 })),
  cancelAnswerExport: vi.fn(),
  retryAnswerExport: vi.fn(),
  answerExportDownloadUrl: vi.fn(),
}));
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => null }));
// Whether the brand's figures are old (lib/brand-freshness): current unless a test says so.
const fresh = vi.hoisted(() => ({
  value: { stale: false, paused: false, lastDataAt: null as string | null },
  day: null as string | null,
}));
vi.mock('@/components/providers/brand-freshness-provider', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useBrandFreshness: () => fresh.value,
  useStaleDay: () => fresh.day,
  useStaleRangeLabel: () => (fresh.day ? `Last data: ${fresh.day}` : undefined),
}));
// What the page tells Chat's side panel, last; and the panel itself, where a test gives one.
const chatPage = vi.hoisted(() => ({ last: undefined as unknown }));
const chatPanel = vi.hoisted(() => ({
  current: null as null | {
    available: boolean;
    open: boolean;
    fill: (text: string) => void;
    toggle: () => void;
  },
}));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPageContext: (page: unknown) => {
    chatPage.last = page;
  },
  useChatPanel: () => chatPanel.current,
}));
// Create content writes a content suggestion and its draft: never from these tests.
vi.mock('@/lib/actions/content', () => ({
  generateOpportunitiesOnDemand: vi.fn(),
  getGenerationJobStatus: vi.fn(),
  getOpportunity: vi.fn(),
}));
vi.mock('@/lib/actions/content-drafts', () => ({
  createContentDraft: vi.fn(),
  importContentPage: vi.fn(),
  startAgentWriting: vi.fn(),
  getContentDraft: vi.fn(),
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
// The person's own UI state: whether they hid "What to do first".
const userState = vi.hoisted(() => ({
  hidden: {} as Record<string, string | null>,
  readUserBrandState: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
}));
vi.mock('@/lib/actions/user-brand-state', () => ({
  hideCard: userState.hideCard,
  showCard: userState.showCard,
}));
// The sections themselves have their own tests: here, which of them shows.
vi.mock('./_kpi-cards', () => ({ KpiRows: () => <div>KPI CARDS</div> }));
vi.mock('./_summary-line', () => ({
  SummaryLine: ({ trailing }: { trailing?: ReactNode }) => <p>SUMMARY{trailing}</p>,
}));
vi.mock('./_trend-card', () => ({ TrendCard: () => <div>TREND</div> }));
vi.mock('./_rivals-card', () => ({ RivalsCard: () => <div>RIVALS</div> }));
vi.mock('./_share-of-voice-card', () => ({ ShareOfVoiceCard: () => <div>SOV</div> }));
// The leaderboard's props, as the page last gave them.
const leaderboard = vi.hoisted(() => ({
  props: null as null | { competitorsHref?: (competitorId?: string) => string },
}));
vi.mock('./_leaderboard', () => ({
  Leaderboard: (props: { competitorsHref?: (competitorId?: string) => string }) => {
    leaderboard.props = props;
    return <div>LEADERBOARD</div>;
  },
}));
vi.mock('./_platform-table', () => ({ PlatformTable: () => <div>PLATFORMS</div> }));
vi.mock('./_why-changed', () => ({ WhyChanged: () => <div>WHY</div> }));
vi.mock('./_rival-alerts', () => ({
  useRivalAlerts: (_: string, result?: { ok: boolean }) => ({
    passed: result?.ok ? {} : null,
    overtook: null,
  }),
  RivalAlerts: ({ alerts }: { alerts: { passed: object | null } }) =>
    alerts.passed ? <div>RIVAL ALERTS</div> : null,
}));
vi.mock('./_value-cards', () => ({
  ValueCards: () => (
    <div>
      THIS MONTH<span>EARNED</span>
    </div>
  ),
  // The cards stand at the top here; their placement for a new brand has its own tests.
  useValueCardsEarly: () => null,
}));
vi.mock('./_topic-heatmap', () => ({ TopicHeatmap: () => <div>TOPICS</div> }));
// The Opportunities card, with what the page last gave it.
const opportunitiesCard = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('./_opportunities', () => ({
  Opportunities: (props: Record<string, unknown>) => {
    opportunitiesCard.props = props;
    return <div>OPPORTUNITIES</div>;
  },
}));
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
const { RoleContext } = await import('@/components/providers/role-provider');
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

/** The signed-in person's role: an analyst, unless a test says otherwise. */
let role: 'admin' | 'manager' | 'analyst' = 'analyst';

async function render(shell?: Shell) {
  const page = (
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <RoleContext.Provider value={{ role }}>
        <InsightsPage />
      </RoleContext.Provider>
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
  fresh.value = { stale: false, paused: false, lastDataAt: null };
  fresh.day = null;
  plan.isCloud = true;
  role = 'analyst';
  chatPanel.current = null;
  opportunitiesCard.props = null;
  useMenuStateStore.setState({ read: null });
  alerts.getBrandChanges.mockReset().mockResolvedValue({ ok: false });
  alerts.getRivalSignals.mockReset().mockResolvedValue({ ok: false });
  window.localStorage.removeItem('ansvisor:room:overview-highlights:b1');
  actions.getInsightsData.mockReset();
  // By default a section read again fails again.
  actions.getInsightsSections.mockReset();
  actions.getInsightsSections.mockImplementation(
    async (_brand: string, _opts: unknown, asked: InsightsSection[]) => sectionsRead({}, asked),
  );
  actions.getTopics.mockClear();
  actions.getBrandFilterOptions.mockClear();
  actions.getInsightsOpportunities.mockClear();
  userState.hidden = {};
  window.localStorage.removeItem('ansvisor:first-moves-open:b1');
  userState.readUserBrandState.mockReset();
  userState.readUserBrandState.mockImplementation(async () => ({
    navSeen: {},
    focus: [],
    hidden: userState.hidden,
  }));
  userState.hideCard.mockReset();
  userState.hideCard.mockResolvedValue({ ok: true });
  userState.showCard.mockReset();
  userState.showCard.mockResolvedValue({ ok: true });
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
    // Plan v3 items 4 and 5: the month's work, then what we earned you, under the figures (owner, 29 Dec 2026).
    const text = container.textContent ?? '';
    expect(text.indexOf('THIS MONTH')).toBeGreaterThan(-1);
    expect(text.indexOf('THIS MONTH')).toBeLessThan(text.indexOf('EARNED'));
    expect(text.indexOf('THIS MONTH')).toBeGreaterThan(text.indexOf('KPI CARDS'));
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

  it('reads the alerts beside the figures, so they come with the page and not after it', async () => {
    let answer: (data: InsightsData) => void = () => {};
    actions.getInsightsData.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    alerts.getRivalSignals.mockResolvedValue({ ok: true });
    await render();
    expect(alerts.getRivalSignals).toHaveBeenCalledTimes(1);
    expect(alerts.getBrandChanges).toHaveBeenCalledTimes(1);
    await act(async () => answer(insights()));
    expect(container.textContent).toContain('RIVAL ALERTS');
    expect(alerts.getRivalSignals).toHaveBeenCalledTimes(1);
  });

  it('keeps the alerts’ last height free while they are still being read', async () => {
    const room = () =>
      container.querySelector<HTMLElement>('[aria-hidden][style*="height: 132px"]');
    window.localStorage.setItem('ansvisor:room:overview-highlights:b1', '132');
    let answer: (read: { ok: boolean }) => void = () => {};
    alerts.getRivalSignals.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(container.textContent).toContain('KPI CARDS');
    expect(room()).not.toBeNull();
    await act(async () => answer({ ok: true }));
    expect(room()).toBeNull();
    expect(container.textContent).toContain('RIVAL ALERTS');
  });

  it('keeps no room for alerts whose read failed', async () => {
    window.localStorage.setItem('ansvisor:room:overview-highlights:b1', '132');
    alerts.getRivalSignals.mockRejectedValue(new Error('timeout'));
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(container.querySelector('[style*="height: 132px"]')).toBeNull();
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

  it('are compact buttons named Compare with, Topic, Region and AI model, showing All', async () => {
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
    ).toEqual(['Compare with', 'Topic', 'Region', 'AI Model']);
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

  // Development plan 03: a page-wide funnel stage, named as Share of funnel names it.
  it('narrow every card to a funnel stage, kept in the address and told to Chat', async () => {
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    const group = container.querySelector<HTMLElement>(
      '[role="group"][aria-label="Funnel stage"]',
    )!;
    expect(group).not.toBeNull();
    const buttons = [...group.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'All',
      'Learn · TOFU',
      'Compare · MOFU',
      'Choose · BOFU',
    ]);
    expect(group.querySelector('[aria-pressed="true"]')!.textContent).toBe('All');
    expect(actions.getInsightsData.mock.calls[0][1]).not.toHaveProperty('stage', expect.anything());
    // Before the selects: the order the mockup draws.
    expect(
      group.compareDocumentPosition(
        container.querySelector('[role="combobox"][aria-label="Region"]')!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await act(async () => buttons[3].click());
    expect(window.location.search).toBe('?stage=choose');
    expect(actions.getInsightsData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ stage: 'choose', checkUnfiltered: true }),
    );
    expect(group.querySelector('[aria-pressed="true"]')!.textContent).toBe('Choose · BOFU');
    expect(chatPage.last).toMatchObject({
      filters: expect.arrayContaining([{ key: 'stage', label: 'Choose · BOFU', value: 'choose' }]),
    });

    await act(async () => buttons[0].click());
    expect(window.location.search).toBe('');
    expect(actions.getInsightsData.mock.lastCall![1]).toMatchObject({ stage: undefined });
  });

  it('open on the stage in the address, and on all for one they don’t know', async () => {
    window.history.replaceState(null, '', '/dashboard/insights?stage=compare');
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(actions.getInsightsData.mock.calls[0][1]).toMatchObject({ stage: 'compare' });
    expect(
      container.querySelector('[data-slot="stage-filter"] [aria-pressed="true"]')!.textContent,
    ).toBe('Compare · MOFU');

    act(() => root.unmount());
    root = createRoot(container);
    actions.getInsightsData.mockClear();
    window.history.replaceState(null, '', '/dashboard/insights?stage=buy');
    await render();
    expect(actions.getInsightsData.mock.calls[0][1]).toMatchObject({ stage: undefined });
  });

  it('compare with the period in the address, and with the previous one without it', async () => {
    window.history.replaceState(
      null,
      '',
      '/dashboard/insights?range=7d&compare=custom&cfrom=2025-01-01&cto=2025-01-14',
    );
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(actions.getInsightsData.mock.calls[0][1]).toMatchObject({
      compareTo: { kind: 'custom', dayFrom: '2025-01-01', dayTo: '2025-01-14' },
    });
    // The read couldn't compare them: it says so, and "What to do first" stays out.
    expect(container.querySelector('[data-slot="compared-line"]')!.textContent).toContain(
      'Pick both days',
    );
    expect(window.location.search).toContain('cfrom=2025-01-01');
    expect(window.location.search).toContain('cto=2025-01-14');

    act(() => root.unmount());
    root = createRoot(container);
    actions.getInsightsData.mockClear();
    // An old link's ?compare= is none of the choices.
    window.history.replaceState(null, '', '/dashboard/insights?range=7d&compare=all');
    await render();
    expect(actions.getInsightsData.mock.calls[0][1]).not.toHaveProperty('compareTo');
    expect(container.querySelector('[data-slot="compared-line"]')).toBeNull();
    expect(window.location.search).not.toContain('compare');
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

// ─── What to do first (the owner's mockup, 1 Dec 2026) ─────────────────────

/** A brand on the leaderboard, as the comparison reads it. */
const ranked = (name: string, score: number, extra: Record<string, unknown> = {}) => ({
  name,
  score,
  scoreChange: null,
  visiblePrompts: 40,
  promptCount: 50,
  totalMentions: 10,
  isOwnBrand: false,
  competitorId: name.toLowerCase().replace(/\s/g, '-'),
  ...extra,
});
const own = (score: number) =>
  ranked('Brewline Coffee', score, { isOwnBrand: true, competitorId: undefined });
/** Mentioned in `m` of a topic's 100 answers: a score of 0.6 × m. */
const named = (m: number) => ({
  mentionAnswers: m,
  citationAnswers: 0,
  sumInvPosition: 0,
  positionCount: 0,
});

/** The figures the band reads: the leaderboard, its platforms, the trend and Topics vs competitors. */
function withFirstMoves(
  brands = [ranked('Profound', 45.9), ranked('Peec AI', 33.2), own(27.4), ranked('Scrunch', 20.9)],
) {
  return insights({
    competitors: {
      brands,
      providerRows: [
        { provider: 'ChatGPT', 'Brewline Coffee': 11, 'Peec AI': 40, Profound: 30 },
        { provider: 'Gemini', 'Brewline Coffee': 37, 'Peec AI': 39, Profound: 30 },
      ],
    } as unknown as InsightsData['competitors'],
    platforms: [
      { name: 'ChatGPT', status: 'ok', change: 0.1 },
      { name: 'Gemini', status: 'ok', change: -1.4 },
    ] as unknown as InsightsData['platforms'],
    trend: {
      entities: [
        { key: 'you', name: 'Brewline Coffee', isOwnBrand: true },
        { key: 'profound', name: 'Profound', isOwnBrand: false },
      ],
      points: [{ date: '2026-11-30', day: '2026-11-30', values: { you: 27.4, profound: 45.9 } }],
      summary: { rate: 27.4, prevRate: 27.3, change: 0.1, prevFrom: null, prevTo: null },
      pinned: [],
    } as unknown as InsightsData['trend'],
    topicCompetitors: [
      {
        topicId: 't1',
        name: 'Open Source AEO',
        prompts: 5,
        answers: 100,
        brand: named(70),
        competitors: { profound: named(30) },
      },
      {
        topicId: 't2',
        name: 'Conversational search',
        prompts: 5,
        answers: 100,
        brand: named(1),
        competitors: { profound: named(100) },
      },
    ],
  });
}

/** Two suggested prompts in a topic not tracked yet: Opportunities' first item. */
const suggested = (id: string) => ({
  id,
  text: `Prompt ${id}`,
  topicId: 't9',
  topicName: 'AI Citations',
  estVolume: 8000,
  relevance: 0.9,
});

describe('what to do first', () => {
  const band = () => container.querySelector('[data-slot="first-moves"]');
  const moves = () => [...container.querySelectorAll('[data-slot="first-move"]')];
  const action = (name: string) =>
    container.querySelector<HTMLButtonElement>(`button[data-action="visibility.${name}"]`);

  beforeEach(() => {
    // The band starts as one line (12 Dec 2026): these look inside it, opened before.
    userState.hidden = { 'first-moves-open': null };
    // The mock's own type has room for no suggestion (an empty list).
    actions.getInsightsOpportunities.mockResolvedValueOnce({
      suggestions: [suggested('a'), suggested('b')],
      trackedTopicIds: ['t1', 't2'],
      contentUsage: null,
    } as never);
  });

  it('sits under the filters, above the KPI cards, with the summary line in it', async () => {
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(band()).not.toBeNull();
    expect(band()!.textContent).toContain('SUMMARY');
    // The summary line is the band's now, not a line of its own.
    expect(container.textContent!.match(/SUMMARY/g)).toHaveLength(1);
    const cards = [...container.querySelectorAll('div')].find(
      (d) => d.textContent === 'KPI CARDS',
    )!;
    expect(band()!.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('is the dated summary line alone for a brand whose figures are old: no goal, no moves (owner, 11 Dec 2026)', async () => {
    fresh.value = { stale: true, paused: true, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    const stale = container.querySelector('[data-slot="first-moves-stale"]');
    expect(stale?.textContent).toBe('SUMMARY');
    expect(band()).toBeNull();
    expect(container.querySelector('[data-slot="first-moves-goal"]')).toBeNull();
    expect(moves()).toHaveLength(0);
  });

  it('sets the next goal as Competitors does: the brand above, the points to go and how far you are', async () => {
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    const goal = container.querySelector('[data-slot="first-moves-goal"]')!;
    expect(goal.getAttribute('data-goal')).toBe('pass');
    expect(goal.querySelector('h2')!.textContent).toBe('Pass Peec AI for #2');
    expect(goal.textContent).toContain("You're #3 of 4 at 27.4/100 · 5.8 more to reach 33.2");
    expect(goal.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('83');
    expect(goal.textContent).toContain('#3 You · 27.4');
    expect(goal.textContent).toContain('#2 Peec AI · 33.2');
  });

  it('names the period the goal is set over, as Competitors does', async () => {
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    const goal = container.querySelector('[data-slot="first-moves-goal"]')!;
    expect(goal.textContent).toContain('Your next goal · last 24 hours');
    expect(goal.textContent).not.toContain('with your filters');
  });

  it('says a filtered goal is the filters’ (Competitors has none)', async () => {
    window.history.replaceState(null, '', '/dashboard/insights?range=30d&region=us');
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    const goal = container.querySelector('[data-slot="first-moves-goal"]')!;
    expect(goal.textContent).toContain('Your next goal · last 30 days · with your filters');
  });

  it('opens Competitors on the same range, a competitor too', async () => {
    window.history.replaceState(
      null,
      '',
      '/dashboard/insights?range=custom&from=2026-11-01&to=2026-11-15',
    );
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(leaderboard.props!.competitorsHref!()).toBe(
      '/dashboard/competitors?preset=custom&from=2026-11-01&to=2026-11-15',
    );
    expect(leaderboard.props!.competitorsHref!('c1')).toBe(
      '/dashboard/competitors?competitor=c1&preset=custom&from=2026-11-01&to=2026-11-15',
    );
  });

  it('gives an admin three moves in order, each with one button', async () => {
    role = 'admin';
    chatPanel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(moves().map((move) => move.getAttribute('data-move'))).toEqual([
      'platform',
      'topic',
      'opportunity',
    ]);
    expect(moves()[0].textContent).toContain('Close your ChatGPT gap');
    expect(moves()[0].textContent).toContain(
      'ChatGPT names you in 11% of prompts, Gemini in 37% · your lever for #2',
    );
    expect(moves()[1].textContent).toContain('Win “Conversational search”');
    expect(moves()[1].textContent).toContain('You 0.6 · Profound 60.0 · your biggest topic gap');
    expect(moves()[2].textContent).toContain('Track the “AI Citations” prompts');
    expect(moves()[2].textContent).toContain("2 prompts you don't track");
    // No search volume on the move: guessed for a new brand, it can read
    // absurdly high (owner, 12 Dec 2026).
    expect(moves()[2].textContent).not.toContain('/mo');
    expect(action('firstMovesPlan')!.textContent).toBe('Build my plan');
    expect(action('firstMovesContent')!.textContent).toBe('Create content');
    expect(action('firstMovesTrack')!.textContent).toBe('Review & track');
  });

  it('Build my plan puts the goal and its platform in Chat’s box, unsent, as on Competitors', async () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.current = { available: true, open: false, fill, toggle };
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    await act(async () => action('firstMovesPlan')!.click());
    const text = fill.mock.lastCall![0] as string;
    expect(text).toContain(
      "On Competitors Peec AI is #2 with a Visibility score of 33.2/100; we're on 27.4, 5.8 behind.",
    );
    expect(text).toContain('On ChatGPT, answers name Peec AI in 40% of our prompts and us in 11%.');
    expect(text).toContain('Build me a plan to pass them');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('Review & track opens the item on Opportunities, and a tracked item leaves the moves', async () => {
    role = 'manager';
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    await act(async () => action('firstMovesTrack')!.click());
    expect(opportunitiesCard.props!.openRequest).toEqual({ key: 't9', n: 1 });
    await act(async () => action('firstMovesTrack')!.click());
    expect(opportunitiesCard.props!.openRequest).toEqual({ key: 't9', n: 2 });

    const onHandled = opportunitiesCard.props!.onHandled as (ids: string[]) => void;
    await act(async () => onHandled(['a', 'b']));
    expect(moves().map((move) => move.getAttribute('data-move'))).toEqual(['platform', 'topic']);
  });

  it('leaves writing content and tracking to admins and managers', async () => {
    chatPanel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(moves().map((move) => move.getAttribute('data-move'))).toEqual(['platform']);
  });

  describe('a single move', () => {
    const list = () => container.querySelector('[data-slot="first-moves-list"]')!;

    it('sits in the middle of its column, not at the top (owner, 12 Dec 2026)', async () => {
      chatPanel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(moves()).toHaveLength(1);
      expect(list().className).toContain('min-[1100px]:justify-center');
    });

    it('but two moves stay at the top', async () => {
      role = 'manager';
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      const onHandled = opportunitiesCard.props!.onHandled as (ids: string[]) => void;
      await act(async () => onHandled(['a', 'b']));
      expect(moves()).toHaveLength(2);
      expect(list().className).not.toContain('justify-center');
    });
  });

  it('at #1 is to stay #1, with how far behind the nearest rival is', async () => {
    actions.getInsightsData.mockResolvedValue(
      withFirstMoves([own(50.1), ranked('Profound', 45.9), ranked('Peec AI', 33.2)]),
    );
    await render();
    const goal = container.querySelector('[data-slot="first-moves-goal"]')!;
    expect(goal.querySelector('h2')!.textContent).toBe('Stay #1');
    expect(goal.textContent).toContain(
      "You're #1 of 3 · the nearest rival, Profound, is 4.2 behind",
    );
    // Nobody above, and an analyst neither writes content nor tracks: no moves to list.
    expect(container.querySelector('[data-slot="first-moves-list"]')).toBeNull();
  });

  it('is the shared dark goal card, the first move’s button the one that shines', async () => {
    chatPanel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(band()!.hasAttribute('data-goal-card')).toBe(true);
    expect(band()!.querySelectorAll('.glow-shine')).toHaveLength(1);
    expect(band()!.querySelector('[data-slot="first-move"] button')!.className).toContain(
      'glow-shine',
    );
  });

  it('is the summary line alone without a goal or a move', async () => {
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(band()).toBeNull();
    expect(container.textContent).toContain('SUMMARY');
  });

  describe('one line until the person opens it', () => {
    const hidden = () => container.querySelector('[data-slot="first-moves-hidden"]');
    const hide = () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Hide suggestions"]');
    /** The page closed and opened again: the band's own read, Opportunities', comes once. */
    const again = async () => {
      act(() => root.unmount());
      root = createRoot(container);
      actions.getInsightsOpportunities.mockResolvedValueOnce({
        suggestions: [suggested('a'), suggested('b')],
        trackedTopicIds: ['t1', 't2'],
        contentUsage: null,
      } as never);
      await render();
    };

    it('starts as one line with no choice kept, and Show suggestions opens it and keeps it', async () => {
      userState.hidden = {};
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(userState.readUserBrandState).toHaveBeenCalledWith('b1');
      expect(band()).toBeNull();
      expect(container.querySelector('[data-slot="first-moves-goal"]')).toBeNull();
      expect(container.textContent).not.toContain('Your next goal');
      // Folded, it keeps the band's dark goal card, narrower, with the summary line.
      expect(hidden()!.hasAttribute('data-goal-card')).toBe(true);
      expect(hidden()!.textContent).toContain('SUMMARY');
      expect(action('firstMovesShow')!.textContent).toBe('Show suggestions');
      await act(async () => action('firstMovesShow')!.click());
      expect(userState.hideCard).toHaveBeenCalledWith('b1', 'first-moves-open', null);
      expect(hidden()).toBeNull();
      expect(band()).not.toBeNull();
      expect(document.activeElement).toBe(hide());
    });

    it('stays open on the next visit when the person opened it', async () => {
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(band()).not.toBeNull();
      expect(hidden()).toBeNull();
      expect(container.querySelector('[data-slot="first-moves-goal"]')).not.toBeNull();
    });

    it('Hide folds the whole band, the goal too, into the summary line, kept for the person', async () => {
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(hide()!.getAttribute('data-action')).toBe('visibility.firstMovesHide');
      // The button sits in the band's own corner, not over the section's eye.
      expect(band()!.className.split(' ')).toContain('relative');
      await act(async () => hide()!.click());
      expect(userState.showCard).toHaveBeenCalledWith('b1', 'first-moves-open');
      expect(band()).toBeNull();
      expect(container.querySelector('[data-slot="first-moves-goal"]')).toBeNull();
      expect(container.textContent).not.toContain('Your next goal');
      expect(hidden()!.textContent).toContain('SUMMARY');
      expect(container.textContent!.match(/SUMMARY/g)).toHaveLength(1);
      // The keyboard lands on what brings it back.
      expect(document.activeElement).toBe(action('firstMovesShow'));
    });

    it('stays one line on the next visit when the person hid it', async () => {
      // As hidden before it started as one line, too.
      userState.hidden = { 'first-moves': null };
      window.localStorage.setItem('ansvisor:first-moves-open:b1', '0');
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(band()).toBeNull();
      expect(hidden()).not.toBeNull();
    });

    it('is one line before the kept choice is read, unless this browser knows it open', async () => {
      userState.readUserBrandState.mockImplementation(() => new Promise(() => {}));
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      expect(band()).toBeNull();
      expect(hidden()).not.toBeNull();

      window.localStorage.setItem('ansvisor:first-moves-open:b1', '1');
      await again();
      expect(band()).not.toBeNull();
      expect(hidden()).toBeNull();
    });

    it('goes back, with a toast, when the choice does not save', async () => {
      const { toast } = await import('sonner');
      userState.showCard.mockResolvedValue({ ok: false, error: 'failed' });
      actions.getInsightsData.mockResolvedValue(withFirstMoves());
      await render();
      await act(async () => hide()!.click());
      expect(band()).not.toBeNull();
      expect(toast.error).toHaveBeenCalledWith("Couldn't hide the suggestions. Try again.");

      userState.hidden = {};
      userState.hideCard.mockResolvedValue({ ok: false, error: 'failed' });
      window.localStorage.removeItem('ansvisor:first-moves-open:b1');
      await again();
      await act(async () => action('firstMovesShow')!.click());
      expect(band()).toBeNull();
      expect(hidden()).not.toBeNull();
      expect(toast.error).toHaveBeenCalledWith("Couldn't show the suggestions. Try again.");
    });
  });
});

// Development plan 03: Share of funnel, beside Topics vs competitors.
describe('the Share of funnel card', () => {
  const card = () => container.querySelector('[data-slot="funnel-share"]');
  const funnel = (
    rows: InsightsData['funnelShare'],
    brands: unknown[] = [
      { name: 'Brewline Coffee', isOwnBrand: true },
      { name: 'Northbound', competitorId: 'c1' },
    ],
  ) =>
    insights({
      competitors: { brands, providerRows: [] } as unknown as InsightsData['competitors'],
      funnelShare: rows,
    });

  it('shows the stages, with the leader named as the leaderboard names it', async () => {
    actions.getInsightsData.mockResolvedValue(
      funnel([
        { intent: 'best-top', prompts: 4, answers: 60, mentions: 2, competitors: { c1: 8 } },
      ]),
    );
    await render();
    expect(card()).not.toBeNull();
    expect(card()!.querySelector('[data-stage="choose"]')!.textContent).toContain('Northbound');
    expect(card()!.textContent).toContain('Northbound has 80.0% of answers and you 20.0%');
  });

  it('carries the page’s AI model filter, so the platform is picked without scrolling up (owner, 29 Dec 2026)', async () => {
    actions.getBrandFilterOptions.mockResolvedValue({
      regions: [],
      models: ['gpt-5-5', 'gemini-3-pro'],
    } as never);
    actions.getInsightsData.mockResolvedValue(
      funnel([
        { intent: 'best-top', prompts: 4, answers: 60, mentions: 2, competitors: { c1: 8 } },
      ]),
    );
    await render();
    const inCard = () =>
      card()!.querySelector<HTMLElement>('[role="combobox"][aria-label="AI Model"]')!;
    expect(inCard().textContent).toMatch(/^AI Model:All/);
    await act(async () => inCard().click());
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'Gemini',
    )!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => option.click());
    expect(actions.getInsightsData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ model: 'gemini-3-pro' }),
    );
    // The page's own filter shows it too: one choice, in both places.
    const all = [...container.querySelectorAll('[role="combobox"][aria-label="AI Model"]')];
    expect(all.length).toBeGreaterThan(1);
    for (const button of all) expect(button.textContent).toMatch(/^AI Model:Gemini/);
    actions.getBrandFilterOptions.mockResolvedValue({ regions: [], models: [] });
  });

  it('is left out when no answered prompt has a stage, or the read has none', async () => {
    actions.getInsightsData.mockResolvedValue(
      funnel([{ intent: null, prompts: 4, answers: 60, mentions: 2, competitors: {} }]),
    );
    await render();
    expect(card()).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    actions.getInsightsData.mockResolvedValue(insights());
    await render();
    expect(card()).toBeNull();
  });
});

// ─── A brand's first days (the owner's mockup, 17 Dec 2026) ─────────────────

describe("a brand's first days", () => {
  const brandCreated = (createdAt: string) =>
    useBrandStore.setState({
      brands: [
        { id: 'b1', name: 'Brewline Coffee', slug: 'brewline', domains: [], createdAt } as never,
      ],
      activeBrandId: 'b1',
    });
  const block = (text: string) =>
    [...container.querySelectorAll('div')].find((d) => d.textContent === text)!;
  const follows = (a: Node, b: Node) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('puts the comparison above the KPI cards, the first measurement in the trend’s place', async () => {
    brandCreated(new Date().toISOString());
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    const first = container.querySelector('[data-slot="first-measurement"]');
    expect(first).not.toBeNull();
    expect(first!.textContent).toContain('#3 / 4');
    expect(first!.textContent).toContain('Profound scores 18.5 more');
    expect(container.textContent).not.toContain('TREND');
    // The comparison row comes before the cards.
    expect(follows(block('LEADERBOARD'), block('KPI CARDS'))).toBe(true);
    expect((leaderboard.props as { firstDays?: boolean }).firstDays).toBe(true);
  });

  it('keeps the trend and the usual order once the brand is three days old', async () => {
    brandCreated('2026-01-05T09:00:00Z');
    actions.getInsightsData.mockResolvedValue(withFirstMoves());
    await render();
    expect(container.querySelector('[data-slot="first-measurement"]')).toBeNull();
    expect(container.textContent).toContain('TREND');
    expect(follows(block('KPI CARDS'), block('LEADERBOARD'))).toBe(true);
    expect((leaderboard.props as { firstDays?: boolean }).firstDays).toBe(false);
  });
});
