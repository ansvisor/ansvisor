import { act, isValidElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import type { TodayOverview } from '@/lib/actions/today';
import type { TodayStanding } from '@/lib/action-center/focus';
import { actionItemFromRow } from '@/lib/action-center/rows';
import type { Signal } from '@/lib/signals/map';
import { buildGettingStarted, type GettingStartedFacts } from '@/lib/getting-started/steps';
import { UpgradeDialogContext, type UpgradeDialogState } from '@/components/providers/upgrade-gate';
import { useMenuStateStore } from '@/stores/use-menu-state-store';
import { parseAiLedger } from '@/lib/ai-ledger';
import messages from '../../../../../../../messages/en.json';

/**
 * Action Center › Today (SIMPLE_NAV): not found while the simplified layout
 * is off; with it on, the Action Center's header with the day, brand and
 * when answers came in, the loop strip, the summary row (Waiting for you,
 * Where you stand), then Since yesterday and Today's focus across the page.
 * Ask Chat is the header's. The reads start together (getTodayStart, run
 * here as it is), and each part shows when its own read is in.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <header>{children}</header>,
}));
vi.mock('@/components/action-center/action-center-tabs', () => ({
  ActionCenterTabs: () => <nav data-testid="tabs" />,
}));
vi.mock('@/components/action-center/agent-work-gear', () => ({
  AgentWorkGear: () => <button type="button" data-testid="gear" />,
}));
// The brand on screen; a test switches it and draws again.
let activeBrandId = 'b1';
// Whether the brand on screen tracks: a test pauses it and draws again.
let brandActive = true;
const { setActiveBrand } = vi.hoisted(() => ({ setActiveBrand: vi.fn() }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (
    selector: (state: {
      activeBrandId: string;
      brands: { id: string; name: string; isActive: boolean }[];
      setActiveBrand: (id: string) => void;
    }) => unknown,
  ) =>
    selector({
      activeBrandId,
      brands: [
        { id: 'b1', name: 'Brewline Coffee', isActive: brandActive },
        { id: 'b2', name: 'Other Roasters', isActive: true },
      ],
      setActiveBrand,
    }),
}));
// Whether the brand's figures are old (lib/brand-freshness): current unless a test says so.
const fresh = vi.hoisted(() => ({
  value: { stale: false, paused: false, lastDataAt: null as string | null },
  day: null as string | null,
}));
vi.mock('@/components/providers/brand-freshness-provider', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useBrandFreshness: () => fresh.value,
  useStaleDay: () => fresh.day,
}));
let firstRun: { progress: { current: number; total: number } | null } | null = null;
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => firstRun }));
let chatOn = true;
vi.mock('@/components/providers/chat-agentic-provider', () => ({
  useChatAgentic: () => chatOn,
}));
const panel = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPanel: () => panel,
  useChatPageContext: chatPage,
}));
const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => ({ track }));
const { toast } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));

// A fixed Tuesday for the whole file, fixtures included: on a real Monday
// Today also reads Monday's parts (Last week, the topic card), which most
// tests here don't mock. The Monday tests below set their own Monday.
const TUESDAY = new Date('2026-11-17T09:00:00Z');
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(TUESDAY);

const reads = vi.hoisted(() => ({
  getPlaybook: vi.fn(async (): Promise<unknown> => null),
  // How far the brand's data has come: none kept unless a test says.
  getTodayDataStatus: vi.fn(async (): Promise<unknown> => null),
  getTodayOverview: vi.fn(),
  getTodayStanding: vi.fn(),
  getTodayFocus: vi.fn(),
  skipTodayFocus: vi.fn(),
  getTodayQueue: vi.fn(),
  readUserBrandState: vi.fn(),
  markSeen: vi.fn(async () => ({ ok: true })),
  getTodayChanges: vi.fn(),
  getTodayWaiting: vi.fn(),
  getGettingStarted: vi.fn(),
  skipGettingStarted: vi.fn(),
  startGettingStarted: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
  getTodayFirstDay: vi.fn(),
  markPromptsChecked: vi.fn(),
  setPromptActive: vi.fn(),
  addPromptToBrand: vi.fn(),
  acceptSuggestion: vi.fn(),
  getTodayLastWeek: vi.fn(),
  getTodayEnded: vi.fn(),
  getTodayTopic: vi.fn(),
  getTodayNewAreas: vi.fn(),
  openTopicCard: vi.fn(),
  writeTopicPrompts: vi.fn(),
  trackTopicPrompts: vi.fn(),
  // Yesterday in the Revenue ledger and the conversion set-up facts: none unless a test says.
  getTrafficLedger: vi.fn(async (): Promise<unknown> => null),
  readConversionSetup: vi.fn(async (): Promise<unknown> => null),
  // The Actions list, for Today's Board and today's done rows: none unless a test says.
  getActions: vi.fn(async (): Promise<unknown[]> => []),
  updateActionStatus: vi.fn(async () => undefined),
}));
vi.mock('@/lib/actions/traffic', () => ({ getTrafficLedger: reads.getTrafficLedger }));
vi.mock('@/lib/actions/action-center', () => ({
  getActions: reads.getActions,
  updateActionStatus: reads.updateActionStatus,
  markActionLive: vi.fn(),
}));
vi.mock('@/lib/conversion-setup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/conversion-setup')>()),
  readConversionSetup: reads.readConversionSetup,
}));
// The set-up facts' client: the read itself is the mock above.
vi.mock('@/lib/supabase/scoped', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase/scoped')>()),
  dbClient: async () => ({}),
}));
vi.mock('@/lib/actions/today-topic', () => ({
  getTodayTopic: reads.getTodayTopic,
  openTopicCard: reads.openTopicCard,
  writeTopicPrompts: reads.writeTopicPrompts,
  trackTopicPrompts: reads.trackTopicPrompts,
}));
vi.mock('@/lib/actions/today-new-areas', () => ({ getTodayNewAreas: reads.getTodayNewAreas }));
vi.mock('@/lib/actions/today-week', () => ({
  getTodayLastWeek: reads.getTodayLastWeek,
  getTodayEnded: reads.getTodayEnded,
}));
vi.mock('@/lib/actions/today-first-day', () => ({
  getTodayFirstDay: reads.getTodayFirstDay,
  markPromptsChecked: reads.markPromptsChecked,
}));
vi.mock('@/lib/actions/prompt', () => ({
  setPromptActive: reads.setPromptActive,
  addPromptToBrand: reads.addPromptToBrand,
}));
vi.mock('@/lib/actions/prompt-suggestions', () => ({ acceptSuggestion: reads.acceptSuggestion }));
const tour = { available: true, show: vi.fn(async () => {}) };
vi.mock('@/components/chat/tour/chat-tour', () => ({ useChatTour: () => tour }));
vi.mock('@/lib/actions/playbooks', () => ({ getPlaybook: reads.getPlaybook }));
vi.mock('@/lib/actions/today-data-status', () => ({
  getTodayDataStatus: reads.getTodayDataStatus,
}));
vi.mock('@/lib/actions/getting-started', () => ({
  getGettingStarted: reads.getGettingStarted,
  skipGettingStarted: reads.skipGettingStarted,
  startGettingStarted: reads.startGettingStarted,
}));
let canManage = true;
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage }) }));
vi.mock('@/lib/actions/today-waiting', () => ({ getTodayWaiting: reads.getTodayWaiting }));
vi.mock('@/lib/actions/today-changes', () => ({ getTodayChanges: reads.getTodayChanges }));
let hidden = new Set<string>();
vi.mock('@/components/providers/menu-access-provider', () => ({
  useHiddenMenuSections: () => hidden,
}));
vi.mock('@/lib/actions/today', () => ({
  getTodayOverview: reads.getTodayOverview,
  getTodayStanding: reads.getTodayStanding,
}));
vi.mock('@/lib/actions/today-focus', () => ({
  getTodayFocus: reads.getTodayFocus,
  skipTodayFocus: reads.skipTodayFocus,
}));
vi.mock('@/lib/actions/today-queue', () => ({ getTodayQueue: reads.getTodayQueue }));
vi.mock('@/lib/actions/user-brand-state', () => ({
  readUserBrandState: reads.readUserBrandState,
  markSeen: reads.markSeen,
  hideCard: reads.hideCard,
  showCard: reads.showCard,
}));

const { default: ActionCenterTodayPage } = await import('./page');
const { TodayPage } = await import('@/components/action-center/today-page');

function action(id: string, overrides: Partial<ActionItem> = {}): ActionItem {
  return {
    id,
    actionNo: 1,
    category: 'recover',
    kind: 'recover_lost_citations',
    impact: 'high',
    status: 'new',
    payload: {},
    kpiKeys: [],
    assignee: null,
    dueDate: null,
    createdAt: '2026-11-10T09:05:31Z',
    updatedAt: '2026-11-10T09:05:31Z',
    taskTotal: 4,
    taskCompleted: 0,
    signalCount: 1,
    priorityScore: 80,
    priorityLevel: 'high',
    priorityReason: null,
    ...overrides,
  };
}

const card = (id: string, overrides: Partial<FocusCard> = {}): FocusCard => ({
  id,
  action: action(id),
  isNew: false,
  firstStep: null,
  effort: null,
  who: 'team',
  ...overrides,
});

const overview: TodayOverview = {
  zone: 'UTC',
  lastRunAt: new Date(Date.now() - 3600_000).toISOString(),
  trackedPrompts: 12,
  openActions: 3,
  openBreakdown: { onHold: 1, mine: 2 },
  doneThisWeek: 1,
};
const standing: TodayStanding = {
  score: 53.9,
  change: 0.4,
  rank: 2,
  of: 5,
  set: 'rivals',
  runAt: '2026-11-17T06:00:00Z',
  neighbour: { name: 'Northbound Roasters', gap: 6.2, ahead: false },
  competitors: [],
};

function signal(id: string, overrides: Partial<Signal> = {}): Signal {
  return {
    id,
    category: 'visibility',
    kind: 'prompt_gain',
    impact: 'high',
    status: 'new',
    source: ['ai_results'],
    detectedAt: '2026-11-11T04:00:00Z',
    lastDetectedAt: '2026-11-11T04:00:00Z',
    resolvedAt: null,
    previousValue: null,
    currentValue: null,
    changeValue: 12,
    payload: { promptText: 'best whole bean coffee for espresso' },
    kpiKeys: [],
    actionId: null,
    where: { platforms: [], locations: [] } as unknown as Signal['where'],
    ...overrides,
  };
}

const changes = {
  period: 'yesterday',
  defaultPeriod: 'yesterday',
  since: new Date(Date.now() - 6 * 3600_000).toISOString(),
  items: [
    signal('s1'),
    signal('s2', {
      category: 'citation',
      kind: 'first_citation',
      changeValue: null,
      actionId: 'a9',
      payload: { url: 'beanbulletin.example', promptText: 'low-acid coffee' },
    }),
    signal('s3', {
      category: 'competitor',
      kind: 'competitor_surge',
      impact: 'medium',
      previousValue: 20,
      currentValue: 24.1,
      payload: { competitorName: 'Morning Ritual Co.' },
    }),
  ],
  total: 3,
  small: 2,
  seen: {} as Record<string, { seen: number; runs: number; lasting: boolean }>,
  standing: null as null | {
    score: number;
    change: number | null;
    rank: number;
    rankBefore: number | null;
  },
};

const waiting = {
  canManage: true,
  today: '2026-11-11',
  drafts: [
    { id: 'd1', title: 'Low-acid guide' },
    { id: 'd2', title: 'Espresso page' },
  ],
  actions: [
    {
      id: 'a7',
      action: action('a7'),
      firstStep: { taskKey: 'validate', title: null, titleParams: {}, url: null },
      dueDate: '2026-11-11',
    },
  ],
  reviews: 2,
  ideas: { count: 2, sources: ['gsc'] },
};
let chats: Record<string, unknown>[] = [];

const setUp = (over: Partial<GettingStartedFacts> = {}) =>
  buildGettingStarted({
    startedAt: '2026-10-20T10:00:00Z',
    dismissedAt: null,
    confirmedAt: '2026-10-20T10:00:00Z',
    records: {},
    recordedAt: {},
    kpiSetupAt: '2026-10-01T00:00:00Z',
    competitors: 4,
    topicPrompts: [3, 3, 3],
    gsc: false,
    ga: false,
    firstAnswer: true,
    firstVisit: false,
    dataSuggestions: 0,
    dataTracked: 0,
    contentSuggestions: 0,
    contentPicked: 0,
    contentCreated: 0,
    contentRecent: 0,
    audits: 0,
    draftsCreated: 0,
    draftsOptimized: 0,
    sellsOnline: false,
    catalogSynced: false,
    ...over,
  });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TUESDAY);
  fresh.value = { stale: false, paused: false, lastDataAt: null };
  fresh.day = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  reads.getTodayOverview.mockResolvedValue(overview);
  reads.getTodayStanding.mockResolvedValue(standing);
  reads.getTodayFocus.mockResolvedValue([
    card('a1', {
      effort: '~20 min',
      firstStep: { taskKey: 'validate', title: null, titleParams: {}, url: null },
    }),
    card('a2', { isNew: true, action: action('a2', { priorityLevel: 'medium' }) }),
    card('a3', { action: action('a3', { taskCompleted: 2 }) }),
  ]);
  reads.skipTodayFocus.mockResolvedValue({ ok: true });
  reads.getTodayQueue.mockResolvedValue({ upNext: [], suggestedId: null, more: 0 });
  reads.getTodayChanges.mockResolvedValue(changes);
  reads.getTodayWaiting.mockResolvedValue(waiting);
  reads.getGettingStarted.mockResolvedValue(setUp({ records: { ga: 'skipped' } }));
  reads.skipGettingStarted.mockResolvedValue(undefined);
  reads.startGettingStarted.mockResolvedValue(undefined);
  reads.hideCard.mockResolvedValue({ ok: true });
  reads.showCard.mockResolvedValue({ ok: true });
  reads.getTodayTopic.mockResolvedValue(null);
  reads.getTodayNewAreas.mockResolvedValue(null);
  chats = [
    {
      id: 'c1',
      mine: true,
      state: 'needsYou',
      title: 'Comparison page',
      lastMessageAt: '2026-11-11T07:00:00Z',
    },
    {
      id: 'c2',
      mine: false,
      state: 'needsYou',
      title: 'Theirs',
      lastMessageAt: '2026-11-11T08:00:00Z',
    },
    {
      id: 'c3',
      mine: true,
      state: 'running',
      title: 'Running',
      lastMessageAt: '2026-11-11T08:00:00Z',
    },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, chats }) })),
  );
  reads.readUserBrandState.mockResolvedValue({
    navSeen: { today: '2026-11-10T08:00:00.000Z' },
    focus: [],
    hidden: {},
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  chatOn = true;
  firstRun = null;
  activeBrandId = 'b1';
  panel.available = true;
  hidden = new Set();
  canManage = true;
  upgrade = null;
  vi.useRealTimers();
});

let upgrade: UpgradeDialogState | null = null;
async function draw() {
  const page = ActionCenterTodayPage();
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider value={upgrade}>{page}</UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const text = (selector: string) => container.querySelector(selector)?.textContent;
const summaryRow = () =>
  [...container.querySelectorAll('[data-today-row="summary"] > section')].map((section) =>
    section.getAttribute('data-today-part'),
  );
// A title's own words: an (i)'s hidden explanation isn't part of it.
const titles = () =>
  [...container.querySelectorAll('section h2')].map((h) => {
    const copy = h.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[data-slot="info-tip-text"]').forEach((tip) => tip.remove());
    return copy.textContent;
  });
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === label);

describe('Action Center › Today', () => {
  it('shows Today', () => {
    const page = ActionCenterTodayPage();
    expect(isValidElement(page) && page.type).toBe(TodayPage);
  });

  it('heads the page with the day, the brand and when AI answers came in, then the loop', async () => {
    await draw();
    // One title for the area; the tab's name follows it for screen readers only.
    expect(text('h1')).toBe('Action Center: Today');
    expect(container.querySelector('h1 .sr-only')?.textContent).toBe(': Today');
    expect(text('header p')).toMatch(
      /^\w+day, \w{3} \d{1,2} · Brewline Coffee · AI answers updated 1 hour ago$/,
    );
    expect(container.querySelector('[data-testid="tabs"]')).not.toBeNull();
    const cells = [...container.querySelectorAll('ol[aria-label="Your loop"] li')].map(
      (li) => li.textContent,
    );
    expect(cells).toEqual([
      '1 · Prompts12 tracked',
      '2 · AI answersUpdated today',
      '3 · Actions3 open1 on hold · 2 yours',
      '4 · Done1 this week',
      '5 · Results53.9/100 +0.4',
    ]);
    expect(container.querySelector('[aria-current="step"]')?.getAttribute('data-loop-step')).toBe(
      'actions',
    );
    expect(reads.getTodayOverview).toHaveBeenCalledWith('b1', expect.any(String));
    // Each step's top stripe, in the KPI cards' colours (owner, 22 Dec 2026).
    expect(
      [...container.querySelectorAll('[data-loop-step]')].map((c) => c.getAttribute('data-tone')),
    ).toEqual(['none', 'good', 'neutral', 'none', 'bad']);
  });

  it("shows a first run's answers coming in", async () => {
    firstRun = { progress: { current: 7, total: 44 } };
    await draw();
    expect(text('[data-loop-step="answers"]')).toBe('2 · AI answers7 of 44 in');
  });

  it("puts Today's focus first, then Waiting for you and Where you stand in a summary row, the rest across the page", async () => {
    await draw();
    expect(titles()).toEqual([
      "Today's focus",
      'Waiting for you',
      'Where you stand',
      'Since yesterday · 3',
      'Finish setting up',
    ]);
    expect(summaryRow()).toEqual(['waiting', 'stand']);
    expect(
      text('[data-today-part="waiting"] a[href="/dashboard/content/library?tab=in_review"]'),
    ).toBe('Review 2 drafts');
    for (const section of container.querySelectorAll('section')) {
      const id = section.getAttribute('aria-labelledby');
      expect(id && container.querySelector(`[id="${id}"]`)).toBeTruthy();
    }
    const link = (label: string) =>
      [...container.querySelectorAll('a')].find((a) => a.textContent === label);
    expect(link('All signals')?.getAttribute('href')).toBe('/dashboard/action-center/signals');
    expect(link('All actions')?.getAttribute('href')).toBe('/dashboard/action-center/actions');
  });

  it('puts the playbook’s next step first, linked to the step', async () => {
    reads.getPlaybook.mockResolvedValueOnce({
      started: true,
      option: { key: 'shelf', goal: 'shelf_share' },
      recommendation: { option: 'shelf', share: null },
      day: 3,
      complete: 4,
      total: 14,
      next: { key: 'google', owner: 'tech' },
    });
    await draw();
    expect(titles()).toEqual([
      "Today's focus",
      'Waiting for you',
      'Where you stand',
      'Since yesterday · 3',
      'Your playbook',
    ]);
    // The playbook's setup phase took Getting started's place: no Finish setting up beside it.
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();
    expect(container.querySelector('[data-setup-reopen]')).toBeNull();
    const card = container.querySelector('[data-today-part="playbook"]')!;
    expect(card.textContent).toContain(
      'Get onto AI shopping shelves · Day 3 of 14 · 4 of 14 steps done',
    );
    expect(card.textContent).toContain('Connect Search Console and Google Analytics');
    expect(card.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/action-center/playbook#playbook-step-google',
    );
  });

  it('asks for a goal before one is picked, naming the recommended one', async () => {
    reads.getPlaybook.mockResolvedValueOnce({
      started: false,
      option: { key: 'rival', goal: 'comparison_visibility' },
      recommendation: { option: 'rival', share: 0.4 },
      day: null,
      complete: 2,
      total: 14,
      next: null,
    });
    await draw();
    const card = container.querySelector('[data-today-part="playbook"]')!;
    expect(card.textContent).toContain('Recommended route: Beat your rival');
    expect(card.querySelector('a')?.textContent).toBe('Choose a route');
  });

  it('shows how far a new brand’s data has come, above the summary', async () => {
    reads.getTodayDataStatus.mockResolvedValueOnce({
      runs: { have: 3, need: 7 },
      watching: [
        { kind: 'create_content_for_topics', signals: 2, wait: { unit: 'runs', have: 3, need: 7 } },
      ],
    });
    await draw();
    const bar = container.querySelector('[data-today-part="data-status"]')!;
    expect(bar.textContent).toContain('Collecting data · 3/7 runs');
    expect(bar.querySelector('[data-watched="create_content_for_topics"]')).not.toBeNull();
    expect(
      bar.compareDocumentPosition(container.querySelector('[data-today-row="summary"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('leaves the data status out once the data is mature', async () => {
    reads.getTodayDataStatus.mockResolvedValueOnce({ runs: { have: 30, need: 7 }, watching: [] });
    await draw();
    expect(container.querySelector('[data-today-part="data-status"]')).toBeNull();
  });

  describe('what AI brought yesterday (AI Revenue Ledger PR 5)', () => {
    const setupFacts = {
      firstVisitAt: '2026-11-01T09:00:00Z',
      visits7d: 31,
      sources: { conversions: false, google_analytics: false, hubspot: false, shopify: false },
      ready: false,
    };

    it('says it above the summary, from yesterday in the ledger, with no set-up line beside it', async () => {
      reads.getTrafficLedger.mockResolvedValueOnce(
        parseAiLedger({
          counts: { order: 3 },
          totals: {
            orders: { count: 3, revenue: [{ currency: 'TRY', count: 3, amount: 5630 }] },
          },
        }),
      );
      reads.readConversionSetup.mockResolvedValueOnce(setupFacts);
      await draw();
      const line = container.querySelector('[data-today-part="ai-revenue"]')!;
      expect(line.textContent).toContain('Yesterday AI brought 3 orders, TRY\u00a05,630.');
      expect(line.getAttribute('href')).toBe('/dashboard/traffic?tab=conversions');
      expect(
        line.compareDocumentPosition(container.querySelector('[data-today-row="summary"]')!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(container.querySelector('[data-today-part="conversion-setup"]')).toBeNull();
      // Tuesday 17 Nov on a UTC clock: Monday 16 Nov, as AI Traffic reads it.
      expect(reads.getTrafficLedger).toHaveBeenCalledWith(
        'b1',
        { dateFrom: '2026-11-16T00:00:00.000Z', dateTo: '2026-11-16' },
        { limit: 0 },
      );
    });

    it('leaves it out when yesterday has nothing, and the set-up line shows instead', async () => {
      reads.getTrafficLedger.mockResolvedValueOnce(parseAiLedger({ counts: {}, totals: {} }));
      reads.readConversionSetup.mockResolvedValueOnce(setupFacts);
      await draw();
      expect(container.querySelector('[data-today-part="ai-revenue"]')).toBeNull();
      expect(text('[data-today-part="conversion-setup"]')).toContain(
        '31 AI visits in the last 7 days, 0 measured conversions',
      );
    });
  });

  it('leaves the playbook out once every step is done', async () => {
    reads.getPlaybook.mockResolvedValueOnce({
      started: true,
      option: { key: 'rival', goal: 'comparison_visibility' },
      recommendation: { option: 'rival', share: 0.4 },
      day: 14,
      complete: 14,
      total: 14,
      next: null,
    });
    await draw();
    expect(container.querySelector('[data-today-part="playbook"]')).toBeNull();
  });

  it("lists the focus with why, impact, effort and steps, and opens each action's drawer", async () => {
    await draw();
    const rows = [...container.querySelectorAll('[data-focus-id]')];
    expect(rows.map((row) => row.getAttribute('data-focus-id'))).toEqual(['a1', 'a2', 'a3']);
    expect(rows[0].textContent).toContain('Recover lost citations');
    expect(rows[0].textContent).toContain('Citations you held consistently are gone.');
    expect(rows[0].textContent).toContain('High impact · about ~20 min · 0 of 4 steps done');
    expect(rows[0].textContent).toContain('First step: Validate across AI platforms');
    expect(rows[1].textContent).toContain('New');
    expect(rows[1].textContent).toContain('Medium impact');
    expect(rows[0].querySelector('a')?.textContent).toBe('Start');
    expect(rows[2].querySelector('a')?.textContent).toBe('Continue');
    expect(rows[2].querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/action-center/actions?action=a3',
    );
    // The gear for who starts agent work sits on the focus with Chat on.
    expect(
      container.querySelector('[data-today-part="focus"] [data-testid="gear"]'),
    ).not.toBeNull();
  });

  /** A topic gap sent from Visibility (VIS-010), as the server stores its priority. */
  it('says why a topic gap sent from Visibility is in focus: its gap and rival', async () => {
    const gap = actionItemFromRow(
      {
        id: 'a1',
        action_no: 7,
        category: 'compete',
        kind: 'topic_competitor_gap',
        impact: 'high',
        status: 'new',
        payload: {
          source: 'topic_competitor_gap',
          topicName: 'Coffee subscriptions',
          competitorName: 'Northbound Roasters',
          gap: 23.4,
          targetEntity: 'prompts',
          targetCount: 12,
        },
        kpi_keys: ['ai_visibility', 'share_of_voice'],
        assignee_id: null,
        due_date: null,
        created_at: '2026-11-10T09:05:31Z',
        updated_at: '2026-11-10T09:05:31Z',
        priority_score: 77,
        priority_level: 'high',
        priority_reason: {
          version: 1,
          change: 'gap',
          subject: { entity: 'prompts', count: 12 },
          competitorGap: { points: 23.4, competitor: 'Northbound Roasters' },
          demand: 'medium',
          realDemand: null,
          searches: 380,
          commercial: true,
          heldBefore: false,
          days: null,
          kinds: 0,
          sources: 0,
          pastSuccess: null,
          factors: { severity: 0.53, confidence: 0.6 },
        },
        priority_updated_at: '2026-11-10T09:05:31Z',
      },
      { assignee: null, taskTotal: 9, taskCompleted: 0, signalCount: 0 },
    );
    reads.getTodayFocus.mockResolvedValue([card('a1', { action: gap })]);
    await draw();
    const row = container.querySelector('[data-focus-id="a1"]')?.textContent ?? '';
    expect(row).toContain(
      'Catch up with Northbound Roasters in Coffee subscriptions: they score 23.4 more',
    );
    expect(row).toContain(
      'Northbound Roasters scores 23.4 more on 12 prompts — commercial intent.',
    );
    expect(row).not.toContain('Its findings have resolved');
  });

  it('reads the focus with the last visit, then keeps this one and counts it viewed', async () => {
    await draw();
    expect(reads.getTodayFocus).toHaveBeenCalledWith('b1', '2026-11-10T08:00:00.000Z');
    expect(reads.markSeen).toHaveBeenCalledWith('b1', 'today');
    expect(reads.getTodayChanges).toHaveBeenCalledWith('b1', '2026-11-10T08:00:00.000Z', [], null);
    // setup_done comes along when Finish setting up has read by then.
    expect(track).toHaveBeenCalledWith(
      'today_viewed',
      expect.objectContaining({
        state: 'normal',
        since_count: 3,
        focus_count: 3,
        waiting_count: 5,
      }),
    );
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('skips a card for the person and reads the focus again', async () => {
    await draw();
    reads.getTodayFocus.mockResolvedValue([card('a2'), card('a3'), card('a4')]);
    await act(async () => {
      button('Skip for now')?.click();
    });
    expect(reads.skipTodayFocus).toHaveBeenCalledWith('b1', 'a1');
    expect(track).toHaveBeenCalledWith('today_focus_skipped', {
      action_kind: 'recover_lost_citations',
    });
    expect(
      [...container.querySelectorAll('[data-focus-id]')].map((r) =>
        r.getAttribute('data-focus-id'),
      ),
    ).toEqual(['a2', 'a3', 'a4']);
  });

  it("never shows the last brand's focus after a brand switch", async () => {
    reads.getTodayWaiting.mockResolvedValue({
      ...waiting,
      drafts: [],
      actions: [],
      reviews: null,
      ideas: null,
    });
    chats = [];
    // The new brand's focus is still reading when its Waiting for you has read.
    reads.getTodayFocus.mockImplementation((brandId: string) =>
      brandId === 'b1'
        ? Promise.resolve([
            card('a3', { action: action('a3', { status: 'in_progress', taskCompleted: 2 }) }),
          ])
        : new Promise<FocusCard[]>(() => {}),
    );
    await draw();
    const part = () => container.querySelector('[data-today-part="waiting"]');
    expect(part()?.textContent).toContain('has 2 of 4 steps done.');

    activeBrandId = 'b2';
    await draw();
    expect(reads.getTodayWaiting).toHaveBeenCalledWith('b2', expect.any(String));
    expect(part()?.textContent).toContain('Nothing is waiting for you.');
    expect(part()?.textContent).not.toContain('has 2 of 4 steps done.');
    expect(container.querySelector('a[href$="action=a3"]')).toBeNull();
  });

  it('says where the brand stands', async () => {
    await draw();
    const stand = container.querySelector('[data-today-part="stand"]');
    // The Visibility score out of 100, ranked among the primary rivals, from the latest run (AC-02).
    expect(stand?.textContent).toContain('Visibility score53.9/100 +0.4 since yesterday');
    expect(stand?.textContent).toContain(
      '#2 of 5 with your primary rivals. Northbound Roasters scores 6.2 more.',
    );
    expect(stand?.textContent).toMatch(/From the latest run, Nov 1[67]/);
  });

  it('dates where a paused brand stands by its last run, with no change (owner, 11 Dec 2026)', async () => {
    fresh.value = { stale: true, paused: true, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await draw();
    const stand = container.querySelector('[data-today-part="stand"]');
    expect(stand?.querySelector('[data-stand="stale"]')?.textContent).toBe(
      'tracking paused · last run Oct 8',
    );
    expect(stand?.textContent).toContain('Visibility score53.9/100');
    expect(stand?.textContent).not.toContain('since yesterday');
    expect(stand?.textContent).not.toContain('From the latest run');
    expect(text('[data-loop-step="results"]')?.trim()).toBe('5 · Results53.9/100');
  });

  it('says no new run came in for a brand with none in 36 hours', async () => {
    fresh.value = { stale: true, paused: false, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await draw();
    const stand = container.querySelector('[data-today-part="stand"]');
    expect(stand?.querySelector('[data-stand="stale"]')?.textContent).toBe(
      'no new run since Oct 8',
    );
  });

  it('hides only the part whose read failed', async () => {
    reads.getTodayFocus.mockRejectedValue(new Error('down'));
    reads.getTodayStanding.mockRejectedValue(new Error('down'));
    await draw();
    expect(titles()).toEqual(['Waiting for you', 'Since yesterday · 3', 'Finish setting up']);
    expect(text('[data-loop-step="results"]')).toBe('5 · Results—');
    expect(text('[data-loop-step="prompts"]')).toBe('1 · Prompts12 tracked');
  });

  it('says how many shipped changes are being measured under Done, linked to Reports (Proof Engine PR 3)', async () => {
    reads.getTodayOverview.mockResolvedValue({ ...overview, measuring: 2 });
    await draw();
    expect(text('[data-loop-step="done"]')).toBe('4 · Done1 this week2 changes being measured');
    expect(container.querySelector('[data-loop-measuring]')?.getAttribute('href')).toBe(
      '/dashboard/reports/impact',
    );
  });

  it('says nothing more under Done with none being measured', async () => {
    reads.getTodayOverview.mockResolvedValue({ ...overview, measuring: 0 });
    await draw();
    expect(text('[data-loop-step="done"]')).toBe('4 · Done1 this week');
  });

  it('says Paused for a paused brand’s prompts, not 0 tracked', async () => {
    brandActive = false;
    try {
      await draw();
      expect(text('[data-loop-step="prompts"]')).toBe('1 · PromptsPaused');
    } finally {
      brandActive = true;
    }
  });

  it('says so when nothing is in focus', async () => {
    reads.getTodayFocus.mockResolvedValue([]);
    await draw();
    expect(text('[data-today-part="focus"]')).toContain('Nothing to focus on right now.');
  });

  it('has no Ask Chat bar of its own: Ask Chat is in the header on every page', async () => {
    await draw();
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).not.toContain('Ask Ansvisor');
    expect(panel.fill).not.toHaveBeenCalled();

    act(() => root.unmount());
    root = createRoot(container);
    chatOn = false;
    await draw();
    expect(container.querySelector('[data-testid="gear"]')).toBeNull();
  });

  describe("Today's queue (development plan, item 02)", () => {
    const queued = () => ({
      upNext: [
        {
          id: 'n1',
          action: action('n1', {
            category: 'growth',
            kind: 'content_opportunity',
            payload: { title: 'Answer the decaf thread' },
            priorityScore: 74,
            taskTotal: 3,
            taskCompleted: 1,
          }),
        },
        {
          id: 'n2',
          action: action('n2', { category: 'fix', kind: 'audit_page', priorityScore: 63 }),
        },
      ],
      suggestedId: 'a2',
      more: 5,
    });
    const chips = () =>
      [...container.querySelectorAll('[data-chip]')].map(
        (chip) => `${chip.getAttribute('data-chip')} ${chip.lastElementChild?.textContent}`,
      );
    const focusIds = () =>
      [...container.querySelectorAll('[data-focus-id]')].map((row) =>
        row.getAttribute('data-focus-id'),
      );
    const upNextIds = () =>
      [...container.querySelectorAll('[data-up-next-id]')].map((row) =>
        row.getAttribute('data-up-next-id'),
      );

    it('reads what is up next after the focus, tags each action with its source, and counts the chips', async () => {
      reads.getTodayQueue.mockResolvedValue(queued());
      await draw();
      expect(reads.getTodayQueue).toHaveBeenCalledWith('b1', ['a1', 'a2', 'a3']);
      // All, then each source with an action: no Content Plan chip without one.
      expect(chips()).toEqual(['all 5', 'lost 3', 'opportunities 1', 'site_audit 1', 'daily 1']);
      expect(focusIds()).toEqual(['a1', 'a2', 'a3']);
      const tags = (selector: string) =>
        [...container.querySelectorAll(`${selector} [data-source]`)].map((tag) => tag.textContent);
      expect(tags('[data-focus-id="a2"]')).toEqual(['Lost', 'Daily suggestion']);
      expect(upNextIds()).toEqual(['n1', 'n2']);
      const next = container.querySelector('[data-slot="today-up-next"]');
      expect(next?.textContent).toContain('Up next · 2');
      const first = container.querySelector('[data-up-next-id="n1"]');
      expect(first?.textContent).toContain('74');
      expect(first?.textContent).toContain('Opportunities');
      expect(first?.textContent).toContain('1 of 3 steps done');
      expect(first?.querySelector('a')?.textContent).toBe('Continue');
      expect(first?.querySelector('a')?.getAttribute('href')).toBe(
        '/dashboard/action-center/actions?action=n1',
      );
      expect(tags('[data-up-next-id="n2"]')).toEqual(['Site Audit']);
      const later = container.querySelector('[data-slot="today-later"]');
      expect(later?.textContent).toBe('Later: 5 more · Show on the Board');
      expect(later?.getAttribute('href')).toBe('/dashboard/action-center/actions?view=board');
    });

    it('shows only the actions from a chip’s source, in the same order, and All again', async () => {
      reads.getTodayQueue.mockResolvedValue(queued());
      await draw();
      const chip = (key: string) =>
        container.querySelector<HTMLButtonElement>(`[data-chip="${key}"]`);
      await act(async () => chip('site_audit')?.click());
      expect(track).toHaveBeenCalledWith('today_queue_chip', { chip: 'site_audit' });
      expect(chip('site_audit')?.getAttribute('aria-pressed')).toBe('true');
      expect(focusIds()).toEqual([]);
      expect(upNextIds()).toEqual(['n2']);
      expect(container.querySelector('[data-slot="today-later"]')).toBeNull();

      await act(async () => chip('daily')?.click());
      expect(focusIds()).toEqual(['a2']);
      expect(upNextIds()).toEqual([]);

      await act(async () => chip('all')?.click());
      expect(focusIds()).toEqual(['a1', 'a2', 'a3']);
      expect(upNextIds()).toEqual(['n1', 'n2']);
    });

    it('shows the focus on its own when the queue can’t be read, or has nothing after it', async () => {
      reads.getTodayQueue.mockRejectedValue(new Error('down'));
      await draw();
      expect(focusIds()).toEqual(['a1', 'a2', 'a3']);
      expect(container.querySelector('[data-chip]')).toBeNull();
      expect(container.querySelector('[data-slot="today-up-next"]')).toBeNull();

      act(() => root.unmount());
      root = createRoot(container);
      reads.getTodayQueue.mockResolvedValue({ upNext: [], suggestedId: null, more: 0 });
      reads.getTodayFocus.mockResolvedValue([
        card('a1', { action: action('a1', { category: 'growth', kind: 'close_citation_gap' }) }),
      ]);
      await draw();
      // No action from a source: no chips, and nothing for Later.
      expect(focusIds()).toEqual(['a1']);
      expect(container.querySelector('[data-chip]')).toBeNull();
      expect(container.querySelector('[data-slot="today-later"]')).toBeNull();
    });
  });

  describe('the summary row', () => {
    const stand = () => text('[data-today-part="stand"]');

    it('keeps both cards with nothing waiting and no score yet, and says so', async () => {
      const none = { drafts: [], actions: [], reviews: null, ideas: null };
      reads.getTodayWaiting.mockResolvedValue({ ...waiting, ...none });
      reads.getTodayStanding.mockResolvedValue(null);
      chats = [];
      await draw();
      expect(summaryRow()).toEqual(['waiting', 'stand']);
      expect(text('[data-today-part="waiting"]')).toContain('Nothing is waiting for you.');
      expect(stand()).toContain('No score yet.');
    });

    it('shows both on the demo brand, which is the normal day while read-only', async () => {
      upgrade = {
        isLocked: true,
        isDemo: true,
        reason: 'ended',
        adminName: null,
        openUpgrade: vi.fn(),
      };
      await draw();
      expect(summaryRow()).toEqual(['waiting', 'stand']);
      expect(stand()).toContain('#2 of 5 with your primary rivals.');
    });
  });

  describe('while it reads', () => {
    const pending = () => new Promise<never>(() => {});
    const rows = (part: string) =>
      [...container.querySelectorAll(`[data-skeleton="${part}"] > li`)].map((li) => li.className);

    it('shows the normal day at its final shape before the overview is in', async () => {
      reads.getTodayOverview.mockImplementation(pending);
      await draw();
      expect(titles()).toEqual([
        "Today's focus",
        'Waiting for you',
        'Where you stand',
        'Since yesterday',
      ]);
      expect(summaryRow()).toEqual(['waiting', 'stand']);
      // Nothing of the normal day is read before the overview says it is one.
      expect(reads.getTodayFocus).not.toHaveBeenCalled();
      expect(reads.getTodayWaiting).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('gives each part rows shaped as its answer, so nothing moves when it comes', async () => {
      reads.getTodayOverview.mockImplementation(pending);
      await draw();
      expect(rows('since')).toEqual(Array(3).fill('flex items-center gap-3 border-t py-3'));
      expect(rows('focus')).toEqual(Array(3).fill('flex items-center gap-3.5 border-t py-3.5'));
      expect(rows('waiting')).toEqual(['flex flex-col gap-1.5']);
      // The score's line (text-3xl) and the rank's (text-sm), at their heights.
      const bars = container.querySelectorAll('[data-skeleton="stand"] > *');
      expect([...bars].map((bar) => bar.className.match(/ (h-\d+) /)?.[1])).toEqual(['h-9', 'h-5']);
    });

    it('starts every part together, and shows each as soon as its own read is in', async () => {
      let focusIn: (cards: FocusCard[]) => void = () => {};
      reads.getTodayFocus.mockImplementation(
        () => new Promise<FocusCard[]>((resolve) => (focusIn = resolve)),
      );
      await draw();
      for (const read of [
        reads.getTodayOverview,
        reads.readUserBrandState,
        reads.getTodayFocus,
        reads.getTodayChanges,
        reads.getTodayWaiting,
        reads.getGettingStarted,
        reads.getTodayStanding,
      ]) {
        expect(read).toHaveBeenCalledTimes(1);
      }
      // The focus still reads; the parts that are in show.
      expect(container.querySelector('[data-skeleton="focus"]')).not.toBeNull();
      expect(text('[data-today-part="since"]')).toContain('Up');
      expect(text('[data-today-part="waiting"]')).toContain('Review 2 drafts');
      await act(async () => focusIn([card('a1')]));
      expect(container.querySelector('[data-skeleton="focus"]')).toBeNull();
      expect(container.querySelector('[data-focus-id="a1"]')).not.toBeNull();
    });
  });

  it('lists what waits for the person, each row with its link, and counts them in the header', async () => {
    await draw();
    const rows = [...container.querySelectorAll('[data-waiting]')];
    expect(rows.map((row) => row.getAttribute('data-waiting'))).toEqual([
      'agent',
      'drafts',
      'due',
      'review',
      'ideas',
    ]);
    const link = (type: string) => container.querySelector(`[data-waiting="${type}"] a`);
    expect(rows[0].textContent).toContain('An agent is waiting for your OK on “Comparison page”.');
    expect(link('agent')?.getAttribute('href')).toBe('/dashboard/chat/c1');
    // Every draft in review, whoever wrote it, linked to Library › In review (AC-03).
    expect(rows[1].textContent).toContain(
      '2 drafts waiting for your review. Nothing goes live without your OK.',
    );
    expect(link('drafts')?.textContent).toBe('Review 2 drafts');
    expect(link('drafts')?.getAttribute('href')).toBe('/dashboard/content/library?tab=in_review');
    expect(rows[2].textContent).toContain('Due today: Validate across AI platforms.');
    expect(link('due')?.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a7');
    expect(link('review')?.getAttribute('href')).toBe('/dashboard/action-center/review');
    expect(link('review')?.getAttribute('data-action')).toBe('today.needsReview');
    expect(rows[4].textContent).toContain('2 new prompt ideas from your Search Console.');
    await act(async () => (link('ideas') as HTMLAnchorElement).click());
    expect(track).toHaveBeenCalledWith('today_waiting_clicked', { type: 'ideas' });
    expect(text('header')).toContain('Since yesterday: 3 changes · 5 things waiting for you');
  });

  it('lists what broke first, "Fix this", from the menu’s own read', async () => {
    useMenuStateStore.setState({
      read: {
        key: 'b1|traffic||red',
        brandId: 'b1',
        at: Date.now(),
        state: {
          nightlyRunAt: null,
          newSuggestionAt: null,
          newActionAt: null,
          newOpportunityAt: null,
          navSeen: null,
          broken: { traffic: 'searchConsole' },
        },
      },
    });
    try {
      await draw();
      const rows = [...container.querySelectorAll('[data-waiting]')];
      expect(rows.map((row) => row.getAttribute('data-waiting'))).toEqual([
        'fix',
        'agent',
        'drafts',
        'due',
        'review',
        'ideas',
      ]);
      expect(rows[0].textContent).toContain('Fix this: Search Console is disconnected');
      const link = rows[0].querySelector('a');
      expect(link?.textContent).toBe('Reconnect');
      expect(link?.getAttribute('href')).toBe('/dashboard/settings?tab=integrations');
      expect(text('header')).toContain('6 things waiting for you');
    } finally {
      useMenuStateStore.setState({ read: null });
    }
  });

  it("lists the agent runs of the brand on screen, never another brand's", async () => {
    const byBrand: Record<string, Record<string, unknown>[]> = {
      b1: [chats[0]],
      b2: [
        {
          id: 'c9',
          mine: true,
          state: 'needsYou',
          title: 'Another brand’s page',
          lastMessageAt: '2026-11-11T09:00:00Z',
        },
      ],
    };
    // As the chats API answers: one brand's chats when asked, every brand's otherwise.
    vi.mocked(fetch).mockImplementation(async (input) => {
      const brand = new URL(String(input), 'https://app.example.com').searchParams.get('brandId');
      const list = brand ? (byBrand[brand] ?? []) : Object.values(byBrand).flat();
      return { ok: true, json: async () => ({ ok: true, chats: list }) } as unknown as Response;
    });
    await draw();
    expect(fetch).toHaveBeenCalledWith('/api/chat/conversations?brandId=b1', { cache: 'no-store' });
    const agent = container.querySelector('[data-waiting="agent"]');
    expect(agent?.textContent).toContain('An agent is waiting for your OK on “Comparison page”.');
    expect(agent?.textContent).not.toContain('Another brand');
    expect(agent?.querySelector('a')?.getAttribute('href')).toBe('/dashboard/chat/c1');
  });

  it("leaves out agent runs without Chat, and rows off the person's menu", async () => {
    chatOn = false;
    hidden = new Set(['content', 'prompts']);
    await draw();
    const rows = [...container.querySelectorAll('[data-waiting]')];
    expect(rows.map((row) => row.getAttribute('data-waiting'))).toEqual(['due', 'review']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says prompts wait (plan full), with Make room and, on Starter, See Growth', async () => {
    reads.getTodayWaiting.mockResolvedValue({
      ...waiting,
      prompts: { count: 3, free: 0, fits: false, plan: 'starter' },
    });
    await draw();
    const types = [...container.querySelectorAll('[data-waiting]')].map((row) =>
      row.getAttribute('data-waiting'),
    );
    expect(types).toEqual(['agent', 'drafts', 'due', 'review', 'prompts', 'ideas']);
    const row = container.querySelector('[data-waiting="prompts"]')!;
    expect(row.textContent).toContain('3 prompts are waiting · plan full.');
    const links = [...row.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Make room', '/dashboard/prompts/tracked?status=waiting&swap=1'],
      ['See Growth', '/dashboard/settings?tab=billing'],
    ]);
    await act(async () => links[1].click());
    expect(track).toHaveBeenCalledWith('prompt_limit_see_growth', { source: 'today' });
    await act(async () => links[0].click());
    expect(track).toHaveBeenCalledWith('today_waiting_clicked', { type: 'prompts' });
  });

  it('says a spot is free for one, which a waiting prompt never takes by itself', async () => {
    reads.getTodayWaiting.mockResolvedValue({
      ...waiting,
      prompts: { count: 2, free: 1, fits: true, plan: 'growth' },
    });
    await draw();
    const row = container.querySelector('[data-waiting="prompts"]')!;
    expect(row.textContent).toContain('1 prompt location free · 2 prompts wait for one.');
    expect(
      [...row.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([['Track a waiting prompt', '/dashboard/prompts/tracked?status=waiting&swap=1']]);
  });

  it('says nothing waits, and offers the focus action furthest along', async () => {
    reads.getTodayWaiting.mockResolvedValue({
      ...waiting,
      drafts: [],
      actions: [],
      reviews: null,
      ideas: null,
    });
    chats = [];
    reads.getTodayFocus.mockResolvedValue([
      card('a3', { action: action('a3', { status: 'in_progress', taskCompleted: 2 }) }),
    ]);
    await draw();
    const part = container.querySelector('[data-today-part="waiting"]');
    expect(part?.textContent).toContain('Nothing is waiting for you.');
    expect(part?.textContent).toContain('has 2 of 4 steps done.');
    expect(part?.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/action-center/actions?action=a3',
    );
    expect(text('header')).toContain('nothing waiting');
  });

  it('lists the night’s biggest changes as Up, Down and Rival, and counts them in the header', async () => {
    hidden = new Set(['traffic']);
    await draw();
    const rows = [...container.querySelectorAll('[data-today-part="since"] li')];
    expect(rows.map((row) => row.querySelector('span')?.textContent)).toEqual([
      'Up',
      'Up',
      'Rival',
    ]);
    expect(rows[2].textContent).toContain('Morning Ritual Co.');
    // The change and its action read as two sentences, not one run-on line.
    expect(rows[1].textContent).toBe(
      'UpFirst citation for beanbulletin.example. An action was added.Why?',
    );
    expect(rows[0].textContent).toBe(
      'UpVisibility gained for “best whole bean coffee for espresso”Why?',
    );
    const added = rows[1].querySelector('a');
    expect(added?.textContent).toBe('An action was added');
    expect(added?.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a9');
    await act(async () => added?.click());
    expect(track).toHaveBeenCalledWith('today_since_clicked', {
      kind: 'first_citation',
      direction: 'up',
      target: 'action',
    });
    expect(text('header')).toContain('Since yesterday: 3 changes');
    expect(reads.getTodayChanges).toHaveBeenCalledWith(
      'b1',
      '2026-11-10T08:00:00.000Z',
      ['traffic'],
      null,
    );
  });

  it('reads near-identical changes as one row, with its one action and each change under Show all (AC-06)', async () => {
    const rival = (id: string, name: string) =>
      signal(id, {
        category: 'competitor',
        kind: 'competitor_leads',
        impact: 'high',
        actionId: 'a7',
        previousValue: 3,
        currentValue: 40,
        payload: { entity: 'competitors', targets: [{ label: name }] },
      });
    reads.getTodayChanges.mockResolvedValue({
      ...changes,
      items: [rival('c1', 'Northbound'), rival('c2', 'Morning Ritual'), rival('c3', 'Bean Co')],
      total: 3,
    });
    await draw();
    const part = container.querySelector('[data-today-part="since"]')!;
    const row = part.querySelector('[data-signal-group="competitor_leads"]')!;
    expect(row.textContent).toContain('3 rivals are mentioned far more than you · 1 action');
    const link = row.querySelector('a')!;
    expect(link.textContent).toBe('1 action');
    expect(link.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a7');
    const toggle = row.querySelector('button')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await act(async () => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const each = [...row.querySelectorAll('ul li')];
    expect(each).toHaveLength(3);
    expect(each[1].textContent).toBe(
      'Morning Ritual is mentioned far more than you. An action was added. Why?',
    );
  });

  it('names the day the window starts when it is before yesterday', async () => {
    const friday = new Date(Date.now() - 3 * 86_400_000);
    reads.getTodayChanges.mockResolvedValue({ ...changes, since: friday.toISOString() });
    await draw();
    const day = friday.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    expect(text('#today-since-title')).toContain(`Since ${day} · 3`);
    expect(text('header')).toContain(`Since ${day}: 3 changes`);
  });

  it('lists the last 7 days with how often each change was seen, and reads again over a new period', async () => {
    const kept = new Map<string, string>();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
      kept.set(key, value);
    });
    reads.getTodayChanges.mockResolvedValue({
      ...changes,
      period: '7d',
      defaultPeriod: '7d',
      seen: {
        s1: { seen: 5, runs: 5, lasting: true },
        s2: { seen: 1, runs: 5, lasting: false },
      },
      standing: { score: 42.1, change: 3.2, rank: 3, rankBefore: 6 },
    });
    await draw();
    const part = container.querySelector('[data-today-part="since"]')!;
    expect(titles()).toContain('Changes in the last 7 days · 3');
    const rows = [...part.querySelectorAll(':scope li')];
    expect(rows[0].textContent).toContain('Seen in 5 of 5 runsLasting change');
    expect(rows[1].textContent).toContain('Seen in 1 of 5 runs');
    expect(rows[1].textContent).not.toContain('Lasting change');
    expect(rows[2].textContent).not.toContain('Seen in');
    const why = [...rows[0].querySelectorAll('a')].find((a) => a.textContent === 'Why?');
    expect(why?.getAttribute('href')).toBe('/dashboard/action-center/signals?signal=s1');
    expect(part.querySelector('[data-since-standing]')?.textContent).toBe(
      '7-day average: 42.1 (+3.2)·Rank#6→#3',
    );
    const pressed = () =>
      [...part.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent);
    expect(pressed()).toEqual(['7 days']);

    reads.getTodayChanges.mockClear();
    const month = part.querySelector<HTMLButtonElement>('[data-action="today.since.period.30d"]')!;
    await act(async () => month.click());
    expect(pressed()).toEqual(['30 days']);
    expect(reads.getTodayChanges).toHaveBeenCalledWith('b1', '2026-11-10T08:00:00.000Z', [], '30d');
    expect(kept.get('aeo:today-changes-period:b1')).toBe('30d');
    expect(track).toHaveBeenCalledWith('today_since_period', { period: '30d' });
    vi.mocked(Storage.prototype.setItem).mockRestore();
  });

  it('says a quiet day is quiet, with the score held and small moves in all signals', async () => {
    reads.getTodayChanges.mockResolvedValue({ ...changes, items: [], total: 0, small: 2 });
    reads.getTodayStanding.mockResolvedValue({
      ...standing,
      change: 0,
      competitors: [{ name: 'Northbound Roasters', score: 60.1, change: 0.6 }],
    });
    await draw();
    const since = container.querySelector('[data-today-part="since"]');
    expect(since?.textContent).toContain(
      "No big changes. Your score held at 53.9, and no competitor's score moved by more than 1.",
    );
    expect(since?.textContent).toContain(
      'Next update tomorrow morning. Small moves are in all signals.',
    );
    expect(since?.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/action-center/signals',
    );
    expect(text('header')).toContain('Since yesterday: no big changes');
    // No count after the title when nothing changed.
    expect(titles()).toContain('Since yesterday');
  });
  it('lists the next 2 set-up steps, the snippet first, with how long each takes, and all 7 on request', async () => {
    await draw();
    const part = container.querySelector('[data-today-part="setup"]')!;
    expect(part.textContent).toContain('Finish setting up5 of 7');
    const steps = () => [...part.querySelectorAll('[data-setup-step]')].map((li) => li.textContent);
    expect(steps()).toEqual([
      'Add the AI Traffic snippet5 min',
      'Connect Google Search Console2 min',
    ]);
    expect(part.querySelector('[data-setup-step="snippet"] a')?.getAttribute('href')).toBe(
      '/dashboard/traffic',
    );
    expect(part.querySelector('[data-setup-step="gsc"] a')?.getAttribute('href')).toBe(
      '/dashboard/settings?tab=integrations',
    );
    await act(async () => button('Show all steps')?.click());
    expect(steps()).toHaveLength(7);
    expect(steps()[6]).toBe('Connect Google AnalyticsSkipped');
  });

  it('opens the topics and prompts steps on the Prompts page, picking the brand as they open', async () => {
    reads.getGettingStarted.mockResolvedValue(
      setUp({ firstVisit: true, gsc: true, topicPrompts: [3, 1] }),
    );
    await draw();
    const part = container.querySelector('[data-today-part="setup"]')!;
    const link = (key: string) =>
      part.querySelector<HTMLAnchorElement>(`[data-setup-step="${key}"] a`)!;
    // The next two open steps: topics and prompts.
    expect(link('topics').getAttribute('href')).toBe('/dashboard/prompts/topics');
    expect(link('prompts').getAttribute('href')).toBe('/dashboard/prompts/suggestions');
    await act(async () => button('Show all steps')?.click());
    const hrefs = [...part.querySelectorAll('[data-setup-step] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(hrefs.filter((href) => href?.startsWith('/dashboard/brands/'))).toEqual([]);

    // A click, here or with Ctrl/Cmd for a new tab, picks the card's brand.
    // (jsdom doesn't navigate: the clicks stay on the page.)
    container.addEventListener('click', (event) => event.preventDefault());
    await act(async () => link('prompts').click());
    expect(setActiveBrand).toHaveBeenCalledWith('b1');
    expect(track).toHaveBeenCalledWith('today_setup_step_clicked', { step: 'prompts' });
    setActiveBrand.mockClear();
    // A middle click opens a new tab: it picks the brand too; a right click doesn't.
    await act(async () => {
      link('topics').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 2 }));
    });
    expect(setActiveBrand).not.toHaveBeenCalled();
    await act(async () => {
      link('topics').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    });
    expect(setActiveBrand).toHaveBeenCalledWith('b1');
    setActiveBrand.mockClear();
    // A step off the Prompts page picks nothing: its page shows the brand on screen.
    await act(async () => link('competitors').click());
    expect(setActiveBrand).not.toHaveBeenCalled();
  });

  it('hides the steps for the brand when an admin or manager hides them', async () => {
    await draw();
    await act(async () => button('Hide')?.click());
    expect(reads.skipGettingStarted).toHaveBeenCalledWith('b1');
    expect(reads.hideCard).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith('today_setup_hidden', { by: 'brand' });
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();
  });

  it('hides the card for anyone else, and keeps it hidden on the next visit', async () => {
    canManage = false;
    await draw();
    await act(async () => button('Hide')?.click());
    expect(reads.skipGettingStarted).not.toHaveBeenCalled();
    expect(reads.hideCard).toHaveBeenCalledWith('b1', 'setup', null);
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    reads.readUserBrandState.mockResolvedValue({ navSeen: {}, focus: [], hidden: { setup: null } });
    await draw();
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();
  });

  it('is gone at 7 of 7, and after Getting started was skipped', async () => {
    reads.getGettingStarted.mockResolvedValue(setUp({ gsc: true, ga: true, firstVisit: true }));
    await draw();
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    reads.getGettingStarted.mockResolvedValue(setUp({ dismissedAt: '2026-10-21T00:00:00Z' }));
    await draw();
    expect(container.querySelector('[data-today-part="setup"]')).toBeNull();
  });

  it('adds the product feed after the snippet for an online store, opening the product catalog', async () => {
    reads.getGettingStarted.mockResolvedValue(setUp({ sellsOnline: true }));
    await draw();
    const part = container.querySelector('[data-today-part="setup"]')!;
    expect(part.textContent).toContain('Finish setting up4 of 8');
    expect([...part.querySelectorAll('[data-setup-step]')].map((li) => li.textContent)).toEqual([
      'Add the AI Traffic snippet5 min',
      'Add your product feed3 min',
    ]);
    expect(part.querySelector('[data-setup-step="feed"] a')?.getAttribute('href')).toBe(
      '/dashboard/settings/integrations?integration=product-catalog',
    );
  });

  describe('Getting started in the header, once the card is hidden', () => {
    const reopen = () => container.querySelector<HTMLButtonElement>('[data-setup-reopen]');
    const setupCard = () => container.querySelector('[data-today-part="setup"]');

    it('is not there while the card shows', async () => {
      await draw();
      expect(setupCard()).not.toBeNull();
      expect(reopen()).toBeNull();
    });

    it('brings back the steps an admin or manager hid, running Getting started again', async () => {
      await draw();
      await act(async () => button('Hide')?.click());
      expect(setupCard()).toBeNull();
      expect(reopen()?.textContent).toBe('Getting started · 2 steps left');
      await act(async () => reopen()!.click());
      expect(reads.startGettingStarted).toHaveBeenCalledWith('b1');
      expect(reads.showCard).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledWith('today_setup_reopened', { by: 'brand' });
      expect(setupCard()).not.toBeNull();
      expect(reopen()).toBeNull();
    });

    it('shows the card again for a person who hid it on an earlier visit', async () => {
      canManage = false;
      reads.readUserBrandState.mockResolvedValue({
        navSeen: {},
        focus: [],
        hidden: { setup: null },
      });
      await draw();
      expect(setupCard()).toBeNull();
      await act(async () => reopen()!.click());
      expect(reads.showCard).toHaveBeenCalledWith('b1', 'setup');
      expect(reads.startGettingStarted).not.toHaveBeenCalled();
      expect(setupCard()).not.toBeNull();
      expect(reopen()).toBeNull();
    });

    it('runs a brand’s skipped Getting started again for an admin or manager, and reads the steps again', async () => {
      reads.getGettingStarted
        .mockResolvedValueOnce(setUp({ dismissedAt: '2026-10-21T00:00:00Z' }))
        .mockResolvedValue(setUp());
      await draw();
      expect(setupCard()).toBeNull();
      await act(async () => reopen()!.click());
      expect(reads.startGettingStarted).toHaveBeenCalledWith('b1');
      expect(reads.getGettingStarted).toHaveBeenCalledTimes(2);
      expect(setupCard()).not.toBeNull();
    });

    it('is not offered for a brand’s skip the person can’t undo, nor with every step done', async () => {
      canManage = false;
      reads.getGettingStarted.mockResolvedValue(setUp({ dismissedAt: '2026-10-21T00:00:00Z' }));
      await draw();
      expect(reopen()).toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      canManage = true;
      reads.getGettingStarted.mockResolvedValue(
        setUp({ gsc: true, ga: true, firstVisit: true, dismissedAt: '2026-10-21T00:00:00Z' }),
      );
      await draw();
      expect(reopen()).toBeNull();
    });

    it('says so when it can’t bring the card back, and keeps the link', async () => {
      canManage = false;
      reads.readUserBrandState.mockResolvedValue({
        navSeen: {},
        focus: [],
        hidden: { setup: null },
      });
      reads.showCard.mockResolvedValue({ ok: false, error: 'failed' });
      await draw();
      await act(async () => reopen()!.click());
      expect(toast.error).toHaveBeenCalledWith("Couldn't show it. Try again.");
      expect(setupCard()).toBeNull();
      expect(reopen()).not.toBeNull();
    });
  });

  it('asks an admin or manager whether to run it for a brand added beside others', async () => {
    reads.getGettingStarted.mockResolvedValueOnce(setUp({ confirmedAt: null }));
    await draw();
    const part = container.querySelector('[data-today-part="setup"]')!;
    expect(part.textContent).toContain('Run Getting started for Brewline Coffee?');
    await act(async () => button('Run Getting started')?.click());
    expect(reads.startGettingStarted).toHaveBeenCalledWith('b1');
    expect(reads.getGettingStarted).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('[data-setup-step]')).toHaveLength(2);
  });
  describe("on a brand's first day", () => {
    const firstDay = {
      firstName: 'Alex',
      engines: ['ChatGPT', 'Google Gemini'],
      prompts: [
        {
          id: 'p1',
          text: 'Best whole bean coffee for espresso?',
          topic: 'Espresso',
          demand: 'high',
        },
        {
          id: 'p2',
          text: 'Easiest coffee on a sensitive stomach?',
          topic: 'Low-acid',
          demand: null,
        },
      ],
      total: 22,
      checked: false,
      platforms: ['chatgpt-web', 'gemini-web'],
      models: [],
      suggestions: [{ id: 's1', text: 'Is single-origin coffee worth the price?' }],
      spots: { left: 28, limit: 50, plan: 'Starter' },
    };
    beforeEach(() => {
      reads.getTodayOverview.mockResolvedValue({
        ...overview,
        lastRunAt: null,
        trackedPrompts: 22,
      });
      reads.getTodayFirstDay.mockResolvedValue(firstDay);
      reads.getGettingStarted.mockResolvedValue(setUp({ kpiSetupAt: null }));
      reads.markPromptsChecked.mockResolvedValue({ ok: true });
      reads.setPromptActive.mockResolvedValue({ prompt: {} });
      reads.acceptSuggestion.mockResolvedValue({ promptId: 'p9' });
      firstRun = { progress: { current: 7, total: 44 } };
    });

    it('welcomes the person, shows the answers coming in, and asks them to check the prompts', async () => {
      await draw();
      expect(text('header p')).toBe(
        "Welcome, Alex · Brewline Coffee · we're asking ChatGPT and Google Gemini your questions right now",
      );
      const cells = [...container.querySelectorAll('ol[aria-label="Your loop"] li')].map(
        (li) => li.textContent,
      );
      expect(cells).toEqual([
        '1 · Prompts · you are here22 tracked',
        '2 · AI answers7 of 44 in',
        '3 · ActionsTomorrow',
        '4 · Done—',
        '5 · Results—',
      ]);
      expect(titles()).toEqual([
        'Check the prompts we track for you',
        'Worth tracking too',
        'While you wait · optional',
      ]);
      const rows = [...container.querySelectorAll('[data-prompt-id]')].map((li) => li.textContent);
      expect(rows[0]).toBe('Best whole bean coffee for espresso?Espresso · high demand');
      expect(text('[data-today-part="worth"]')).toContain(
        'From your website. 28 of 50 prompt locations left on Starter.',
      );
      // No normal day's parts, no summary row, and no reads for them.
      expect(container.querySelector('[data-today-row="summary"]')).toBeNull();
      expect(reads.getTodayFocus).not.toHaveBeenCalled();
      expect(reads.getTodayStanding).not.toHaveBeenCalled();
      expect(reads.getTodayWaiting).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledWith('today_viewed', { state: 'day1' });
      expect(reads.markSeen).toHaveBeenCalledWith('b1', 'today');
    });

    it('stops tracking a prompt that doesn’t fit, and keeps Looks good for the brand', async () => {
      await draw();
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[data-prompt-id="p1"] button')?.click(),
      );
      expect(reads.setPromptActive).toHaveBeenCalledWith('p1', false);
      expect(track).toHaveBeenCalledWith('today_prompt_removed');
      expect(container.querySelector('[data-prompt-id="p1"]')).toBeNull();
      await act(async () => button('Looks good')?.click());
      expect(reads.markPromptsChecked).toHaveBeenCalledWith('b1');
      expect(track).toHaveBeenCalledWith('today_prompts_checked');
      expect(container.querySelector('[data-today-part="prompts"]')).toBeNull();
    });

    it('tracks a stored suggestion, and reads the day again', async () => {
      await draw();
      await act(async () => button('Track')?.click());
      expect(reads.acceptSuggestion).toHaveBeenCalledWith(
        's1',
        expect.objectContaining({ platforms: expect.any(Array) }),
      );
      expect(reads.getTodayFirstDay).toHaveBeenCalledTimes(2);
    });

    it('offers the open set-up steps and, with Chat on, the tour while the person waits', async () => {
      await draw();
      const wait = container.querySelector('[data-today-part="wait"]')!;
      expect([...wait.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        'Connect Google Search Console2 min',
        'Set one goal for this month1 min',
        'Take the 2-minute tour2 min',
      ]);
      await act(async () => button('Take the 2-minute tour2 min')?.click());
      expect(tour.show).toHaveBeenCalledWith('visibility', 'everything');
    });

    it('hides Worth tracking too without suggestions, and the tour without Chat', async () => {
      chatOn = false;
      canManage = false;
      reads.getTodayFirstDay.mockResolvedValue({ ...firstDay, suggestions: [], spots: null });
      await draw();
      expect(titles()).toEqual(['Check the prompts we track for you', 'While you wait · optional']);
      expect(text('[data-today-part="wait"]')).not.toContain('tour');
      // Anyone else can't remove or add, and Looks good hides the check for them.
      expect(container.querySelector('[data-prompt-id="p1"] button')).toBeNull();
      expect(button('+ Add a prompt')).toBeUndefined();
      await act(async () => button('Looks good')?.click());
      expect(reads.hideCard).toHaveBeenCalledWith('b1', 'prompts_check', null);
    });
  });
  describe('on Mondays', () => {
    const lastWeek = {
      visibility: { ...standing, score: 53.9, change: 3.5 },
      done: {
        count: 2,
        actions: [
          { id: 'd1', kind: 'recover_lost_citations', payload: {} },
          { id: 'd2', kind: 'recover_lost_citations', payload: {} },
        ],
      },
      results: { count: 1, actions: [{ id: 'd1', kind: 'recover_lost_citations', payload: {} }] },
    };
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-16T09:00:00Z'));
      reads.getTodayLastWeek.mockResolvedValue(lastWeek);
    });

    it("sums up last week in the loop strip's place, and names this week's focus", async () => {
      await draw();
      expect(reads.getTodayLastWeek).toHaveBeenCalledWith('b1', expect.any(String));
      expect(container.querySelector('ol[aria-label="Your loop"]')).toBeNull();
      const week = container.querySelector('[data-today-part="week"]')!;
      expect(week.textContent).toContain('Visibility53.9 +3.5from 50.4 · #2 of 5');
      expect(week.textContent).toContain('Actions done2');
      expect(week.textContent).toContain('Results in1 improved');
      expect(week.querySelector('a')?.getAttribute('href')).toBe('/dashboard/reports');
      expect(titles()).toContain("This week's focus");
      expect(titles()).not.toContain('Where you stand');
      expect(track).toHaveBeenCalledWith(
        'today_viewed',
        expect.objectContaining({ state: 'monday' }),
      );
    });

    it('keeps the normal day before the brand has a full week of runs', async () => {
      reads.getTodayLastWeek.mockResolvedValue(null);
      await draw();
      expect(container.querySelector('ol[aria-label="Your loop"]')).not.toBeNull();
      expect(titles()).toContain("Today's focus");
      expect(titles()).toContain('Where you stand');
    });
  });

  describe('after the plan ended', () => {
    const openUpgrade = vi.fn();
    beforeEach(() => {
      upgrade = { isLocked: true, reason: 'ended', adminName: null, openUpgrade };
      reads.getTodayEnded.mockResolvedValue({
        lastRunAt: '2026-11-14T05:00:00Z',
        trial: {
          score: 53.9,
          change: 3.5,
          rank: 2,
          of: 5,
          set: 'top',
          neighbour: { name: 'Northbound Roasters', gap: 6.2, ahead: false },
          competitors: [],
        },
        prompts: 22,
        competitors: 4,
        done: 2,
        improved: {
          count: 1,
          actions: [{ id: 'd1', kind: 'recover_lost_citations', payload: {} }],
        },
        open: 3,
        drafts: { count: 1, title: 'The low-acid buying guide' },
      });
    });

    it('reads what the trial found, read-only, with Choose a plan', async () => {
      await draw();
      expect(text('header')).toContain('tracking paused since Nov 14');
      expect(text('header')).toContain('Read-only until you choose a plan');
      const cells = [...container.querySelectorAll('ol[aria-label="Your loop"] li')].map(
        (li) => li.textContent,
      );
      expect(cells).toEqual([
        '1 · Prompts22 saved',
        '2 · AI answersPausedlast on Nov 14',
        '3 · Actions3 waiting',
        '4 · Done2 in the trial',
        '5 · Results53.9 +3.5over the trial',
      ]);
      expect(titles()).toEqual([
        'What your trial found',
        'Ready when you pick a plan',
        'Saved for you',
        'Picking up where you left off',
      ]);
      const found = text('[data-today-part="found"]');
      expect(found).toContain("Visibility rose from 50.4 to 53.9. You're #2 of 5 brands.");
      expect(found).toContain(
        'Northbound Roasters still scores 6.2 more. 3 actions are ready to close it.',
      );
      expect(text('[data-today-part="saved"]')).toContain(
        '1 draft waiting for your review: The low-acid buying guide.',
      );
      // The focus is read-only: no Skip, no Start; "Needs a plan" opens the upgrade dialog.
      expect(button('Skip for now')).toBeUndefined();
      // Nor Today's queue: no chips, Up next or Later while read-only.
      expect(reads.getTodayQueue).not.toHaveBeenCalled();
      expect(container.querySelector('[data-chip]')).toBeNull();
      await act(async () => button('Needs a plan')?.click());
      expect(openUpgrade).toHaveBeenCalledTimes(1);
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[data-action="today.choosePlan"]')?.click(),
      );
      expect(track).toHaveBeenCalledWith('today_choose_plan_clicked');
      expect(openUpgrade).toHaveBeenCalledTimes(2);
      expect(text('main, div')).toContain('Chat can still read your past answers and data.');
      expect(reads.getTodayWaiting).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledWith(
        'today_viewed',
        expect.objectContaining({ state: 'ended' }),
      );
    });

    it('is the normal Today while a payment is retried', async () => {
      upgrade = { isLocked: true, reason: 'payment_failed', adminName: null, openUpgrade };
      await draw();
      expect(titles()).toContain("Today's focus");
      expect(reads.getTodayEnded).not.toHaveBeenCalled();
    });
  });

  describe("Open a new area, a brand's first days (topic suggestions mockup, 2026-12-11)", () => {
    const step = () => container.querySelector('[data-today-part="new-areas"]');

    it('names the catalog categories no topic covers and links to the ideas', async () => {
      reads.getTodayNewAreas.mockResolvedValue({
        total: 4,
        catalog: 2,
        names: ['School uniforms', 'Kids swimwear'],
      });
      await draw();
      expect(reads.getTodayNewAreas).toHaveBeenCalledWith('b1');
      expect(step()!.textContent).toContain('Next step');
      expect(step()!.textContent).toContain('Open a new area');
      expect(step()!.textContent).toContain(
        'Your catalog has 2 categories no topic covers. Add a topic and see whether AI answers show you there too.',
      );
      expect(step()!.querySelector('a')?.getAttribute('href')).toBe(
        '/dashboard/prompts/suggestions#discover-topics',
      );
      expect(track).toHaveBeenCalledWith('today_new_areas_shown', { catalog: true });
    });

    it('names the ideas when none is from the catalog', async () => {
      reads.getTodayNewAreas.mockResolvedValue({
        total: 3,
        catalog: 0,
        names: ['Raincoats', 'Organic cotton'],
      });
      await draw();
      expect(step()!.textContent).toContain(
        '3 topic ideas are ready, such as Raincoats, Organic cotton.',
      );
    });

    it('hides for the person for 30 days with Not now', async () => {
      reads.getTodayNewAreas.mockResolvedValue({ total: 1, catalog: 0, names: ['Raincoats'] });
      await draw();
      await act(async () =>
        [...step()!.querySelectorAll('button')].find((b) => b.textContent === 'Not now')!.click(),
      );
      expect(step()).toBeNull();
      const [brand, key, until] = reads.hideCard.mock.calls.at(-1)!;
      expect([brand, key]).toEqual(['b1', 'new-areas']);
      expect(
        Date.parse(String(until instanceof Date ? until.toISOString() : until)),
      ).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    });

    it('is only for admins and managers, and not read without Prompts on the menu', async () => {
      canManage = false;
      await draw();
      expect(step()).toBeNull();
      expect(reads.getTodayNewAreas).not.toHaveBeenCalled();
      act(() => root.unmount());
      root = createRoot(container);
      canManage = true;
      hidden = new Set(['prompts']);
      await draw();
      expect(reads.getTodayNewAreas).not.toHaveBeenCalled();
    });
  });

  describe('New area to track', () => {
    const topic = {
      candidate: {
        key: 'cold brew',
        name: 'Cold brew',
        source: 'catalog',
        catalog: { suggestionId: 't1', category: 'Coffee > Cold brew', products: 4 },
        search: { count: 3, sources: ['gsc'] },
        businessHub: null,
        llmSuggestionId: null,
        topicId: null,
        competitors: ['Northbound Roasters', 'Kettle & Crate'],
      },
      spots: { left: 3, plan: 'Starter' },
    };
    const ideas = [
      { id: 'i1', text: 'best cold brew coffee concentrate' },
      { id: 'i2', text: 'how to make cold brew at home' },
      { id: 'i3', text: 'cold brew vs iced coffee caffeine' },
      { id: 'i4', text: 'low acid cold brew for sensitive stomachs' },
    ];
    const card = () => container.querySelector('[data-today-part="topic"]');
    const boxes = () => [...card()!.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')];
    const waits = () =>
      [...card()!.querySelectorAll('li')].map((li) => li.querySelector('[data-waits]') !== null);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-16T09:00:00Z'));
      reads.getTodayLastWeek.mockResolvedValue(null);
      reads.getTodayTopic.mockResolvedValue(topic);
      reads.openTopicCard.mockResolvedValue({
        ok: true,
        topic: { id: 'topic-9', name: 'Cold brew' },
        ideas,
      });
      reads.trackTopicPrompts.mockResolvedValue({ ok: true, added: 3, waiting: 1 });
    });

    it("offers a topic on the person's Monday, under Since yesterday, with why and the spots", async () => {
      await draw();
      expect(reads.getTodayTopic).toHaveBeenCalledWith('b1');
      const parts = titles();
      expect(parts.indexOf('Cold brew')).toBe(parts.indexOf('Since yesterday · 3') + 1);
      expect(card()!.className).toContain('border-dashed');
      expect(card()!.textContent).toContain('New area to track');
      expect(card()!.textContent).toContain(
        'No topic you track covers it yet. You sell 4 products in Coffee > Cold brew. ' +
          'People look for it: 3 prompt ideas from your Search Console are about it. ' +
          'AI answers name Northbound Roasters and Kettle & Crate here.',
      );
      expect(card()!.textContent).toContain('Needs 5 prompt locations · 3 left on Starter');
      expect(button('Suggest 5 prompts')).toBeDefined();
      expect(track).toHaveBeenCalledWith('today_topic_card_shown', { source: 'catalog' });
    });

    it("waits for today's focus to be finished on any other day", async () => {
      vi.setSystemTime(new Date('2026-11-18T09:00:00Z'));
      await draw();
      expect(card()).toBeNull();
      expect(reads.getTodayTopic).not.toHaveBeenCalled();

      act(() => root.unmount());
      root = createRoot(container);
      reads.getTodayFocus.mockResolvedValue([]);
      await draw();
      expect(card()).not.toBeNull();
    });

    it('is only for admins and managers with Prompts on their menu', async () => {
      canManage = false;
      await draw();
      expect(card()).toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      canManage = true;
      hidden = new Set(['prompts']);
      await draw();
      expect(card()).toBeNull();
      expect(reads.getTodayTopic).not.toHaveBeenCalled();
    });

    it('snoozes the topic for the person for 30 days with Not now', async () => {
      await draw();
      await act(async () => button('Not now')?.click());
      expect(reads.hideCard).toHaveBeenCalledWith(
        'b1',
        'topic:cold brew',
        new Date('2026-12-16T09:00:00Z'),
      );
      expect(track).toHaveBeenCalledWith('today_topic_not_now', { source: 'catalog' });
      expect(card()).toBeNull();
    });

    it('makes the topic, lists its stored ideas, marks the one past the spots and tracks the ticked', async () => {
      await draw();
      await act(async () => button('Suggest 5 prompts')?.click());
      expect(track).toHaveBeenCalledWith('today_topic_suggest_clicked', { source: 'catalog' });
      expect(reads.openTopicCard).toHaveBeenCalledWith('b1', {
        name: 'Cold brew',
        suggestionId: 't1',
        topicId: null,
      });
      // Stored ideas first: no prompts are written.
      expect(reads.writeTopicPrompts).not.toHaveBeenCalled();
      expect(boxes().map((box) => box.getAttribute('aria-checked'))).toEqual([
        'true',
        'true',
        'true',
        'true',
      ]);
      expect(waits()).toEqual([false, false, false, true]);
      expect(card()!.textContent).toContain(
        "1 prompt past your plan's limit will be saved as waiting",
      );
      // One unticked: the rest fit in the 3 spots.
      await act(async () => boxes()[1].click());
      expect(waits()).toEqual([false, false, false, false]);
      await act(async () => boxes()[1].click());

      await act(async () => button('Track 4 prompts')?.click());
      expect(reads.trackTopicPrompts).toHaveBeenCalledWith(
        'b1',
        'topic-9',
        ideas.map((idea) => ({ ideaId: idea.id, text: idea.text })),
        expect.objectContaining({ platforms: expect.any(Array) }),
      );
      expect(card()!.textContent).toContain(
        '3 added to Cold brew, 1 waiting because your plan is full.',
      );
      expect(card()!.querySelector('a')?.getAttribute('href')).toBe(
        '/dashboard/prompts/topics/topic-9',
      );
      expect(toast.warning).toHaveBeenCalledWith(
        '3 added, 1 waiting · plan full',
        expect.anything(),
      );
      expect(track).toHaveBeenCalledWith('prompt_saved_waiting', { path: 'topic_card', count: 1 });
    });

    it('has the per-topic generator write 5 once when the topic has no stored ideas', async () => {
      reads.openTopicCard.mockResolvedValue({
        ok: true,
        topic: { id: 'topic-9', name: 'Cold brew' },
        ideas: [],
      });
      reads.writeTopicPrompts.mockResolvedValue({
        ok: true,
        prompts: ['best cold brew maker', 'is cold brew less acidic'],
      });
      reads.trackTopicPrompts.mockResolvedValue({ ok: true, added: 2, waiting: 0 });
      await draw();
      await act(async () => button('Suggest 5 prompts')?.click());
      expect(reads.writeTopicPrompts).toHaveBeenCalledTimes(1);
      expect(reads.writeTopicPrompts).toHaveBeenCalledWith('b1', 'topic-9');
      expect(card()!.textContent).toContain('Written just now for this topic.');
      await act(async () => button('Track 2 prompts')?.click());
      expect(reads.trackTopicPrompts).toHaveBeenCalledWith(
        'b1',
        'topic-9',
        [
          { ideaId: null, text: 'best cold brew maker' },
          { ideaId: null, text: 'is cold brew less acidic' },
        ],
        expect.objectContaining({ platforms: expect.any(Array) }),
      );
      expect(card()!.textContent).toContain('2 prompts added to Cold brew.');
      expect(toast.warning).not.toHaveBeenCalled();
    });

    it('offers to try again when the prompts could not be written', async () => {
      reads.openTopicCard.mockResolvedValue({
        ok: true,
        topic: { id: 'topic-9', name: 'Cold brew' },
        ideas: [],
      });
      reads.writeTopicPrompts.mockResolvedValueOnce({ ok: false, error: 'failed' });
      reads.writeTopicPrompts.mockResolvedValueOnce({
        ok: true,
        prompts: ['best cold brew maker'],
      });
      await draw();
      await act(async () => button('Suggest 5 prompts')?.click());
      expect(card()!.textContent).toContain("Couldn't write prompts just now.");
      await act(async () => button('Try again')?.click());
      expect(reads.writeTopicPrompts).toHaveBeenCalledTimes(2);
      expect(button('Track 1 prompt')).toBeDefined();
    });
  });
  describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
    const view = () => chatPage.mock.lastCall![0].view;

    it("sends each part's rows once it has read, by the code each shows, with its part", async () => {
      reads.getTodayFocus.mockResolvedValue([
        card('a1', { action: action('a1', { brandNo: 4 }) }),
        card('a2', { action: action('a2', { brandNo: 12 }) }),
      ]);
      reads.getTodayChanges.mockResolvedValue({
        ...changes,
        items: [signal('s1', { brandNo: 7 }), signal('s2')],
      });
      await draw();
      const page = chatPage.mock.lastCall![0];
      expect(page.pageName).toBe('Today');
      // Focus by AC code, Since yesterday by S- code (else its id), Waiting's draft by id and its
      // due action by code; an agent's run, reviews and ideas carry no ref a read takes.
      expect(view().rows.map((row: { ref: string }) => row.ref)).toEqual([
        'AC-04',
        'AC-12',
        'S-07',
        's2',
        'd1',
        'AC-1',
      ]);
      expect(view().rows[0].label).toMatch(/^Today's focus: /);
      expect(view().rows[2].label).toMatch(/^Since yesterday: /);
      expect(view().rows[4]).toEqual({ ref: 'd1', label: 'Waiting for you: Low-acid guide' });
      // A page of parts, not one list: no count.
      expect(view()).not.toHaveProperty('total');
    });

    it('sends no rows while its parts read, and none of another brand', async () => {
      reads.getTodayFocus.mockReturnValue(new Promise(() => {}));
      reads.getTodayChanges.mockReturnValue(new Promise(() => {}));
      reads.getTodayWaiting.mockReturnValue(new Promise(() => {}));
      await draw();
      expect(view()).toEqual({});
    });
  });
});
