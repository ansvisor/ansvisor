import { act, isValidElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import type { FocusCard } from '@/lib/actions/today-focus';
import type { TodayOverview } from '@/lib/actions/today';
import type { TodayStanding } from '@/lib/action-center/focus';
import { actionItemFromRow } from '@/lib/action-center/rows';
import { UpgradeDialogContext, type UpgradeDialogState } from '@/components/providers/upgrade-gate';
import { buildPlaybook, type PlaybookFacts } from '@/lib/playbooks/state';
import { resetViewFacts } from '@/lib/action-center/view-facts';
import { useMenuStateStore } from '@/stores/use-menu-state-store';
import { parseAiLedger } from '@/lib/ai-ledger';
import messages from '../../../../../../../messages/en.json';

/**
 * Action Center › Today (SIMPLE_NAV): not found while the simplified layout
 * is off; with it on, the Action Center's header with the day, brand and
 * when answers came in, the facts row, then the Actions card on its Today
 * view: Waiting for your OK, Do these first, Next in your playbook. The
 * reads start together (getTodayStart, run here as it is).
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
        { id: 'b1', name: 'Brewline Coffee', isActive: true },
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
  skipPlaybookStep: vi.fn(async () => ({ ok: true })),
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
vi.mock('@/lib/action-center-reads', () => reads);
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
vi.mock('@/lib/actions/prompt-suggestions', () => ({
  acceptSuggestion: reads.acceptSuggestion,
  getPromptSuggestions: vi.fn(async () => ({ ok: true, suggestions: [] })),
  trackSuggestions: vi.fn(),
}));
// What the playbook's rows open in place; none is opened here.
vi.mock('@/lib/actions/team', () => ({ listBrandMembers: vi.fn(async () => []) }));
vi.mock('@/lib/actions/competitor', () => ({}));
vi.mock('@/components/competitors/suggest-competitors-dialog', () => ({
  SuggestCompetitorsDialog: () => null,
}));
vi.mock('@/components/integrations/brand-google-integrations', () => ({
  IntegrationsTab: () => null,
}));
vi.mock('@/components/settings/hubspot-card', () => ({ HubspotCard: () => null }));
vi.mock('@/components/content/new-content-dialog', () => ({ NewContentDialog: () => null }));
vi.mock('@/lib/actions/playbooks', () => ({
  getPlaybook: reads.getPlaybook,
  skipPlaybookStep: reads.skipPlaybookStep,
  markPlaybookStepOpened: vi.fn(async () => ({ ok: true })),
  assignPlaybookStep: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/hooks/use-feature-gate', () => ({ useFeatureGate: () => ({ canUse: () => true }) }));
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
vi.mock('@/lib/actions/prompt-fill', () => ({ getPromptFill: vi.fn(async () => null) }));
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

const RECOMMENDED = { option: 'rival', share: 0.4 };
/** The brand's playbook on a route since 12 Nov, or none picked yet. */
const playbook = (option: string | null, over: Partial<PlaybookFacts> = {}) => ({
  ...buildPlaybook({
    type: 'ecommerce',
    record: option
      ? { option, startedAt: '2026-11-12T09:00:00Z', baseline: { prompts: 12 } }
      : null,
    facts: {
      catalogSynced: true,
      firstVisit: true,
      gsc: false,
      ga: false,
      hubspot: false,
      promptLocationsUsed: 12,
      promptLocationLimit: 250,
      brandPrompts: 12,
      competitors: 4,
      kpis: false,
      topics: 0,
      firstAnswerAt: '2026-11-12T12:00:00Z',
      opened: {},
      drafts: [],
      audits: 0,
      agentRuns: 0,
      ...over,
    },
    steps: {},
    shown: RECOMMENDED.option,
    now: TUESDAY,
  }),
  recommendation: RECOMMENDED,
  results: null,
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
  reads.getPlaybook.mockResolvedValue(null);
  resetViewFacts();
  reads.getTodayWaiting.mockResolvedValue(waiting);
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
/** The facts row's cells, as read. */
const facts = () => [...container.querySelectorAll('[data-fact]')].map((cell) => cell.textContent);
/** The card's groups, by their titles. */
const groups = () =>
  [...container.querySelectorAll('[data-slot="actions-card"] h3[id^="today-"]')].map(
    (h) => h.textContent,
  );
// A title's own words: an (i)'s hidden explanation isn't part of it.
const titles = () =>
  [...container.querySelectorAll('h2')].map((h) => {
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

  it('heads the page with the day, the brand and when AI answers came in, then the facts', async () => {
    await draw();
    // One title for the area; the page's name follows it for screen readers only.
    expect(text('h1')).toBe('Action Center: Today');
    expect(container.querySelector('h1 .sr-only')?.textContent).toBe(': Today');
    expect(text('header p')).toMatch(
      /^\w+day, \w{3} \d{1,2} · Brewline Coffee · AI answers updated 1 hour ago$/,
    );
    expect(container.querySelector('[data-testid="tabs"]')).not.toBeNull();
    expect(facts()).toEqual([
      'Visibility score53.9 /100 +0.4 in 7 days',
      'Rank#2 of 5',
      'Done this week1 action',
      'Playbook–',
    ]);
    expect(reads.getTodayOverview).toHaveBeenCalledWith('b1', expect.any(String));
  });

  it("shows a first run's answers coming in", async () => {
    firstRun = { progress: { current: 7, total: 44 } };
    reads.getTodayOverview.mockResolvedValue({ ...overview, lastRunAt: null });
    reads.getTodayFirstDay.mockRejectedValue(new Error('down'));
    await draw();
    expect(text('[data-fact="answers"]')).toBe('First answers7 of 44 so far');
    expect(text('[data-fact="score"]')).toBe('Visibility score– after the first answers');
  });

  it('lists what waits first, then what to do first, in one card with the three views', async () => {
    await draw();
    expect(groups()).toEqual(['Waiting for your OK', 'Do these first']);
    const views = [...container.querySelectorAll('[data-action-view]')];
    expect(views.map((v) => [v.textContent, v.getAttribute('href')])).toEqual([
      // 5 things wait and 3 actions are in focus; 3 actions are open on the brand.
      ['Today8', '/dashboard/action-center/today'],
      ['Playbook', '/dashboard/action-center/playbook'],
      ['All3', '/dashboard/action-center/actions'],
    ]);
    expect(views[0].getAttribute('aria-current')).toBe('page');
    for (const section of container.querySelectorAll('section')) {
      const id = section.getAttribute('aria-labelledby');
      expect(id && container.querySelector(`[id="${id}"]`)).toBeTruthy();
    }
    expect(container.querySelector('[data-action="actions.newAction"]')?.getAttribute('href')).toBe(
      '/dashboard/action-center/actions?new=1',
    );
    // The changes since yesterday are on Signals, and aren't read here.
    expect(reads.getTodayChanges).not.toHaveBeenCalled();
    expect(reads.getGettingStarted).not.toHaveBeenCalled();
  });

  it('gives black to one button of a group only: the row to start with', async () => {
    await draw();
    const black = (part: string) =>
      [...container.querySelectorAll(`[data-today-part="${part}"] li`)].map((row) =>
        [...row.querySelectorAll('a, button')].some((b) => b.className.includes('bg-primary')),
      );
    expect(black('waiting')).toEqual([true, false, false, false, false]);
    expect(black('focus')).toEqual([true, false, false]);
  });

  it('lists the playbook’s next two steps last, with their own buttons', async () => {
    reads.getPlaybook.mockResolvedValue(playbook('shelf'));
    await draw();
    expect(groups()).toEqual(['Waiting for your OK', 'Do these first', 'Next in your playbook']);
    const part = container.querySelector('[data-today-part="playbook"]')!;
    expect(part.textContent).toContain('AI shopping · day 6 of 14');
    const steps = [...part.querySelectorAll('[data-step]')];
    expect(steps.map((s) => s.getAttribute('data-state'))).toEqual(['open', 'open']);
    expect(steps[0].textContent).toContain('Connect Search Console and Google Analytics');
    expect(steps[0].querySelector('[data-action="connect_google"]')).not.toBeNull();
    // Giving a step to a person is on the Playbook.
    expect(part.querySelector('select')).toBeNull();
    expect(text('[data-fact="playbook"]')).toMatch(/^Playbook\d+ of 16 steps · day 6 of 14$/);
    expect(text('[data-count="playbook"]')).toMatch(/^\d+$/);
  });

  it('skips a playbook step in place, and reads the playbook again', async () => {
    reads.getPlaybook.mockResolvedValue(playbook('shelf'));
    await draw();
    const before = reads.getPlaybook.mock.calls.length;
    const row = container.querySelector('[data-step="google"]')!;
    await act(async () =>
      [...row.querySelectorAll('button')].find((b) => b.textContent === 'Skip for now')?.click(),
    );
    expect(reads.skipPlaybookStep).toHaveBeenCalledWith('b1', 'google', true);
    expect(reads.getPlaybook.mock.calls.length).toBe(before + 1);
  });

  it('asks for a route before one is picked, naming the recommended one', async () => {
    reads.getPlaybook.mockResolvedValue(playbook(null));
    await draw();
    const part = container.querySelector('[data-today-part="playbook"]')!;
    expect(part.textContent).toContain('Recommended route: Beat your rival');
    expect(part.querySelector('a')?.textContent).toBe('Choose');
    expect(part.querySelector('a')?.getAttribute('href')).toBe('/dashboard/action-center/playbook');
    expect(text('[data-fact="playbook"]')).toBe('Playbook– choose a route');
    expect(container.querySelector('[data-count="playbook"]')).toBeNull();
  });

  it('shows how far a new brand’s data has come under the card, only with nothing to do first', async () => {
    reads.getTodayDataStatus.mockResolvedValueOnce({
      runs: { have: 3, need: 7 },
      watching: [
        { kind: 'create_content_for_topics', signals: 2, wait: { unit: 'runs', have: 3, need: 7 } },
      ],
    });
    reads.getTodayFocus.mockResolvedValue([]);
    await draw();
    const bar = container.querySelector('[data-today-part="data-status"]')!;
    expect(bar.textContent).toContain('Collecting data · 3/7 runs');
    expect(bar.querySelector('[data-watched="create_content_for_topics"]')).not.toBeNull();
    expect(
      bar.compareDocumentPosition(container.querySelector('[data-slot="actions-card"]')!) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  it('leaves the data status to Signals while there is an action to do first', async () => {
    reads.getTodayDataStatus.mockResolvedValueOnce({ runs: { have: 3, need: 7 }, watching: [] });
    await draw();
    expect(container.querySelector('[data-today-part="data-status"]')).toBeNull();
  });

  it('leaves the data status out once the data is mature', async () => {
    reads.getTodayDataStatus.mockResolvedValueOnce({ runs: { have: 30, need: 7 }, watching: [] });
    reads.getTodayFocus.mockResolvedValue([]);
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

    it('says it under the card, from yesterday in the ledger, with no set-up line beside it', async () => {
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
        line.compareDocumentPosition(container.querySelector('[data-slot="actions-card"]')!) &
          Node.DOCUMENT_POSITION_PRECEDING,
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
    const all = playbook('shelf');
    const phases = all.phases.map((phase) => ({
      ...phase,
      steps: phase.steps.map((step) => ({ ...step, state: 'done' as const })),
    }));
    reads.getPlaybook.mockResolvedValue({ ...all, phases, complete: all.total, next: null });
    await draw();
    expect(container.querySelector('[data-today-part="playbook"]')).toBeNull();
    expect(text('[data-fact="playbook"]')).toBe('Playbook16 of 16 steps, all done');
    expect(container.querySelector('[data-count="playbook"]')).toBeNull();
  });

  it("lists the focus with its score, why and steps, and opens each action's drawer", async () => {
    await draw();
    const rows = [...container.querySelectorAll('[data-focus-id]')];
    expect(rows.map((row) => row.getAttribute('data-focus-id'))).toEqual(['a1', 'a2', 'a3']);
    expect(rows[0].textContent).toContain('Recover lost citations');
    expect(rows[0].textContent).toContain('Citations you held consistently are gone.');
    expect(rows[0].textContent).toMatch(/^80/);
    expect(rows[0].textContent).toContain('0 of 4 steps done');
    expect(rows[0].querySelector('[data-source="lost"]')?.textContent).toBe('Lost');
    expect(rows[0].querySelector('[title="High impact"]')).not.toBeNull();
    expect(rows[1].textContent).toContain('New');
    expect(rows[1].querySelector('[title="Medium impact"]')).not.toBeNull();
    expect(rows[0].querySelector('a')?.textContent).toBe('Start');
    expect(rows[2].querySelector('a')?.textContent).toBe('Continue');
    expect(rows[0].querySelector('[data-action="today.focus.agent"]')).toBeNull();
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
    expect(track).toHaveBeenCalledWith(
      'today_viewed',
      expect.objectContaining({
        state: 'normal',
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

  it('offers the agent beside Start where it can do the first step', async () => {
    reads.getTodayFocus.mockResolvedValue([card('a1', { who: 'agent' })]);
    await draw();
    const links = [...container.querySelectorAll('[data-focus-id="a1"] a')];
    expect(links.map((a) => a.textContent)).toEqual(['Let the agent do it', 'Start']);
    for (const link of links)
      expect(link.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a1');
  });

  it("never shows the last brand's rows after a brand switch", async () => {
    // The new brand's focus is still reading when its waiting rows have read.
    reads.getTodayFocus.mockImplementation((brandId: string) =>
      brandId === 'b1' ? Promise.resolve([card('a3')]) : new Promise<FocusCard[]>(() => {}),
    );
    await draw();
    expect(container.querySelector('a[href$="action=a3"]')).not.toBeNull();
    activeBrandId = 'b2';
    await draw();
    expect(reads.getTodayWaiting).toHaveBeenCalledWith('b2', expect.any(String));
    expect(container.querySelector('a[href$="action=a3"]')).toBeNull();
    // Both groups are in before either shows, and the count waits for them too.
    expect(container.querySelector('[data-skeleton="today"]')).not.toBeNull();
    expect(container.querySelector('[data-count="today"]')).toBeNull();
  });

  it('dates a paused brand’s score by its last run, with no change (owner, 11 Dec 2026)', async () => {
    fresh.value = { stale: true, paused: true, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await draw();
    expect(text('[data-fact="score"]')).toBe(
      'Visibility score53.9 /100 tracking paused · last run Oct 8',
    );
  });

  it('says no new run came in for a brand with none in 36 hours', async () => {
    fresh.value = { stale: true, paused: false, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await draw();
    expect(text('[data-fact="score"]')).toContain('no new run since Oct 8');
  });

  it('hides only the part whose read failed', async () => {
    reads.getTodayFocus.mockRejectedValue(new Error('down'));
    reads.getTodayStanding.mockRejectedValue(new Error('down'));
    await draw();
    expect(groups()).toEqual(['Waiting for your OK']);
    expect(text('[data-fact="score"]')).toBe('Visibility score–');
    expect(text('[data-fact="done"]')).toBe('Done this week1 action');
  });

  it('says how many shipped changes are being measured beside what was done, linked to Reports (Proof Engine PR 3)', async () => {
    reads.getTodayOverview.mockResolvedValue({ ...overview, measuring: 2 });
    await draw();
    expect(text('[data-fact="done"]')).toBe('Done this week1 action · 2 changes being measured');
    expect(container.querySelector('[data-facts-measuring]')?.getAttribute('href')).toBe(
      '/dashboard/reports/impact',
    );
  });

  it('says nothing more there with none being measured', async () => {
    reads.getTodayOverview.mockResolvedValue({ ...overview, measuring: 0 });
    await draw();
    expect(text('[data-fact="done"]')).toBe('Done this week1 action');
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

  it('has no waiting group with nothing waiting, and the demo brand gets the normal day', async () => {
    const none = { drafts: [], actions: [], reviews: null, ideas: null };
    reads.getTodayWaiting.mockResolvedValue({ ...waiting, ...none });
    chats = [];
    upgrade = {
      isLocked: true,
      isDemo: true,
      reason: 'ended',
      adminName: null,
      openUpgrade: vi.fn(),
    };
    await draw();
    expect(groups()).toEqual(['Do these first']);
    expect(text('[data-count="today"]')).toBe('3');
  });

  describe('while it reads', () => {
    const pending = () => new Promise<never>(() => {});

    it('holds the card’s place before the overview is in, and reads nothing of the day yet', async () => {
      reads.getTodayOverview.mockImplementation(pending);
      await draw();
      expect(container.querySelector('[data-skeleton="today"]')).not.toBeNull();
      expect(container.querySelectorAll('[data-fact]')).toHaveLength(4);
      expect(reads.getTodayFocus).not.toHaveBeenCalled();
      expect(reads.getTodayWaiting).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('starts every part together, and shows the first two groups at once', async () => {
      let focusIn: (cards: FocusCard[]) => void = () => {};
      reads.getTodayFocus.mockImplementation(
        () => new Promise<FocusCard[]>((resolve) => (focusIn = resolve)),
      );
      await draw();
      for (const read of [
        reads.getTodayOverview,
        reads.readUserBrandState,
        reads.getTodayFocus,
        reads.getTodayWaiting,
        reads.getPlaybook,
        reads.getTodayStanding,
      ]) {
        expect(read).toHaveBeenCalledTimes(1);
      }
      // What waits has read, but showing it alone would let the focus push in under it.
      expect(container.querySelector('[data-skeleton="today"]')).not.toBeNull();
      expect(
        container.querySelector('[data-today-part="waiting"]')?.closest('[hidden]'),
      ).not.toBeNull();
      await act(async () => focusIn([card('a1')]));
      expect(container.querySelector('[data-skeleton="today"]')).toBeNull();
      expect(
        container.querySelector('[data-today-part="waiting"]')?.closest('[hidden]'),
      ).toBeNull();
      expect(container.querySelector('[data-focus-id="a1"]')).not.toBeNull();
    });
  });

  it('lists what waits for the person, each row with its one-verb button', async () => {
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
    expect(link('drafts')?.textContent).toBe('Review');
    expect(link('drafts')?.getAttribute('title')).toBe('Review 2 drafts');
    expect(link('drafts')?.getAttribute('href')).toBe('/dashboard/content/library?tab=in_review');
    expect(rows[2].textContent).toContain('Due today: Validate across AI platforms.');
    expect(link('due')?.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a7');
    expect(link('review')?.getAttribute('href')).toBe('/dashboard/action-center/review');
    expect(link('review')?.getAttribute('data-action')).toBe('today.needsReview');
    expect(rows[4].textContent).toContain('2 new prompt ideas from your Search Console.');
    await act(async () => (link('ideas') as HTMLAnchorElement).click());
    expect(track).toHaveBeenCalledWith('today_waiting_clicked', { type: 'ideas' });
    expect(rows.map((row) => row.querySelector('a')?.textContent)).toEqual([
      'Review',
      'Review',
      'Open',
      'Review',
      'See',
    ]);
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
      expect(text('[data-count="today"]')).toBe('9');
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

  it('says prompts wait (plan full), with Swap and, on Starter, See Growth', async () => {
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
      ['See Growth', '/dashboard/settings?tab=billing'],
      ['Swap', '/dashboard/prompts/tracked?status=waiting&swap=1'],
    ]);
    expect(links[1].getAttribute('title')).toBe('Make room');
    await act(async () => links[0].click());
    expect(track).toHaveBeenCalledWith('prompt_limit_see_growth', { source: 'today' });
    await act(async () => links[1].click());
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
    ).toEqual([['Track', '/dashboard/prompts/tracked?status=waiting&swap=1']]);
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
      reads.getPlaybook.mockResolvedValue(playbook(null, { firstAnswerAt: null }));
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
      expect(text('[data-fact="score"]')).toBe('Visibility score– after the first answers');
      expect(text('[data-fact="answers"]')).toBe('First answers7 of 44 so far');
      expect(groups()).toEqual(['Setup', 'Coming next']);
      const setup = container.querySelector('[data-today-part="setup"]')!;
      const rows = [...setup.querySelectorAll('ul > li')];
      // The prompts to check, the playbook's open setup steps, then picking a route.
      expect(rows[0].textContent).toContain('Check the prompts we track for you');
      expect(setup.querySelector('[data-step="google"]')).not.toBeNull();
      expect(setup.querySelector('[data-step="feed"]')).toBeNull();
      expect(rows[rows.length - 1].getAttribute('data-playbook-next')).toBe('choose');
      expect(text('[data-count="today"]')).toBe(String(rows.length));
      expect(text('[data-today-part="next"]')).toContain(
        '7 of 44 answers are in. We check them every night and list what to do here.',
      );
      // Unfolded in place, with the ideas worth tracking under them.
      expect(container.querySelector('[data-prompt-id]')).toBeNull();
      await act(async () => button('Check')?.click());
      const prompts = [...container.querySelectorAll('[data-prompt-id]')].map(
        (li) => li.textContent,
      );
      expect(prompts[0]).toBe('Best whole bean coffee for espresso?Espresso · high demand');
      expect(text('[data-today-part="worth"]')).toContain(
        'From your website. 28 of 50 prompt locations left on Starter.',
      );
      // No normal day's parts, and no reads for them.
      expect(reads.getTodayFocus).not.toHaveBeenCalled();
      expect(reads.getTodayStanding).not.toHaveBeenCalled();
      expect(reads.getTodayWaiting).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledWith('today_viewed', { state: 'day1' });
      expect(reads.markSeen).toHaveBeenCalledWith('b1', 'today');
    });

    it('stops tracking a prompt that doesn’t fit, and keeps Looks good for the brand', async () => {
      await draw();
      await act(async () => button('Check')?.click());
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
      await act(async () => button('Check')?.click());
      await act(async () => button('Track')?.click());
      expect(reads.acceptSuggestion).toHaveBeenCalledWith(
        's1',
        expect.objectContaining({ platforms: expect.any(Array) }),
      );
      expect(reads.getTodayFirstDay).toHaveBeenCalledTimes(2);
    });

    it('folds the steps already done, and leads to the Guide’s Recommended setup', async () => {
      await draw();
      expect(container.querySelector('[data-guide-setup]')?.getAttribute('href')).toBe(
        '/dashboard/guide?area=setup',
      );
      const done = container.querySelector('[data-done-steps]')!;
      expect(done.textContent).toMatch(/^\d+ steps? done·Show·More to connect/);
      await act(async () => done.querySelector<HTMLButtonElement>('[data-show-done]')?.click());
      expect(done.querySelector('[data-step="feed"]')?.getAttribute('data-state')).toBe('done');
    });

    it('hides Worth tracking too without suggestions', async () => {
      canManage = false;
      reads.getTodayFirstDay.mockResolvedValue({ ...firstDay, suggestions: [], spots: null });
      await draw();
      expect(container.querySelector('[data-guide-setup]')).toBeNull();
      await act(async () => button('Check')?.click());
      expect(container.querySelector('[data-today-part="worth"]')).toBeNull();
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

    it('sums up last week under the card, the facts and the groups as on any day', async () => {
      await draw();
      expect(reads.getTodayLastWeek).toHaveBeenCalledWith('b1', expect.any(String));
      expect(container.querySelectorAll('[data-fact]')).toHaveLength(4);
      const week = container.querySelector('[data-today-part="week"]')!;
      expect(week.textContent).toContain('Visibility53.9 +3.5from 50.4 · #2 of 5');
      expect(week.textContent).toContain('Actions done2');
      expect(week.textContent).toContain('Results in1 improved');
      expect(week.querySelector('a')?.getAttribute('href')).toBe('/dashboard/reports');
      expect(groups()).toContain('Do these first');
      expect(track).toHaveBeenCalledWith(
        'today_viewed',
        expect.objectContaining({ state: 'monday' }),
      );
    });

    it('keeps the normal day before the brand has a full week of runs', async () => {
      reads.getTodayLastWeek.mockResolvedValue(null);
      await draw();
      expect(container.querySelector('[data-today-part="week"]')).toBeNull();
      expect(groups()).toContain('Do these first');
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
      expect(facts()).toEqual([
        'Visibility score53.9 +3.5 over the trial',
        'Done in the trial2 in the trial',
        'Open actions3 waiting',
        'Tracked prompts22 saved',
      ]);
      expect(titles()).toEqual([
        'What your trial found',
        'Actions',
        'Saved for you',
        'Picking up where you left off',
      ]);
      expect(groups()).toEqual(['Ready when you pick a plan']);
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
      expect(groups()).toContain('Do these first');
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

    it("offers a topic on the person's Monday, under the card, with why and the spots", async () => {
      await draw();
      expect(reads.getTodayTopic).toHaveBeenCalledWith('b1');
      expect(titles()).toEqual(['Actions', 'Cold brew']);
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
      await draw();
      const page = chatPage.mock.lastCall![0];
      expect(page.pageName).toBe('Today');
      // In the page's order: what waits, a draft by its id and a due action by its code (an
      // agent's run, reviews and ideas carry no ref a read takes), then the focus by AC code.
      expect(view().rows.map((row: { ref: string }) => row.ref)).toEqual([
        'd1',
        'AC-1',
        'AC-04',
        'AC-12',
      ]);
      expect(view().rows[0]).toEqual({ ref: 'd1', label: 'Waiting for your OK: Low-acid guide' });
      expect(view().rows[2].label).toMatch(/^Do these first: /);
      // A page of parts, not one list: no count.
      expect(view()).not.toHaveProperty('total');
    });

    it('sends no rows while its parts read, and none of another brand', async () => {
      reads.getTodayFocus.mockReturnValue(new Promise(() => {}));
      reads.getTodayWaiting.mockReturnValue(new Promise(() => {}));
      await draw();
      expect(view()).toEqual({});
    });
  });
});
