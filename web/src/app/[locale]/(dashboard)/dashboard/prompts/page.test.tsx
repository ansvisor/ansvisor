import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSheetStatus, writeGoogleSheet } from '@/lib/integrations-client';
import { forgetReads } from '@/lib/read-cache';
import { emptyHeaders, nestedControls, prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { Prompt } from '@/types';
import type { FirstRun } from '@/hooks/use-first-run';
import type { RunProgress } from '@/lib/run-progress';

/** The search opens from its small button (owner, 22 Dec 2026): click it, then the field. */
function openSearch(root: ParentNode): HTMLInputElement {
  const button = root.querySelector<HTMLButtonElement>('button[aria-label="Search prompts"]');
  if (button) act(() => button.click());
  return root.querySelector<HTMLInputElement>('input[placeholder="Search prompts…"]')!;
}

vi.mock('@/lib/integrations-client', async (original) => ({
  ...(await original<typeof import('@/lib/integrations-client')>()),
  readSheetStatus: vi.fn(async () => ({ ok: true, value: { configured: false, accountId: null } })),
  writeGoogleSheet: vi.fn(),
}));

/**
 * Tracked Prompts on a read-only workspace (plan not active): Add prompt,
 * the row menu, the bulk bar and Analyze open the upgrade dialog, labelled
 * with what was clicked, and write nothing; on an active plan they work as
 * before. The volumes the server refuses it don't read as an outage. The
 * Location filter stays off Query Fan-out, which doesn't use it, and Chat's
 * side panel hears of a location only on the tab that reads one. The header
 * (the owner's one-row mockup, 2026-11-30): a line under the title, one row
 * of tabs (Tracked, Suggestions, Topics, Fan-outs, Volumes) with the date
 * range, Export CSV, a "…" menu and Add prompt at its right, Location in the
 * table's filter row and a quiet line for the prompts missing volume and
 * competition, a little apart from the filters. The Volume column is the
 * Demand column (2026-12-14): green bars from Google searches, never a number
 * of AI searches, and Search Console doesn't move them.
 */

const actions = vi.hoisted(() => ({
  getPromptsPageData: vi.fn(),
  setPromptActive: vi.fn(),
  setPromptsActive: vi.fn(),
  deletePrompt: vi.fn(),
  deletePrompts: vi.fn(),
  importPrompts: vi.fn(),
  updatePrompt: vi.fn(),
  getLocationQuota: vi.fn(),
  getPromptLocationMatrix: vi.fn(),
  bulkUpdatePromptLocations: vi.fn(),
  bulkUpdatePromptTags: vi.fn(),
}));
vi.mock('@/lib/actions/prompt', () => actions);
// The table's reads go through /api/prompts/read (lib/prompts-reads.ts): the
// rows as getPromptsPageData gives them, and the volumes beside them, here
// what that mock's answer holds (`volumesDegraded`: the volumes read fails).
type PageDataMock = {
  volumes?: unknown[];
  quota?: unknown;
  volumesDegraded?: boolean;
  volumeStatus?: unknown;
};
const pageReads = vi.hoisted(() => ({
  readPromptVolumeStatus: vi.fn(async () => null),
  readPromptTexts: vi.fn(async () => [] as string[]),
  readPromptsPageData: vi.fn(),
  readPromptVolumes: vi.fn(),
  readPromptTablePage: vi.fn(),
  readMatchingPrompts: vi.fn(),
  readPromptPlatformFigures: vi.fn(),
  readPromptOrigins: vi.fn(),
  readRivalLeads: vi.fn(),
}));
// The module's own constants (VOLUME_READ_RETRIES) stay as they are.
// Named views (#4238): none unless a test gives some.
const viewActions = vi.hoisted(() => ({
  getSavedViews: vi.fn(async (): Promise<unknown> => ({ views: [], rivals: {} })),
  createSavedView: vi.fn(),
  updateSavedView: vi.fn(),
  deleteSavedView: vi.fn(),
}));
vi.mock('@/lib/actions/saved-views', () => viewActions);
vi.mock('@/lib/prompts-reads', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/prompts-reads')>()),
  ...pageReads,
}));
const volumesFromPageData = async () => {
  const page = (await actions.getPromptsPageData.getMockImplementation()?.('b1')) as
    | PageDataMock
    | undefined;
  if (page?.volumesDegraded) throw new Error('Failed to load volumes');
  return {
    volumes: page?.volumes ?? [],
    quota: page?.quota ?? null,
    status: page?.volumeStatus ?? null,
  };
};
vi.mock('@/lib/actions/tracking-countries', () => ({ getTrackingCountries: async () => [] }));
const volumes = vi.hoisted(() => ({
  getVolumeAnalysisStatus: vi.fn(async () => null),
}));
vi.mock('@/lib/actions/volumes', () => volumes);
// The brand's locations, as the Location filter reads them (through
// /api/visibility/read, as Visibility does): none unless a test says so.
const filterOptions = vi.hoisted(() => ({ regions: [] as string[] }));
const visibilityReads = vi.hoisted(() => ({
  getBrandFilterOptions: vi.fn(async () => ({ regions: filterOptions.regions })),
  // The day's run while it goes on: none unless a test says so.
  getRunProgress: vi.fn(async (): Promise<RunProgress | null> => null),
  // What the person hid on the brand: nothing unless a test says so.
  readUserBrandState: vi.fn(async () => ({ navSeen: {}, focus: [], hidden: {} })),
}));
const cardActions = vi.hoisted(() => ({
  hideCard: vi.fn(async (): Promise<{ ok: boolean }> => ({ ok: true })),
  showCard: vi.fn(async (): Promise<{ ok: boolean }> => ({ ok: true })),
}));
vi.mock('@/lib/actions/user-brand-state', () => cardActions);
vi.mock('@/lib/visibility-reads', () => visibilityReads);
// The brand's topics, as the Add Prompt dialog reads them: one unless a test says none.
const topicActions = vi.hoisted(() => ({ getTopics: vi.fn() }));
vi.mock('@/lib/actions/topic', () => topicActions);
const promptTopic = vi.hoisted(() => ({ movePromptsToTopic: vi.fn() }));
vi.mock('@/lib/actions/prompt-topic', () => promptTopic);
const COFFEE_TOPIC = {
  id: 't1',
  brandId: 'b1',
  name: 'Coffee',
  isActive: true,
  createdAt: '2026-09-01T00:00:00.000Z',
};
const contentUsage = vi.hoisted(() => ({ value: null as object | null }));
const getOpenSuggestionForPrompt = vi.hoisted(() =>
  vi.fn(async (): Promise<string | null> => null),
);
vi.mock('@/lib/actions/content', () => ({
  getContentUsage: vi.fn(async () => contentUsage.value),
  getGenerationJobStatus: vi.fn(),
  getOpenSuggestionForPrompt,
  suggestContentForPrompt: vi.fn(),
}));
vi.mock('@/lib/actions/content-drafts', () => ({ getDraftForPrompt: vi.fn(async () => null) }));
vi.mock('@/lib/actions/prompt-workflow', () => ({ setPromptWorkStatus: vi.fn() }));
// Start (New content) and the Positions panel have tests of their own.
vi.mock('@/components/content/new-content-dialog', () => ({ NewContentDialog: () => null }));
// The panel's props, as the page opens it.
const sheet = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock('@/components/prompts/prompt-positions-sheet', () => ({
  PromptPositionsSheet: (props: Record<string, unknown>) => {
    sheet.props = props;
    return null;
  },
}));
// Improve actions still tracked, by prompt id (PROMPT-008): none unless a test says so.
const improving = vi.hoisted(() => ({ getImprovingPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt-positions', () => improving);
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: role.canManage }) }));
// The swap dialog's reads (Simplify PR 16).
const swap = vi.hoisted(() => ({ getSwapOptions: vi.fn(), swapPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt-swap', () => swap);
// The brand's first run: null unless a test says it goes on.
const firstRun = vi.hoisted(() => ({
  run: null as FirstRun | null,
  finished: new Set<(brandId: string) => void>(),
}));
vi.mock('@/hooks/use-first-run', () => ({
  FIRST_RUN_ROWS_POLL_MS: 20_000,
  useFirstRun: () => firstRun.run,
  onFirstRunFinished: (listener: (brandId: string) => void) => {
    firstRun.finished.add(listener);
    return () => firstRun.finished.delete(listener);
  },
}));
// The Topics tab has tests of its own; here, what the page asks of it.
const topicsTab = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('./_topics-tab', () => ({
  TopicsTab: (props: Record<string, unknown>) => {
    topicsTab.props.push(props);
    // The page's date range goes in the tab's own card (owner, 24 Dec 2026).
    return <div data-testid="topics-tab">{props.dateRange as ReactNode}</div>;
  },
}));
vi.mock('./_fanout-tab', () => ({
  QueryFanoutTab: ({ dateRange }: { dateRange?: ReactNode }) => (
    <div data-testid="fanout-tab">{dateRange}</div>
  ),
}));
const suggestionsTab = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('./_suggestions-tab', () => ({
  SuggestionsTab: (props: Record<string, unknown>) => {
    suggestionsTab.props.push(props);
    return <div data-testid="suggestions-tab" />;
  },
}));
// A download's name, without reading the workspace's white-label kit.
vi.mock('@/lib/white-label/export-name', () => ({
  exportFileName: vi.fn(async (rest: string) => `Ansvisor_${rest}`),
}));

// The workspace's brands: b1 unless a test switches brands mid-render.
const brandState = vi.hoisted(() => ({
  current: {
    activeBrandId: 'b1',
    brands: [{ id: 'b1', slug: 'acme', name: 'Acme' }],
  } as {
    activeBrandId: string;
    brands: { id: string; slug: string; name: string; isActive?: boolean }[];
  },
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) =>
    select({ getActiveBrand: () => null, ...brandState.current }),
}));
// The brand's freshness: tracked and current unless a test pauses it.
const CURRENT = vi.hoisted(() => ({
  stale: false,
  paused: false,
  lastDataAt: null as string | null,
}));
const fresh = vi.hoisted(() => ({ current: CURRENT }));
vi.mock('@/components/providers/brand-freshness-provider', async (original) => ({
  ...(await original<object>()),
  useBrandFreshness: () => fresh.current,
}));
// The page's query string: empty unless a test says otherwise.
const query = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(query.search) }));
// The route names the tab: Tracked unless a test opens Insights.
const nav = vi.hoisted(() => ({ pathname: '/dashboard/prompts/tracked', push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
}));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  }),
);
vi.mock('sonner', () => ({ toast }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
// Track now's API call. Which prompts have no answers comes with the table's read.
const trackNowApi = vi.hoisted(() => ({ trackPromptsNow: vi.fn() }));
vi.mock('@/lib/track-now', () => trackNowApi);
const jobStore = vi.hoisted(() => ({
  saveTrackingJob: vi.fn(),
  loadTrackingJob: vi.fn((): unknown => null),
}));
vi.mock('@/lib/tracking-job-store', () => jobStore);

// A brand's first results (prompts/first-results): none unless a test says so.
const firstResults = vi.hoisted(() => ({ getFirstResults: vi.fn() }));
vi.mock('@/lib/actions/first-results', () => firstResults);

const { default: PromptsPage } = await import('./page');
const { ChatPageSetterContext } = await import('@/components/chat/panel/chat-panel-context');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt: Prompt = {
  id: 'p1',
  promptSetId: 'set-1',
  text: 'Best coffee subscription?',
  platforms: ['chatgpt'],
  regions: ['US'],
  models: [],
  isActive: true,
  workStatus: null,
  targetUrlCount: 0,
  citedUrlCount: 0,
  tags: [],
  createdAt: '2026-09-01T00:00:00.000Z',
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(isLocked: boolean, setChatPage: ((page: unknown) => void) | null = null) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatPageSetterContext.Provider value={setChatPage}>
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <PromptsPage />
          </UpgradeDialogContext.Provider>
        </ChatPageSetterContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  );
const dialog = () => document.querySelector('[role="dialog"]');
// The quiet line above the table for the prompts missing volume and competition, and its Analyze.

beforeEach(() => {
  vi.clearAllMocks();
  nav.pathname = '/dashboard/prompts/tracked';
  query.search = '';
  role.canManage = true;
  brandState.current = {
    activeBrandId: 'b1',
    brands: [{ id: 'b1', slug: 'acme', name: 'Acme' }],
  };
  actions.bulkUpdatePromptTags.mockResolvedValue({ updated: 1, unchanged: 0, blocked: 0 });
  swap.getSwapOptions.mockResolvedValue({ error: 'not read in these tests' });
  filterOptions.regions = [];
  fresh.current = CURRENT;
  firstRun.run = null;
  contentUsage.value = null;
  getOpenSuggestionForPrompt.mockResolvedValue(null);
  improving.getImprovingPrompts.mockResolvedValue({});
  sheet.props = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, json: async () => ({}) })),
  );
  actions.getPromptsPageData.mockResolvedValue({
    volumes: [],
    quota: null,
    promptSets: [{ prompts: [prompt] }],
    visibility: {},
    positions: {},
  });
  actions.setPromptsActive.mockResolvedValue({ updated: 1 });
  // Reset, not cleared: a test's one-off answers never reach the next one.
  pageReads.readPromptsPageData
    .mockReset()
    .mockImplementation((...args: unknown[]) => actions.getPromptsPageData(...args));
  pageReads.readPromptVolumes.mockReset().mockImplementation(volumesFromPageData);
  pageReads.readPromptTablePage.mockReset();
  pageReads.readPromptPlatformFigures.mockReset();
  pageReads.readPromptOrigins.mockReset().mockResolvedValue(null);
  pageReads.readRivalLeads.mockReset().mockResolvedValue([]);
  visibilityReads.getBrandFilterOptions
    .mockReset()
    .mockImplementation(async () => ({ regions: filterOptions.regions }));
  topicActions.getTopics.mockResolvedValue([COFFEE_TOPIC]);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// Each test opens the page fresh: nothing kept from the one before.
afterEach(() => forgetReads());

describe("the table's columns", () => {
  it('have set widths, so they stay in place as other rows are drawn', async () => {
    await render(false);
    const table = container.querySelector<HTMLTableElement>('[data-slot="table"]')!;
    expect(table.className).toContain('table-fixed');
    const cols = [...table.querySelectorAll('col')];
    expect(cols).toHaveLength(table.tHead!.rows[0].cells.length);
    // Prompt has none: it takes the room left.
    expect(cols[0].style.width).toBe('');
    for (const col of cols.slice(1)) expect(col.style.width).toMatch(/^\d+px$/);
  });
});

describe("Tracked Prompts during the brand's first run", () => {
  it('reads the table again once the run is done, for this brand only', async () => {
    await render(false);
    const reads = actions.getPromptsPageData.mock.calls.length;

    await act(async () => firstRun.finished.forEach((listener) => listener('b2')));
    expect(actions.getPromptsPageData.mock.calls.length).toBe(reads);

    await act(async () => firstRun.finished.forEach((listener) => listener('b1')));
    expect(actions.getPromptsPageData.mock.calls.length).toBeGreaterThan(reads);
  });

  it('says the first answers are arriving above the table, and nothing once it is done', async () => {
    firstRun.run = {
      brandId: 'b1',
      queued: false,
      progress: { current: 18, total: 40 },
      left: { minutes: 6 },
    };
    await render(false);
    expect(container.textContent).toContain(
      'Your first answers are arriving (18 of 40) · ~6 min. Rows fill in as answers come in.',
    );

    firstRun.run = null;
    await render(false);
    expect(container.textContent).not.toContain('Your first answers are arriving');
  });

  describe('while it brings answers in', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const twentySeconds = () => act(async () => void vi.advanceTimersByTime(20_000));
    const going = (queued = false): FirstRun => ({
      brandId: 'b1',
      queued,
      progress: null,
      left: null,
    });

    it('reads the table again every 20 seconds, its rows staying up meanwhile', async () => {
      firstRun.run = going();
      await render(false);
      const reads = pageReads.readPromptsPageData.mock.calls.length;
      const rows = deferred<unknown>();
      pageReads.readPromptsPageData.mockReturnValueOnce(rows.promise);

      await twentySeconds();
      expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(reads + 1);
      expect(container.textContent).toContain('Best coffee subscription?');

      await act(async () => rows.resolve(await actions.getPromptsPageData()));
      await twentySeconds();
      expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(reads + 2);
    });

    it('keeps the rows, and says nothing, when such a read fails', async () => {
      firstRun.run = going();
      await render(false);
      pageReads.readPromptsPageData.mockRejectedValueOnce(new Error('timeout'));
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

      await twentySeconds();
      expect(container.textContent).toContain('Best coffee subscription?');
      expect(toast.error).not.toHaveBeenCalled();
      quiet.mockRestore();
    });

    it('reads nothing more while the run is queued, after it, or in a hidden tab', async () => {
      firstRun.run = going(true);
      await render(false);
      const reads = pageReads.readPromptsPageData.mock.calls.length;
      await twentySeconds();
      expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(reads);

      firstRun.run = null;
      await render(false);
      await twentySeconds();
      expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(reads);

      firstRun.run = going();
      await render(false);
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      await twentySeconds();
      expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(reads);
      hidden.mockRestore();
    });
  });
});

describe("Tracked Prompts in a brand's first days", () => {
  const fresh = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const led: Prompt = { ...prompt, id: 'p1', text: 'Best coffee subscription?', createdAt: fresh };
  const fine: Prompt = { ...prompt, id: 'p2', text: 'Cheapest coffee beans?', createdAt: fresh };
  const answers = (score: number) => ({
    avgVisibility: score,
    avgVisibilityVisible: score,
    totalMentions: 1,
    totalCitations: 0,
    runs: 2,
    visibleRuns: 1,
    visibilityRate: 50,
    score,
    mentionAnswers: score > 0 ? 1 : 0,
    citationAnswers: 0,
    positionFactor: null,
    lastRunAt: fresh,
  });
  const at = (performance: string, avg: number | null) => ({
    avg,
    delta: null,
    dots: [],
    performance,
  });

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [fine, led] }],
      visibility: { p1: answers(0), p2: answers(60) },
      positions: { p1: at('missing', null), p2: at('best', 1) },
    });
    firstResults.getFirstResults.mockResolvedValue({
      answers: 4,
      due: { prompts: 2, platforms: 2, answers: 4 },
      answersWithBrand: 2,
      leaders: { p1: { name: 'Profound', position: 1 } },
      rivals: [{ id: 'c1', name: 'Profound', promptIds: ['p1'] }],
      topRival: { id: 'c1', name: 'Profound', promptIds: ['p1'] },
    });
  });

  beforeEach(() => {
    pageReads.readRivalLeads.mockResolvedValue([{ id: 'c1', name: 'Profound', promptIds: ['p1'] }]);
  });

  const rows = () => [...container.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');

  it('says how the first answers went, lists the furthest behind first and names who leads', async () => {
    await render(false);
    expect(firstResults.getFirstResults).toHaveBeenCalledWith('b1');
    expect(container.textContent).toContain(
      "2 prompts × 2 platforms × 24h = 4 answers. You're in 2 of them.",
    );
    expect(container.textContent).toContain('Profound is ahead of you on 1 prompt.');
    expect(rows()[0]).toContain('Best coffee subscription?');
    expect(rows()[0]).toContain('Profound #1');
    expect(rows()[0]).toContain('Fix this first');
    expect(rows()[1]).not.toContain('Fix this first');
    expect(container.querySelectorAll('[data-leader]')).toHaveLength(1);
  });

  it('counts every answer of a longer range, and reads who is ahead over it', async () => {
    query.search = 'range=7d';
    await render(false);
    // Two prompts of one platform with two days' answers each.
    expect(container.textContent).toContain(
      "2 prompts × 1 platform × 7d: 4 answers. You're in 1 of them.",
    );
    expect(pageReads.readRivalLeads).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ region: null, platform: null }),
    );
    expect(container.textContent).toContain('Profound is ahead of you on 1 prompt.');
  });

  it('wraps the words of a prompt that is not named, clear of See answer', async () => {
    await render(false);
    const words = [...container.querySelectorAll('[data-position-word]')];
    expect(words.map((w) => w.textContent)).toEqual(['Not mentioned']);
    // Its cell keeps numbers on one line; long words must not run out of it.
    expect(words[0].className).toContain('whitespace-normal');
  });

  it('narrows the table to the prompts the competitor leads, until Show all', async () => {
    await render(false);
    await act(async () => button('Show this prompt')?.click());
    expect(rows().some((r) => r.includes('Cheapest coffee beans?'))).toBe(false);
    // The heading counts what the narrowed list shows, out of all the brand's prompts.
    expect(container.textContent).toContain('1 of 2 prompts');
    await act(async () => button('Show all')?.click());
    expect(rows().some((r) => r.includes('Cheapest coffee beans?'))).toBe(true);
    expect(container.textContent).toContain('2 of 2 prompts');
  });

  it('picks that competitor in the filter, and Clear filters brings the rest back', async () => {
    await render(false);
    const clear = () => container.querySelector<HTMLButtonElement>('[data-clear-filters]');
    const filter = () =>
      container.querySelector('[data-rival-filter]')!.textContent!.replace('▼', '');
    expect(clear()).toBeNull();
    expect(filter()).toBe('Competitor');
    await act(async () => button('Show this prompt')?.click());
    expect(filter()).toBe('Competitor: Profound');
    // The latest answers say who is ahead: nothing more is read.
    expect(pageReads.readRivalLeads).not.toHaveBeenCalled();
    await act(async () => clear()!.click());
    expect(filter()).toBe('Competitor');
    expect(container.textContent).toContain('2 of 2 prompts');
    expect(button('Show this prompt')).toBeTruthy();
    expect(clear()).toBeNull();
  });

  it('opens the panel from See answer, and the Improve tab from Fix this first', async () => {
    await render(false);
    await act(async () => button('See answer')?.click());
    expect(sheet.props?.prompt).toMatchObject({ id: 'p1' });
    await act(async () => button('Fix this first')?.click());
    expect(sheet.props?.initialTab).toBe('improve');
  });

  it('opens on every column, with nothing left to add', async () => {
    await render(false);
    const heads = [...container.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    for (const name of ['Topic', 'Work', 'Visibility', 'Mentions', 'Positions', 'Source']) {
      expect(
        heads.some((h) => h?.startsWith(name)),
        name,
      ).toBe(true);
    }
    expect(container.querySelector('button[aria-label="Add column"]')).toBeNull();
  });

  it('reads and shows none of it for an older brand', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt] }],
      visibility: { p1: answers(0) },
      positions: { p1: at('missing', null) },
    });
    await render(false);
    expect(firstResults.getFirstResults).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Your first results are in');
    expect(button('See answer')).toBeUndefined();
  });

  it('waits while the first run still goes on', async () => {
    firstRun.run = { brandId: 'b1', queued: false, progress: null, left: null };
    await render(false);
    expect(firstResults.getFirstResults).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Your first results are in');
  });
});

describe('Tracked Prompts on a read-only workspace', () => {
  it('opens the upgrade dialog from Add prompt, not the Add Prompt dialog', async () => {
    await render(true);
    await act(async () => button('Add prompt')!.click());
    expect(openUpgrade).toHaveBeenCalledWith('Adding prompts needs a plan');
    expect(dialog()).toBeNull();
  });

  it('opens Add Prompt on an active plan', async () => {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('opens Add Prompt on Bulk import for ?add=bulk, once', async () => {
    query.search = 'add=bulk';
    window.history.replaceState(null, '', '/dashboard/prompts/tracked?add=bulk');
    try {
      await render(false);
      expect(dialog()?.textContent).toContain('Paste prompts');
      expect(window.location.search).toBe('');
    } finally {
      query.search = '';
      window.history.replaceState(null, '', '/');
    }
  });

  it('pauses nothing from the row menu or the bulk bar', async () => {
    await render(true);
    const trigger = container.querySelector<HTMLElement>(
      `[aria-label="Actions for ${prompt.text}"]`,
    )!;
    await act(async () => trigger.click());
    const pause = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === 'Pause tracking',
    )!;
    await act(async () => pause.click());
    expect(openUpgrade).toHaveBeenCalledTimes(1);
    expect(openUpgrade).toHaveBeenLastCalledWith('Pausing prompts needs a plan');
    expect(actions.setPromptActive).not.toHaveBeenCalled();

    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${prompt.text}"]`)!;
    await act(async () => box.click());
    await act(async () => button('Pause')!.click());
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(openUpgrade).toHaveBeenLastCalledWith('Pausing prompts needs a plan');
    expect(actions.setPromptsActive).not.toHaveBeenCalled();
  });

  it('pauses from the bulk bar on an active plan', async () => {
    await render(false);
    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${prompt.text}"]`)!;
    await act(async () => box.click());
    await act(async () => button('Pause')!.click());
    expect(actions.setPromptsActive).toHaveBeenCalledWith(['p1'], false);
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

describe("the Work cell's Improve link (PROMPT-008)", () => {
  const other: Prompt = { ...prompt, id: 'p2', text: 'Cheapest coffee beans?' };
  const AC12 = { actionId: 'a12', actionNo: 1497, brandNo: 12, avgBefore: null, avgAfter: null };
  const links = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.textContent === 'AC-12 · Improving',
    );

  const withImproving = (improvingByPrompt: Record<string, typeof AC12>) =>
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, other] }],
      visibility: {},
      positions: {},
      improving: improvingByPrompt,
    });

  beforeEach(() => {
    withImproving({ p1: AC12 });
  });

  it('shows it once, under the Work chip, only on rows whose Improve action is still tracked', async () => {
    await render(false);
    // It comes with the table's read: no read of its own, a page or a row at a time.
    expect(improving.getImprovingPrompts).not.toHaveBeenCalled();
    expect(actions.getPromptsPageData).toHaveBeenCalledTimes(1);
    expect(links()).toHaveLength(1);
    expect(links()[0].closest('td')).toBe(cellOf(prompt, 'Work'));
    expect(links()[0].title).toBe('Open the Improve tab · AC-12 is still being tracked');
  });

  it('shows it under the position once Work is hidden, and only there', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, other] }],
      visibility: {},
      positions: {},
      improving: { p1: AC12 },
      tableViews: { mine: { order: ['work', 'positions'], hidden: ['work'] }, brand: null },
    });
    await render(false);
    expect(links()).toHaveLength(1);
    expect(links()[0].closest('td')).toBe(cellOf(prompt, 'Positions'));
  });

  it("opens the prompt's panel on its Improve tab", async () => {
    await render(false);
    expect(sheet.props?.prompt).toBeNull();
    await act(async () => links()[0].click());
    expect(sheet.props).toMatchObject({
      prompt: { id: 'p1', text: prompt.text },
      initialTab: 'improve',
    });
  });

  it('leaves the Work cell as it was on rows without one', async () => {
    withImproving({});
    await render(false);
    expect(links()).toHaveLength(0);
    expect(container.textContent).not.toContain('Improving');
  });
});

describe('the Platforms column, with the work status in the row menu and the panel', () => {
  const three: Prompt = {
    ...prompt,
    id: 'p2',
    text: 'Best espresso beans?',
    platforms: ['chatgpt', 'gemini', 'google-aio'],
  };
  const five: Prompt = {
    ...prompt,
    id: 'p3',
    text: 'Coffee beans delivered weekly?',
    platforms: ['copilot', 'google-aio', 'chatgpt', 'google-ai-mode', 'gemini'],
  };
  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, three, five] }],
      visibility: {},
      positions: {},
    });
  });
  const names = (p: Prompt) =>
    [...cellOf(p, 'Platforms').querySelectorAll('[data-platforms] > [title]')].map((el) =>
      el.getAttribute('title'),
    );

  it("shows each prompt's platforms as logos, named on hover, beside Work", async () => {
    await render(false);
    const heads = [...container.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads).toEqual(expect.arrayContaining(['Platforms', 'Work']));
    expect(names(prompt)).toEqual(['ChatGPT']);
    expect(names(three)).toEqual(['ChatGPT', 'Gemini', 'Google AI Overviews']);
  });

  it('shows three logos on one line, in a fixed order, and the rest as +N more', async () => {
    await render(false);
    expect(names(five)).toEqual(['ChatGPT', 'Gemini', 'Google AI Overviews']);
    const more = cellOf(five, 'Platforms').querySelector('[data-platforms-more]');
    expect(more?.textContent).toBe('+2 more');
    expect(more?.getAttribute('aria-label')).toBe(
      'Also tracked on: Google AI Mode, Microsoft Copilot',
    );
    expect(cellOf(three, 'Platforms').querySelector('[data-platforms-more]')).toBeNull();
  });

  it('sets the work status from the row menu', async () => {
    const workflow = await import('@/lib/actions/prompt-workflow');
    vi.mocked(workflow.setPromptWorkStatus).mockResolvedValue(undefined);
    await render(false);
    const trigger = container.querySelector<HTMLElement>(
      `[aria-label="Actions for ${prompt.text}"]`,
    )!;
    await act(async () => trigger.click());
    const item = (text: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.textContent === text,
      );
    await act(async () => item('Set work status')!.click());
    await act(async () => item('In progress')!.click());
    expect(workflow.setPromptWorkStatus).toHaveBeenCalledWith('p1', 'in_progress');
  });

  it('hands the panel the work status, to set in its header', async () => {
    const workflow = await import('@/lib/actions/prompt-workflow');
    vi.mocked(workflow.setPromptWorkStatus).mockResolvedValue(undefined);
    query.search = 'positions=p2';
    await render(false);
    expect(sheet.props).toMatchObject({ prompt: { id: 'p2' }, workStatus: null });
    await act(async () => (sheet.props!.onWorkStatusChange as (s: string | null) => void)('done'));
    expect(workflow.setPromptWorkStatus).toHaveBeenCalledWith('p2', 'done');
    expect(sheet.props?.workStatus).toBe('done');
  });
});

describe('prompts waiting (plan full)', () => {
  // Saved past the plan's limit (PR 15): inactive, waiting since yesterday.
  const waiting: Prompt = {
    ...prompt,
    id: 'p2',
    text: 'Best cold brew concentrate?',
    isActive: false,
    waitingSince: '2026-11-10T09:00:00.000Z',
  };
  const older: Prompt = {
    ...waiting,
    id: 'p3',
    text: 'Cold brew ratio?',
    waitingSince: '2026-11-09T09:00:00.000Z',
  };
  const withWaiting = (...list: Prompt[]) =>
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, ...list] }],
      visibility: {},
      positions: {},
    });
  const banner = () => container.querySelector<HTMLElement>('[data-waiting-banner]');

  it('says how many wait in a yellow banner, and shows them with their own pill and filter', async () => {
    withWaiting(waiting, older);
    await render(false);
    expect(banner()?.textContent).toContain('2 prompts waiting · plan full');
    // Tracked opens without them.
    expect(container.textContent).not.toContain('Best cold brew concentrate?');
    await act(async () => button('Show them')!.click());
    expect(container.textContent).toContain('Prompts waiting · plan full (2)');
    expect(container.textContent).toContain('Best cold brew concentrate?');
    const pills = [...container.querySelectorAll('[title]')].filter(
      (el) => el.textContent === 'Waiting · plan full',
    );
    expect(pills).toHaveLength(2);
    expect(container.textContent).not.toContain('Best coffee subscription?');
  });

  it('opens the swap dialog for the prompt waiting longest from Make room', async () => {
    withWaiting(waiting, older);
    await render(false);
    await act(async () => button('Make room')!.click());
    expect(swap.getSwapOptions).toHaveBeenCalledWith('p3');
    expect(dialog()).not.toBeNull();
  });

  it('opens the swap dialog when tracking one from its row finds no room', async () => {
    withWaiting(waiting);
    actions.setPromptActive.mockResolvedValue({ error: 'Your plan…', code: 'plan_limit' });
    await render(false);
    await act(async () => button('Show them')!.click());
    const trigger = container.querySelector<HTMLElement>(
      `[aria-label="Actions for ${waiting.text}"]`,
    )!;
    await act(async () => trigger.click());
    const track = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === 'Track it',
    )!;
    await act(async () => track.click());
    expect(actions.setPromptActive).toHaveBeenCalledWith('p2', true);
    expect(swap.getSwapOptions).toHaveBeenCalledWith('p2');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("opens on the waiting prompts and the dialog from Today's link", async () => {
    withWaiting(waiting, older);
    query.search = 'status=waiting&swap=1';
    await render(false);
    expect(container.textContent).toContain('Prompts waiting · plan full (2)');
    expect(swap.getSwapOptions).toHaveBeenCalledWith('p3');
  });

  it('shows a member the banner and the pill, with no action, and nothing once the plan ended', async () => {
    withWaiting(waiting);
    role.canManage = false;
    query.search = 'status=waiting&swap=1';
    await render(false);
    expect(banner()?.textContent).toContain('1 prompt waiting · plan full');
    expect(button('Show them')).toBeDefined();
    expect(button('Make room')).toBeUndefined();
    expect(container.textContent).toContain('Waiting · plan full');
    expect(swap.getSwapOptions).not.toHaveBeenCalled();

    role.canManage = true;
    await render(true);
    expect(banner()).not.toBeNull();
    expect(button('Make room')).toBeUndefined();
  });
});

describe('the Location filter', () => {
  const locationFilter = () => document.querySelector<HTMLElement>('[aria-label="Location"]');

  it('shows on Tracked Prompts for a brand tracked in more than one location', async () => {
    filterOptions.regions = ['US', 'GB'];
    await render(false);
    expect(locationFilter()).not.toBeNull();
  });

  it('is left off for a brand tracked in one location', async () => {
    filterOptions.regions = ['US'];
    await render(false);
    expect(locationFilter()).toBeNull();
  });

  it("is left off Query Fan-out, which doesn't use it", async () => {
    filterOptions.regions = ['US', 'GB'];
    nav.pathname = '/dashboard/prompts/fan-outs';
    await render(false);
    expect(container.querySelector('[data-testid="fanout-tab"]')).not.toBeNull();
    expect(locationFilter()).toBeNull();
  });
});

describe('the Frequency filter', () => {
  const openMore = async () => {
    const more = container.querySelector<HTMLButtonElement>('[data-more-filters]')!;
    await act(async () => more.click());
    return document.querySelector<HTMLButtonElement>('[data-filter-key-more="frequency"] button');
  };
  const show = async (prompts: Prompt[]) => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts }],
      visibility: {},
      positions: {},
    });
    await render(false);
  };

  it('sits in More where a prompt is tracked weekly, and keeps those picked', async () => {
    await show([
      { ...prompt, id: 'p1', text: 'Asked every day' },
      { ...prompt, id: 'p2', text: 'Asked once a week', trackingFrequency: 'weekly', weeklyDay: 1 },
    ]);
    const trigger = await openMore();
    expect(trigger?.getAttribute('aria-label')).toBe('Frequency');
    await act(async () => trigger!.click());
    const weekly = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'Weekly',
    )!;
    // Base UI picks the highlighted option: the pointer moves onto it first.
    await act(async () => {
      weekly.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => weekly.click());
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
    expect(rows.some((r) => r.includes('Asked once a week'))).toBe(true);
    expect(rows.some((r) => r.includes('Asked every day'))).toBe(false);
  });

  it('is left out where every prompt is daily and the plan has no other choice', async () => {
    await show([{ ...prompt, id: 'p1' }]);
    expect(await openMore()).toBeNull();
  });
});

describe('the Tags filter (#2378)', () => {
  const tagged = (id: string, text: string, tags: string[]): Prompt => ({
    ...prompt,
    id,
    text,
    tags,
  });
  const both = tagged('p1', 'Best coffee subscription?', ['coffee', 'priority']);
  const coffeeOnly = tagged('p2', 'Top espresso machines?', ['coffee']);
  const neither = tagged('p3', 'Decaf options?', ['decaf']);

  const renderTagged = async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [both, coffeeOnly, neither] }],
      visibility: {},
      positions: {},
    });
    await render(false);
  };
  /** Tags sits in More, which stays open once opened. */
  const tagTrigger = async () => {
    const find = () =>
      document.querySelector<HTMLButtonElement>('[data-filter-key-more="tags"] button');
    if (!find()) {
      const more = container.querySelector<HTMLButtonElement>('[data-more-filters]')!;
      await act(async () => more.click());
    }
    return find()!;
  };
  const openTagFilter = async () => {
    const trigger = await tagTrigger();
    await act(async () => trigger.click());
  };
  const toggleTag = async (tag: string) => {
    const box = [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')].find(
      (el) => el.getAttribute('aria-label') === tag,
    )!;
    await act(async () => box.click());
  };
  const matchSelect = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === 'Match',
    );
  const typeSearch = async (text: string) => {
    const input = openSearch(container);
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      setter.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('exports only prompts matching the current search to Sheets', async () => {
    vi.mocked(readSheetStatus).mockResolvedValueOnce({
      ok: true,
      value: { configured: true, accountId: 'account-A' },
    });
    vi.mocked(writeGoogleSheet).mockResolvedValueOnce({
      ok: true,
      value: 'https://docs.google.com/spreadsheets/d/fixture/edit',
    });
    await renderTagged();
    await typeSearch('espresso');
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(`button[aria-label="${messages.sheets.export}"]`)!
        .click(),
    );
    const send = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === messages.sheets.send,
    );
    await act(async () => send!.click());
    expect(writeGoogleSheet).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        values: [
          expect.arrayContaining(['Prompt', 'Platforms']),
          expect.arrayContaining([coffeeOnly.text]),
        ],
      }),
    );
  });

  it('shows every prompt while no tag is picked', async () => {
    await renderTagged();
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).toContain(neither.text);
    expect((await tagTrigger()).textContent).toBe('Tags');
  });

  it('keeps the prompts carrying one picked tag, and offers no match mode yet', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).not.toContain(neither.text);
    expect((await tagTrigger()).textContent).toBe('Tags: coffee');
    expect(matchSelect()).toBeUndefined();
  });

  it('matches every picked tag by default', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    await toggleTag('priority');
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).not.toContain(coffeeOnly.text);
    expect(container.textContent).not.toContain(neither.text);
    expect(matchSelect()?.textContent).toContain('Match all');
  });

  it('matches any picked tag when asked', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    await toggleTag('priority');
    await act(async () => matchSelect()!.click());
    const any = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent === 'Match any',
    )!;
    await act(async () => {
      any.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => any.click());
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).not.toContain(neither.text);
  });

  it('combines with the search box', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    await typeSearch('espresso');
    expect(container.textContent).not.toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).not.toContain(neither.text);
  });

  const selectRow = async (text: string) => {
    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${text}"]`)!;
    await act(async () => box.click());
  };
  const openBulkTags = async (item: 'Add tags' | 'Remove tags') => {
    await act(async () => button('Tags')!.click());
    const menuItem = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === item,
    )!;
    await act(async () => menuItem.click());
  };
  const saveDialog = async (label: string) => {
    const save = [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
    await act(async () => save.click());
    await act(async () => {});
  };

  it('lets go of a filtered tag a bulk removal takes off its last prompt', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('priority');
    // Only p1 carries priority: the table shows just it.
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).not.toContain(coffeeOnly.text);

    // The maintainer's scenario: filter by a tag, then bulk-remove it.
    await selectRow(both.text);
    await openBulkTags('Remove tags');
    // The reload the save triggers brings the roster back without the tag.
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [{ ...both, tags: ['coffee'] }, coffeeOnly, neither] }],
      visibility: {},
      positions: {},
    });
    const badge = [...dialog()!.querySelectorAll<HTMLElement>('button')].find((b) =>
      b.textContent?.includes('priority'),
    )!;
    await act(async () => badge.click());
    await saveDialog('Remove from 1 prompt');

    // The filter lets the removed tag go: every prompt is back, not a table
    // stuck empty on a tag the popover no longer lists.
    expect(actions.bulkUpdatePromptTags).toHaveBeenCalledWith(['p1'], 'remove', ['priority']);
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).toContain(neither.text);
    expect((await tagTrigger()).textContent).toBe('Tags');
  });

  it('keeps the picked tags that still exist when only one is removed', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    await toggleTag('priority');
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).not.toContain(coffeeOnly.text);

    await selectRow(both.text);
    await openBulkTags('Remove tags');
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [{ ...both, tags: ['coffee'] }, coffeeOnly, neither] }],
      visibility: {},
      positions: {},
    });
    const badge = [...dialog()!.querySelectorAll<HTMLElement>('button')].find((b) =>
      b.textContent?.includes('priority'),
    )!;
    await act(async () => badge.click());
    await saveDialog('Remove from 1 prompt');

    // coffee still filters; only the gone tag left the filter.
    expect((await tagTrigger()).textContent).toBe('Tags: coffee');
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).not.toContain(neither.text);
  });

  it('hides the filter once no tags remain, with the table back in full', async () => {
    const only = tagged('p1', 'Best coffee subscription?', ['coffee']);
    const plain = tagged('p2', 'Decaf options?', []);
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [only, plain] }],
      visibility: {},
      positions: {},
    });
    await render(false);
    await openTagFilter();
    await toggleTag('coffee');
    expect(container.textContent).toContain(only.text);
    expect(container.textContent).not.toContain(plain.text);

    await selectRow(only.text);
    await openBulkTags('Remove tags');
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [{ ...only, tags: [] }, plain] }],
      visibility: {},
      positions: {},
    });
    const badge = [...dialog()!.querySelectorAll<HTMLElement>('button')].find((b) =>
      b.textContent?.includes('coffee'),
    )!;
    await act(async () => badge.click());
    await saveDialog('Remove from 1 prompt');

    // No tags left anywhere: the filter control goes, and the table is not
    // stuck empty behind an invisible filter.
    expect(document.querySelector('[data-filter-key-more="tags"], [data-more-active]')).toBeNull();
    expect(container.textContent).toContain(only.text);
    expect(container.textContent).toContain(plain.text);
  });

  it('resets the picked tags on a brand switch', async () => {
    await renderTagged();
    await openTagFilter();
    await toggleTag('coffee');
    expect(container.textContent).not.toContain(neither.text);

    await act(async () => {
      brandState.current = {
        activeBrandId: 'b2',
        brands: [{ id: 'b2', slug: 'beta', name: 'Beta' }],
      };
    });
    await render(false);

    // The old brand's tags don't filter the new brand's roster.
    expect((await tagTrigger()).textContent).toBe('Tags');
    expect(container.textContent).toContain(both.text);
    expect(container.textContent).toContain(coffeeOnly.text);
    expect(container.textContent).toContain(neither.text);
  });

  it('says so in the dialog when saving the tags throws', async () => {
    await renderTagged();
    await selectRow(both.text);
    await openBulkTags('Add tags');
    const input = dialog()!.querySelector<HTMLInputElement>('#bulk-prompt-tags')!;
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      setter.call(input, 'q4-push');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    actions.bulkUpdatePromptTags.mockRejectedValue(new Error('fetch failed'));
    await saveDialog('Add to 1 prompt');

    // The rejection surfaces in the dialog, which stays open and usable.
    expect(dialog()).not.toBeNull();
    expect(dialog()!.textContent).toContain("Couldn't save the tags. Try again.");
    expect(toast.success).not.toHaveBeenCalled();
    const save = [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Add to 1 prompt',
    )!;
    expect(save.disabled).toBe(false);
  });

  it('moves the selected prompts to a new topic', async () => {
    promptTopic.movePromptsToTopic.mockResolvedValue({
      updated: 1,
      unchanged: 0,
      topic: { id: 't9', name: 'Tea' },
    });
    await renderTagged();
    await selectRow(both.text);
    const topicButton = [...container.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.textContent?.trim() === 'Topic' && b.className.includes('h-7 gap-1.5'),
    );
    expect(topicButton).toHaveLength(1);
    await act(async () => topicButton[0].click());
    await act(async () => {});
    expect(dialog()!.textContent).toContain('Change topic');

    await act(async () => dialog()!.querySelector<HTMLElement>('[role="combobox"]')!.click());
    const choice = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('New topic…'),
    )!;
    // Base UI picks the highlighted option: the pointer moves onto it first.
    await act(async () => {
      choice.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => choice.click());
    const input = dialog()!.querySelector<HTMLInputElement>('#change-topic-name')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Tea',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await saveDialog('Move 1 prompt');

    expect(promptTopic.movePromptsToTopic).toHaveBeenCalledWith(expect.any(String), [both.id], {
      name: 'Tea',
    });
    expect(toast.success).toHaveBeenCalledWith('1 prompt moved to Tea');
  });
});

describe("what Chat's side panel sees", () => {
  // A link that carries a location from Tracked Prompts to every tab.
  const filtersOn = async (pathname: string) => {
    filterOptions.regions = ['US', 'GB'];
    query.search = 'region=GB';
    nav.pathname = pathname;
    const setChatPage = vi.fn();
    await render(false, setChatPage);
    return setChatPage.mock.lastCall![0].filters;
  };

  it('names the location on Tracked Prompts, whose table it filters', async () => {
    expect(await filtersOn('/dashboard/prompts/tracked')).toEqual([
      { key: 'region', label: expect.stringContaining('United Kingdom'), value: 'GB' },
    ]);
  });

  it.each([
    ['Fan-outs', '/dashboard/prompts/fan-outs'],
    ['Topics', '/dashboard/prompts/topics'],
  ])("leaves the location out on %s, which doesn't read it", async (_tab, pathname) => {
    expect(await filtersOn(pathname)).toEqual([]);
  });

  // The owner's plan (2026-11-16, item 8): the open tab, the table's sort and search, its rows.
  it("tells the open tab, and on Tracked the table's sort, search and the prompts on screen", async () => {
    const decaf: Prompt = { ...prompt, id: 'p2', text: 'Best decaf coffee?' };
    const tea: Prompt = { ...prompt, id: 'p3', text: 'Green tea brands?' };
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, decaf, tea] }],
      visibility: {},
      positions: {},
    });
    query.search = 'sort=added&dir=asc';
    const setChatPage = vi.fn();
    await render(false, setChatPage);
    const input = openSearch(container);
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      setter.call(input, ' coffee ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(setChatPage.mock.lastCall![0].view).toEqual({
      tab: 'tracked',
      sort: { key: 'added', dir: 'asc' },
      search: 'coffee',
      rows: [
        { ref: 'p1', label: prompt.text },
        { ref: 'p2', label: decaf.text },
      ],
      total: 2,
    });
    // Another tab: its name only.
    nav.pathname = '/dashboard/prompts/topics';
    query.search = '';
    act(() => root.unmount());
    root = createRoot(container);
    await render(false, setChatPage);
    expect(setChatPage.mock.lastCall![0].view).toEqual({ tab: 'topics' });
  });

  it('sends no sort until a header is picked: the default is the order line’s', async () => {
    const setChatPage = vi.fn();
    await render(false, setChatPage);
    expect(setChatPage.mock.lastCall![0].view).toEqual({
      tab: 'tracked',
      rows: [{ ref: 'p1', label: prompt.text }],
      total: 1,
    });
  });
});

describe('Add Prompt on a brand without topics', () => {
  // A button, not a link: the page reads its tab from the route only when it opens.
  const addTopic = () =>
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Add a topic');
  const typePrompt = async (text: string) => {
    const input = dialog()!.querySelector<HTMLInputElement>('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('asks for a topic first instead of the form, with a way to the Topics tab', async () => {
    topicActions.getTopics.mockResolvedValue([]);
    await render(false);
    await act(async () => button('Add prompt')!.click());
    expect(dialog()?.textContent).toContain('Add a topic first');
    expect(addTopic()).toBeDefined();
    expect(button('Track now')).toBeUndefined();
    expect(actions.importPrompts).not.toHaveBeenCalled();
  });

  it('switches to the Topics tab in place with Add Topic asked for, closing the dialog', async () => {
    topicActions.getTopics.mockResolvedValue([]);
    topicsTab.props = [];
    await render(false);
    await act(async () => button('Add prompt')!.click());
    await act(async () => addTopic()!.click());
    await act(async () => {});
    expect(dialog()).toBeNull();
    expect(window.location.pathname).toBe('/dashboard/prompts/topics');
    expect(document.querySelector('[data-testid="topics-tab"]')).not.toBeNull();
    expect(topicsTab.props.at(-1)).toMatchObject({ openAddTopic: true });

    // Once the tab has opened it, the request is handed back.
    await act(async () => (topicsTab.props.at(-1)!.onAddTopicOpened as () => void)());
    expect(topicsTab.props.at(-1)).toMatchObject({ openAddTopic: false });
  });

  it('shows the form as before when the brand has a topic', async () => {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    expect(dialog()?.textContent).not.toContain('Add a topic first');
    expect(button('Track now')).toBeDefined();
  });

  it('reads the topics again on every open, so one added since counts', async () => {
    topicActions.getTopics.mockResolvedValueOnce([]);
    await render(false);
    await act(async () => button('Add prompt')!.click());
    expect(dialog()?.textContent).toContain('Add a topic first');
    await act(async () => button('Cancel')!.click());
    await act(async () => button('Add prompt')!.click());
    expect(dialog()?.textContent).not.toContain('Add a topic first');
    expect(topicActions.getTopics).toHaveBeenCalledTimes(2);
  });

  it('asks for a topic first when saving finds the brand has none left', async () => {
    actions.importPrompts.mockResolvedValue({
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    await render(false);
    await act(async () => button('Add prompt')!.click());
    await typePrompt('Best espresso beans?');
    await act(async () => button('Track now')!.click());
    expect(actions.importPrompts).toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('Add a topic first');
    expect(addTopic()).toBeDefined();
  });
});

describe("Add Prompt's prompt_add flow", () => {
  const flows = () =>
    analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
  const typePrompt = async (text: string) => {
    const input = dialog()!.querySelector<HTMLInputElement>('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  async function save(text = 'Best espresso beans?') {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    await typePrompt(text);
    await act(async () => button('Track now')!.click());
  }

  it('starts as the dialog opens and completes once prompts are added, never sending them', async () => {
    actions.importPrompts.mockResolvedValue({
      importedIdx: [0],
      promptIds: ['p2'],
      analysisStarted: true,
    });
    await save();
    expect(flows()).toEqual([
      ['flow_started', { flow: 'prompt_add' }],
      ['flow_completed', { flow: 'prompt_add' }],
    ]);
    expect(JSON.stringify(analytics.track.mock.calls)).not.toContain('espresso');
  });

  it('fails with the server’s code, and with none when the save broke', async () => {
    actions.importPrompts.mockResolvedValueOnce({ error: 'Add a topic first.', code: 'no_topics' });
    await save();
    act(() => root.unmount());
    root = createRoot(container);
    actions.importPrompts.mockRejectedValueOnce(new Error('Failed to fetch'));
    await save();
    expect(flows()).toEqual([
      ['flow_started', { flow: 'prompt_add' }],
      ['flow_failed', { flow: 'prompt_add', error_code: 'no_topics' }],
      ['flow_started', { flow: 'prompt_add' }],
      ['flow_failed', { flow: 'prompt_add', error_code: null }],
    ]);
  });

  it('fails as nothing added when the limit or duplicates take every prompt', async () => {
    actions.importPrompts.mockResolvedValue({
      importedIdx: [],
      promptIds: [],
      analysisStarted: false,
    });
    await save();
    expect(flows()).toEqual([
      ['flow_started', { flow: 'prompt_add' }],
      ['flow_failed', { flow: 'prompt_add', error_code: 'none_added' }],
    ]);
  });
});

describe('Add Prompt: Track now or Just add', () => {
  const TEA_TOPIC = { ...COFFEE_TOPIC, id: 't2', name: 'Tea' };
  const promptField = () => dialog()!.querySelector<HTMLInputElement>('input')!;
  const topicSelect = () => dialog()!.querySelector<HTMLElement>('[role="combobox"]')!;
  const typePrompt = async (text: string) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(promptField(), text);
      promptField().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  // A real click leaves the button focused; it is disabled once nothing is left to add.
  const press = async (name: string) => {
    const b = button(name)!;
    b.focus();
    await act(async () => b.click());
  };

  beforeEach(() => {
    topicActions.getTopics.mockResolvedValue([COFFEE_TOPIC, TEA_TOPIC]);
    actions.importPrompts.mockResolvedValue({
      importedIdx: [0],
      promptIds: ['p2'],
      analysisStarted: false,
    });
  });

  it('adds without a run on Just add, and asks right away on Track now, then closes', async () => {
    await render(false);
    for (const [name, start] of [
      ['Just add', false],
      ['Track now', true],
    ] as const) {
      await act(async () => button('Add prompt')!.click());
      await typePrompt(`Best green tea, ${name}?`);
      await act(async () =>
        [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
      );
      expect(actions.importPrompts).toHaveBeenLastCalledWith(
        'b1',
        [expect.objectContaining({ text: `Best green tea, ${name}?`, topic: 'Coffee' })],
        'manual',
        { start },
      );
      expect(dialog()).toBeNull();
    }
  });

  it('keeps the picked topic for the next prompt after Add to list', async () => {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    await act(async () => topicSelect().click());
    const tea = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent === 'Tea',
    )!;
    await act(async () => {
      tea.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => tea.click());
    await typePrompt('Best green tea?');
    await press('Add to list');
    expect(topicSelect().textContent).toContain('Tea');
    expect(document.activeElement).toBe(promptField());
  });

  it('puts the cursor back in the prompt field after Add to list', async () => {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    await typePrompt('Best espresso beans?');
    await press('Add to list');
    expect(dialog()?.textContent).toContain('Ready to save (1)');
    expect(document.activeElement).toBe(promptField());
  });
});

describe('locations on a read-only workspace (PROMPT-015)', () => {
  // Tracked in the US and Germany; the second prompt only in the US, so its
  // Germany cell offers + Track.
  const twoPlaces: Prompt = { ...prompt, regions: ['US', 'DE'] };
  const usOnly: Prompt = { ...prompt, id: 'p2', text: 'Coffee beans every week?', regions: ['US'] };

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [twoPlaces, usOnly] }],
      visibility: {},
      positions: {},
    });
    actions.getLocationQuota.mockResolvedValue({
      maxPrompts: 200,
      used: 3,
      planId: 'growth',
      planName: 'Growth',
    });
    actions.getPromptLocationMatrix.mockResolvedValue({});
  });
  // The view is kept in the URL (?layout=locations): the next tests start on the table.
  afterEach(() => window.history.replaceState(null, '', window.location.pathname));

  const openMenu = async (trigger: HTMLElement) => {
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const showLocations = async () => {
    await act(async () => button('Locations')!.click());
    await act(async () => {});
  };

  it('opens the upgrade dialog, not the locations one, from every way in', async () => {
    await render(true);

    // The bulk bar's Locations menu, on the selection.
    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${prompt.text}"]`)!;
    await act(async () => box.click());
    const bulk = [...container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
      (b) => b.textContent === 'Locations',
    )!;
    let items = await openMenu(bulk);
    await act(async () => items.find((i) => i.textContent === 'Remove locations')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Removing locations needs a plan');
    items = await openMenu(bulk);
    await act(async () => items.find((i) => i.textContent === 'Add locations')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Changing locations needs a plan');
    await act(async () => box.click());

    await showLocations();
    // A column's menu.
    items = await openMenu(
      container.querySelector<HTMLElement>('[aria-label="Actions for Germany"]')!,
    );
    await act(async () => items.find((i) => i.textContent === 'Stop tracking in Germany')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Removing locations needs a plan');
    // A cell's ×.
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          `[aria-label="Stop tracking “${prompt.text}” in Germany"]`,
        )!
        .click(),
    );
    expect(openUpgrade).toHaveBeenLastCalledWith('Removing locations needs a plan');
    // A cell's + Track, and + Add location.
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(`[aria-label="Track “${usOnly.text}” in Germany"]`)!
        .click(),
    );
    expect(openUpgrade).toHaveBeenLastCalledWith('Changing locations needs a plan');
    await act(async () => button('+ Add location')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Changing locations needs a plan');

    expect(openUpgrade).toHaveBeenCalledTimes(6);
    expect(dialog()).toBeNull();
    expect(actions.bulkUpdatePromptLocations).not.toHaveBeenCalled();
  });

  it("opens stop tracking on a column's prompts on an active plan", async () => {
    await render(false);
    await showLocations();
    const items = await openMenu(
      container.querySelector<HTMLElement>('[aria-label="Actions for Germany"]')!,
    );
    await act(async () => items.find((i) => i.textContent === 'Stop tracking in Germany')!.click());
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('Stop tracking in locations');
  });
});

describe('volumes on a read-only workspace', () => {
  // The prompt has no volume yet.
  const pageData = (volumesDegraded: boolean) => ({
    volumes: [],
    quota: null,
    promptSets: [{ prompts: [prompt] }],
    visibility: {},
    positions: {},
    volumesDegraded,
    visibilityDegraded: false,
  });

  it('says nothing broke when the refused volumes leave their columns empty', async () => {
    actions.getPromptsPageData.mockResolvedValue(pageData(true));
    await render(true);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('still warns of a volumes outage on an active plan', async () => {
    actions.getPromptsPageData.mockResolvedValue(pageData(true));
    await render(false);
    expect(toast.warning).toHaveBeenCalledWith(
      'Demand levels are temporarily unavailable — showing prompts without them.',
    );
  });
});

describe('the row menu without an active plan', () => {
  it("keeps the row menu's Suggest content clickable at a content quota of 0 of 0: it opens the upgrade dialog", async () => {
    contentUsage.value = {
      plan: 'growth',
      planName: 'Growth',
      periodStart: '2026-10-01T00:00:00.000Z',
      periodEnd: '2026-11-01T00:00:00.000Z',
      opportunities: { used: 2, limit: 0, remaining: 0, perRequest: 0, noPlan: true },
      briefs: { used: 0, limit: 0, remaining: 0, noPlan: true },
      noPlan: true,
    };
    await render(true);
    const trigger = container.querySelector<HTMLElement>(
      `[aria-label="Actions for ${prompt.text}"]`,
    )!;
    await act(async () => trigger.click());
    const suggest = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
      el.textContent?.startsWith('Suggest content'),
    )!;
    expect(suggest.textContent).toBe('Suggest content');
    expect(suggest.hasAttribute('data-disabled')).toBe(false);
    await act(async () => suggest.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Suggesting content needs a plan');
  });

  it("opens the prompt's content suggestion from the row menu, which costs nothing", async () => {
    contentUsage.value = {
      plan: 'growth',
      planName: 'Growth',
      periodStart: '2026-10-01T00:00:00.000Z',
      periodEnd: '2026-11-01T00:00:00.000Z',
      opportunities: { used: 2, limit: 0, remaining: 0, perRequest: 0, noPlan: true },
      briefs: { used: 0, limit: 0, remaining: 0, noPlan: true },
      noPlan: true,
    };
    getOpenSuggestionForPrompt.mockResolvedValue('opp-1');
    await render(true);
    const trigger = container.querySelector<HTMLElement>(
      `[aria-label="Actions for ${prompt.text}"]`,
    )!;
    await act(async () => trigger.click());
    expect(getOpenSuggestionForPrompt).toHaveBeenCalledWith('p1');
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const open = items.find((el) => el.textContent === 'Open content suggestion')!;
    expect(open).toBeDefined();
    expect(items.some((el) => el.textContent?.startsWith('Suggest content'))).toBe(false);
    await act(async () => open.click());
    expect(nav.push).toHaveBeenCalledWith('/dashboard/content?opportunity=opp-1');
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

describe('the header', () => {
  const usageSummary = (locationsUsed: number) => ({
    plan: { key: 'starter', name: 'Starter plan', locationLimit: 50, cta: 'upgrade_growth' },
    brand: { active: 1, paused: 0, total: 1 },
    account: { activePrompts: 1, brands: 1, locationsUsed },
    updatedAt: '2026-11-17T09:00:00.000Z',
  });
  // The usage cards' read (GET /api/prompts/usage) answers with these counts.
  const usageReads = (locationsUsed = 10) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => usageSummary(locationsUsed) })),
    );
  const more = () => container.querySelector<HTMLElement>('[aria-label="More actions"]');
  const openMore = async () => {
    const trigger = more()!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  const item = (items: HTMLElement[], text: string) =>
    items.find((el) => el.textContent?.startsWith(text))!;
  const usagePanel = () => container.querySelector('section[aria-label="Prompt usage"]');
  const exportButton = () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Export CSV"]');

  it('keeps Export CSV, "…" and Add prompt at the right of the tabs, in that order', async () => {
    await render(false);
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');
    expect(container.textContent).not.toContain('Manage every tracked prompt');
    expect(exportButton()?.tagName).toBe('BUTTON');
    expect(more()?.tagName).toBe('BUTTON');
    const add = button('Add prompt')!;
    // One row: the tabs, then Export CSV, "…" and Add prompt; the date range
    // is in the table's card (owner, 24 Dec 2026).
    const row = container.querySelector('nav[aria-label="Prompts pages"]')!.parentElement!
      .parentElement!;
    expect(row.querySelector('[role="group"][aria-label="Date Range"]')).toBeNull();
    const order = [exportButton()!, more()!, add];
    for (const el of order) expect(row.contains(el)).toBe(true);
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(container.querySelector('a[href="/dashboard/brands/b1/prompts"]')).toBeNull();
    expect(container.textContent).not.toContain('Every tracked prompt for this brand');
    expect(usagePanel()).toBeNull();
  });

  it('has no line under the title: the Tracked tab counts the prompts (owner, 23 Dec 2026)', async () => {
    usageReads();
    await render(false);
    expect(container.querySelector('[data-prompts-summary]')).toBeNull();
    expect(container.textContent).not.toContain('left on your plan');
    expect(container.textContent).not.toContain('1 tracked');
  });

  it('holds Plan & usage and Show usage in "…", and no Manage prompts', async () => {
    usageReads();
    await render(false);
    const items = await openMore();
    expect(items.map((el) => el.textContent)).toEqual(['Plan & usage', 'Show usage']);
    expect(document.querySelector('[data-action="manage-prompts"]')).toBeNull();
    expect(document.querySelector('a[href="/dashboard/brands/b1/prompts"]')).toBeNull();
    expect(item(items, 'Plan & usage').getAttribute('href')).toBe(
      '/dashboard/settings?tab=billing',
    );
  });

  it('downloads the prompts as a CSV from Export CSV', async () => {
    const urls = { create: vi.fn((blob: Blob) => (blob.type ? 'blob:prompts' : '')) };
    URL.createObjectURL = urls.create;
    URL.revokeObjectURL = vi.fn();
    const downloads: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    await render(false);
    await act(async () => exportButton()!.click());
    expect(urls.create).toHaveBeenCalledOnce();
    expect(urls.create.mock.calls[0][0].type).toBe('text/csv;charset=utf-8;');
    expect(downloads).toEqual([
      expect.stringMatching(/^Ansvisor_acme_prompts_\d{4}-\d{2}-\d{2}\.csv$/),
    ]);
    click.mockRestore();
  });

  it('says Export CSV has nothing to export while the brand has no prompts', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [] }],
      visibility: {},
      positions: {},
    });
    await render(false);
    expect(exportButton()!.disabled).toBe(true);
    const reason = document.getElementById(exportButton()!.getAttribute('aria-describedby')!);
    expect(reason?.textContent).toBe('No prompts yet: add prompts first.');
  });

  it('opens the usage cards from Show usage, and folds them from Hide usage or their Hide', async () => {
    usageReads();
    await render(false);
    await act(async () => item(await openMore(), 'Show usage').click());
    expect(usagePanel()?.textContent).toContain('This brand');
    // The cards still filter the table.
    await act(async () => button('Total prompts')!.click());
    expect(container.textContent).toContain('All prompts (1)');

    await act(async () => item(await openMore(), 'Hide usage').click());
    expect(usagePanel()).toBeNull();

    await act(async () => item(await openMore(), 'Show usage').click());
    await act(async () => button('Hide')!.click());
    expect(usagePanel()).toBeNull();
  });

  it('says beside Show usage when the prompt locations are nearly used', async () => {
    usageReads(46);
    await render(false);
    expect(item(await openMore(), 'Show usage').textContent).toBe(
      'Show usage46 / 50 prompt locations',
    );
  });

  it('gives a member Export CSV and "…" too, without Add prompt', async () => {
    role.canManage = false;
    await render(false);
    expect(button('Add prompt')).toBeUndefined();
    expect(exportButton()).not.toBeNull();
    // Plan & usage waits for the counts, which this test's read refuses.
    expect((await openMore()).map((el) => el.textContent)).toEqual(['Show usage']);
  });

  it('has no "…" or Export CSV on Query Fan-out, and Topics its own buttons', async () => {
    nav.pathname = '/dashboard/prompts/fan-outs';
    await render(false);
    expect(button('Add prompt')).toBeUndefined();
    expect(more()).toBeNull();
    expect(exportButton()).toBeNull();
    expect(document.querySelector('a[href="/dashboard/brands/b1/prompts"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    nav.pathname = '/dashboard/prompts/topics';
    await render(false);
    expect(more()).toBeNull();
  });
});

describe('the tabs, in one row', () => {
  const links = () => [
    ...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Prompts pages"] a'),
  ];
  const current = () => links().find((a) => a.getAttribute('aria-current') === 'page');
  const range = () => container.querySelector('[role="group"][aria-label="Date Range"]');
  afterEach(() => window.history.replaceState(null, '', '/dashboard/prompts/tracked'));

  it('links each tab to its route, Tracked with its count, the date range in the card by the views', async () => {
    await render(false);
    expect(links().map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Tracked1', '/dashboard/prompts/tracked'],
      ['Suggestions', '/dashboard/prompts/suggestions'],
      ['Topics', '/dashboard/prompts/topics'],
      ['Fan-outs', '/dashboard/prompts/fan-outs'],
    ]);
    expect(current()?.textContent).toBe('Tracked1');
    // The tour's mark, around the tabs.
    expect(links()[0].closest('[data-tour="prompts"]')).not.toBeNull();
    // The date range in the table's card, right after Table / Locations /
    // Board (owner, 24 Dec 2026), without its label.
    const row = links()[0].closest('[data-tour="prompts"]')!.parentElement!;
    expect(row.contains(range())).toBe(false);
    const views = container.querySelector('[data-toolbar-views]')!;
    expect(views.contains(range())).toBe(true);
    expect(views.querySelector('[role="group"][aria-label="View"]')!.nextElementSibling).toBe(
      range()!.closest('[data-date-range]')!.parentElement,
    );
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).not.toContain(
      'Date Range',
    );
  });

  it("counts Suggestions and Topics from the brand's counts", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/prompts/counts?brandId=b1')
          ? { ok: true, json: async () => ({ suggestions: 15, topics: 17 }) }
          : { ok: false, json: async () => ({}) },
      ),
    );
    await render(false);
    expect(links().map((a) => a.textContent)).toEqual([
      'Tracked1',
      'Suggestions15',
      'Topics17',
      'Fan-outs',
    ]);
  });

  it('offers Suggest prompts beside the filters with how many are ready, and it opens Suggestions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.startsWith('/api/prompts/counts?brandId=b1')
          ? { ok: true, json: async () => ({ suggestions: 99, topics: 2 }) }
          : { ok: false, json: async () => ({}) },
      ),
    );
    await render(false);
    const suggest = container.querySelector<HTMLButtonElement>(
      '[data-action="prompts.suggestPrompts"]',
    )!;
    expect(suggest.textContent).toBe('Suggest prompts99 ready');
    // On the filters' line, pinned at its right end.
    const line = suggest.closest('[data-toolbar-filters]')!;
    expect(line.textContent).not.toContain('Columns');
    expect(line.lastElementChild).toBe(suggest);
    await act(async () => suggest.click());
    expect(window.location.pathname).toBe('/dashboard/prompts/suggestions');
    expect(container.querySelector('[data-testid="suggestions-tab"]')).not.toBeNull();
  });

  it('says only Suggest prompts while none are ready', async () => {
    await render(false);
    expect(container.querySelector('[data-action="prompts.suggestPrompts"]')?.textContent).toBe(
      'Suggest prompts',
    );
    // What it opens shows in our own tooltip on focus or hover, not the browser's slow note.
    const suggest = container.querySelector<HTMLElement>('[data-action="prompts.suggestPrompts"]')!;
    expect(suggest.getAttribute('title')).toBeNull();
  });

  it('follows the Topics tab’s own count once it has read its topics', async () => {
    nav.pathname = '/dashboard/prompts/topics';
    await render(false);
    const { onCountChange } = topicsTab.props.at(-1) as { onCountChange: (n: number) => void };
    await act(async () => onCountChange(3));
    expect(current()?.textContent).toBe('Topics3');
  });

  it('moves between tabs in place, on their routes', async () => {
    await render(false);
    await act(async () => links()[1].click());
    expect(window.location.pathname).toBe('/dashboard/prompts/suggestions');
    expect(current()?.textContent).toBe('Suggestions');
    expect(container.querySelector('[data-testid="suggestions-tab"]')).not.toBeNull();
    expect(container.querySelector('[data-tour="positions"]')).toBeNull();

    await act(async () => links()[3].click());
    expect(window.location.pathname).toBe('/dashboard/prompts/fan-outs');
    expect(current()?.textContent).toBe('Fan-outs');
    expect(container.querySelector('[data-testid="fanout-tab"]')).not.toBeNull();

    await act(async () => links()[0].click());
    expect(window.location.pathname).toBe('/dashboard/prompts/tracked');
    expect(current()?.textContent).toBe('Tracked1');
    expect(container.querySelector('[data-tour="positions"]')).not.toBeNull();
  });

  it('opens on Suggestions from its route', async () => {
    nav.pathname = '/dashboard/prompts/suggestions';
    await render(false);
    expect(current()?.textContent).toBe('Suggestions');
    expect(container.querySelector('[data-testid="suggestions-tab"]')).not.toBeNull();
  });

  it('reads the table only once the suggestions are in, or when another tab opens', async () => {
    const reads = () => pageReads.readPromptsPageData.mock.calls.length;
    nav.pathname = '/dashboard/prompts/suggestions';
    let before = reads();
    await render(false);
    expect(reads()).toBe(before);
    const { onLoaded } = suggestionsTab.props.at(-1) as { onLoaded: () => void };
    await act(async () => onLoaded());
    expect(reads()).toBe(before + 1);

    act(() => root.unmount());
    root = createRoot(container);
    before = reads();
    await render(false);
    expect(reads()).toBe(before);
    await act(async () => links()[0].click());
    expect(reads()).toBe(before + 1);
  });

  it('keeps the date range on Topics and Fan-outs, and leaves it off Suggestions', async () => {
    for (const [pathname, shown] of [
      ['/dashboard/prompts/topics', true],
      ['/dashboard/prompts/fan-outs', true],
      ['/dashboard/prompts/suggestions', false],
    ] as const) {
      act(() => root.unmount());
      root = createRoot(container);
      nav.pathname = pathname;
      await render(false);
      expect(links(), pathname).toHaveLength(4);
      expect(range() !== null, pathname).toBe(shown);
      // In the tab's own card, never in the tabs' row.
      if (shown) {
        const tabRow = links()[0].closest('[data-tour="prompts"]')!.parentElement!;
        expect(tabRow.contains(range()), pathname).toBe(false);
      }
    }
  });
});

// The nightly analysis, or the one at the end of setup, may still be going
// when the page opens (PR: volumes analysed in the background, 2026-12-14).
describe('a volume analysis already running', () => {
  const second: Prompt = { ...prompt, id: 'p2', text: 'Best espresso beans?' };
  // Competition starts hidden: this view shows it, beside Stage.
  const withCompetition = {
    mine: { order: ['stage', 'volume', 'competition'], hidden: [] },
    brand: null,
  };

  it('shows the cells it is filling in as on their way, not a dash', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [volumeOf(prompt, 400)],
      quota: null,
      promptSets: [{ prompts: [prompt, second] }],
      visibility: {},
      positions: {},
      volumeStatus: { running: true, total: 2, analyzed: 1, done: 1 },
      tableViews: withCompetition,
    });
    await render(false);
    const volume = cellOf(second, 'Demand').querySelector('[data-volume-analyzing]');
    expect(volume?.textContent).toBe('Analyzing...');
    expect(volume?.getAttribute('title')).toBe(
      'Demand and competition fill in as the analysis reaches this prompt.',
    );
    expect(
      cellOf(second, 'Competition').querySelector(
        '[data-volume-analyzing][aria-label="Analyzing..."]',
      ),
    ).not.toBeNull();
    // Its funnel stage comes from the same analysis.
    expect(
      cellOf(second, 'Stage').querySelector('[data-stage-analyzing][aria-label="Analyzing..."]'),
    ).not.toBeNull();
    // A prompt with its volume keeps its bars.
    expect(cellOf(prompt, 'Demand').querySelector('[data-volume-analyzing]')).toBeNull();
    expect(cellOf(prompt, 'Stage').querySelector('[data-stage-analyzing]')).toBeNull();
    expect(demandIn(prompt)).toBe('5 bars');
    // Nothing to press: it runs on its own.
    expect(container.querySelector('[data-not-analyzed]')).toBeNull();
  });

  it('follows the analysis the API starts for prompts just added, without a reload', async () => {
    const page = {
      volumes: [volumeOf(prompt, 400)],
      quota: null,
      promptSets: [{ prompts: [prompt] }],
      visibility: {},
      positions: {},
      volumeStatus: null,
      tableViews: withCompetition,
    };
    actions.getPromptsPageData.mockResolvedValue(page);
    await render(false);
    expect(container.querySelector('[data-stage-analyzing]')).toBeNull();

    // Saved: the API holds the brand for the new prompt's keyword analysis
    // (lib/new-prompt-volumes.ts).
    actions.importPrompts.mockResolvedValue({
      importedIdx: [0],
      promptIds: [second.id],
      analysisStarted: false,
    });
    actions.getPromptsPageData.mockResolvedValue({
      ...page,
      promptSets: [{ prompts: [prompt, second] }],
      volumeStatus: { running: true, total: 2, analyzed: 1, done: 1 },
    });
    await act(async () => button('Add prompt')!.click());
    const input = dialog()!.querySelector<HTMLInputElement>('input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(input, second.text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Track now')!.click());
    await act(async () => {});

    expect(cellOf(second, 'Stage').querySelector('[data-stage-analyzing]')).not.toBeNull();
    expect(cellOf(second, 'Demand').querySelector('[data-volume-analyzing]')).not.toBeNull();
  });
});

describe('Location in the filter row', () => {
  afterEach(() => window.history.replaceState(null, '', '/dashboard/prompts/tracked'));

  it('sits beside the table filters, with no label, and reads the table for the picked one', async () => {
    filterOptions.regions = ['US', 'GB'];
    await render(false);
    const trigger = container.querySelector<HTMLElement>(
      '[data-filter-row] [aria-label="Location"]',
    )!;
    expect(trigger.textContent).toMatch(/^Location\W*$/);
    expect([...container.querySelectorAll('label')].map((l) => l.textContent)).not.toContain(
      'Location',
    );
    await act(async () => trigger.click());
    const gb = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.includes('United Kingdom'),
    )!;
    await act(async () => {
      gb.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => gb.click());
    await act(async () => {});
    expect(actions.getPromptsPageData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ region: 'GB' }),
    );
    expect(new URLSearchParams(window.location.search).get('region')).toBe('GB');
  });
});

describe('the prompt locations near the limit, in the status line', () => {
  // The usage cards' read (GET /api/prompts/usage): a Starter plan of 50 prompt locations.
  const usageReads = (locationsUsed: number, plan: object = {}) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          plan: {
            key: 'starter',
            name: 'Starter plan',
            locationLimit: 50,
            cta: 'upgrade_growth',
            ...plan,
          },
          brand: { active: 1, paused: 0, total: 1 },
          account: { activePrompts: 1, brands: 1, locationsUsed },
          updatedAt: '2026-11-17T09:00:00.000Z',
        }),
      })),
    );
  const line = () => container.querySelector<HTMLElement>('[data-locations-warning]');
  const notices = () => container.querySelector<HTMLElement>('[data-notices]');

  it('says nothing well under the limit, or with no limit', async () => {
    usageReads(10);
    await render(false);
    expect(line()).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    usageReads(400, {
      key: 'self_hosted',
      name: 'Self-Hosted plan',
      locationLimit: null,
      cta: null,
    });
    await render(false);
    expect(line()).toBeNull();
  });

  it('says it in amber from 90% of the limit, with Plan & usage, in the status line', async () => {
    usageReads(46);
    await render(false);
    expect(line()?.getAttribute('data-locations-warning')).toBe('warning');
    expect(line()?.className).toContain('text-amber-700');
    expect(line()?.textContent).toBe('46 / 50 prompt locations used·Plan & usage');
    const plan = line()!.querySelector('a')!;
    expect(plan.textContent).toBe('Plan & usage');
    expect(plan.getAttribute('href')).toBe('/dashboard/settings?tab=billing');
    // In the status line at the right of the count; the menu still says it.
    expect(notices()?.contains(line())).toBe(true);
    expect(line()!.closest('[data-tour="positions"]')).not.toBeNull();
  });

  it('says it in red at or past the limit, and keeps it with the cards open', async () => {
    usageReads(52);
    await render(false);
    expect(line()?.getAttribute('data-locations-warning')).toBe('full');
    expect(line()?.className).toContain('text-red-600');
    expect(line()?.textContent).toBe('52 / 50 prompt locations used·Plan & usage');

    const trigger = container.querySelector<HTMLElement>('[aria-label="More actions"]')!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger.click();
    });
    const show = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
      el.textContent?.startsWith('Show usage'),
    )!;
    expect(show.textContent).toBe('Show usage52 / 50 prompt locations');
    await act(async () => show.click());
    expect(container.querySelector('section[aria-label="Prompt usage"]')).not.toBeNull();
    expect(line()).not.toBeNull();
  });
});

/**
 * Track now (moved from the brand's Manage prompts page, where it was
 * Analyze Prompts): the active prompts with no answers yet, read as that page
 * read them, in the table's status line and the bulk bar, for admins and
 * managers; the same call starts tracking them, saved as the brand's
 * tracking job, without leaving the page.
 */
describe('Track now', () => {
  const answered: Prompt = { ...prompt, id: 'p2', text: 'Best espresso machine?' };
  const fresh: Prompt = { ...prompt, id: 'p3', text: 'Best decaf beans?' };
  const answers = {
    avgVisibility: 40,
    avgVisibilityVisible: 40,
    totalMentions: 2,
    totalCitations: 1,
    runs: 4,
    visibleRuns: 2,
    visibilityRate: 50,
    score: 40,
    mentionAnswers: 2,
    citationAnswers: 1,
    positionFactor: 0.5,
    lastRunAt: '2026-11-16T09:00:00.000Z',
  };
  // The table's read: p1 and p3 have no answers yet; p9 is no prompt on the page.
  const withPrompts = (
    visibility: Record<string, typeof answers> = { p2: answers },
    withoutAnswers: string[] | null = ['p1', 'p3', 'p9'],
  ) =>
    actions.getPromptsPageData.mockImplementation(
      async (_brandId: string, opts?: { withoutAnswers?: boolean }) => ({
        volumes: [],
        quota: null,
        promptSets: [{ prompts: [prompt, answered, fresh] }],
        visibility,
        positions: {},
        ...(opts?.withoutAnswers ? { withoutAnswers } : {}),
      }),
    );
  const line = (state: 'waiting' | 'started') =>
    container.querySelector<HTMLElement>(`[data-track-now="${state}"]`);
  const trackNowButton = () => line('waiting')?.querySelector('button') ?? null;
  const bulkButton = (text: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')].find(
      (b) => b.textContent === text,
    );
  const select = async (p: Prompt) => {
    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${p.text}"]`)!;
    await act(async () => box.click());
  };

  beforeEach(() => {
    withPrompts();
    trackNowApi.trackPromptsNow.mockResolvedValue({ ok: true, jobId: 'job-1', count: 2 });
  });

  it('says how many prompts have no answers yet, in the status line', async () => {
    await render(false);
    // Asked of the table's own read, not read on their own once the rows are in.
    expect(actions.getPromptsPageData).toHaveBeenCalledOnce();
    expect(actions.getPromptsPageData.mock.calls[0][1]).toMatchObject({ withoutAnswers: true });
    expect(line('waiting')?.textContent).toBe('1 of 3 prompts answered·Track now');
    expect(container.querySelector('[data-notices]')?.contains(line('waiting'))).toBe(true);
    expect(trackNowButton()?.getAttribute('aria-label')).toBe('Track 2 prompts now');
    // Not Analyze: that is the volume analysis.
    expect(line('waiting')?.textContent).not.toContain('Analyze');
  });

  describe("while the day's run goes on", () => {
    const going = (p1: string[]): RunProgress => ({
      platforms: [
        { id: 'chatgpt-web', label: 'ChatGPT', total: 1250, done: 982 },
        { id: 'gemini-web', label: 'Gemini', total: 1250, done: 970 },
      ],
      prompts: 1250,
      answered: 982,
      rows: {
        p1: { due: ['chatgpt-web', 'gemini-web'], in: p1 },
        p2: { due: ['chatgpt-web', 'gemini-web'], in: [] },
      },
    });
    const strip = () => container.querySelector('[data-slot="today-run"]');
    const cells = () =>
      [...container.querySelectorAll<HTMLElement>('[data-today]')].map((el) => el.textContent);

    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
    afterEach(() => {
      vi.useRealTimers();
      visibilityReads.getRunProgress.mockReset().mockResolvedValue(null);
    });
    const pass = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };

    it('counts its answers, says where each row is, and offers no Track now', async () => {
      visibilityReads.getRunProgress.mockResolvedValue(going(['chatgpt-web']));
      await render(false);
      await pass(100);
      expect(strip()?.textContent).toContain("Today's answers are arriving · 1,952 of 2,500.");
      expect(container.querySelector('[data-track-now="daily"]')?.textContent).toBe(
        'Daily tracking is running · 982 of 1,250 prompts answered',
      );
      expect(line('waiting')).toBeNull();
      expect(cells()).toEqual(expect.arrayContaining(['1 of 2 in', 'Next']));
      expect(visibilityReads.getRunProgress).toHaveBeenLastCalledWith(
        'b1',
        expect.arrayContaining(['p1', 'p2']),
      );
    });

    it('lights the row that got its last answer, and reads the table again at the end', async () => {
      visibilityReads.getRunProgress.mockResolvedValue(going(['chatgpt-web']));
      await render(false);
      await pass(100);
      expect(container.querySelector('[data-just-in]')).toBeNull();
      visibilityReads.getRunProgress.mockResolvedValue(going(['chatgpt-web', 'gemini-web']));
      await pass(20_000);
      expect(cells()).toContain('Updated');
      expect(container.querySelectorAll('[data-just-in]')).toHaveLength(1);

      const reads = actions.getPromptsPageData.mock.calls.length;
      visibilityReads.getRunProgress.mockResolvedValue(null);
      await pass(20_000);
      expect(actions.getPromptsPageData.mock.calls.length).toBe(reads + 1);
      expect(strip()).toBeNull();
      expect(cells()).toEqual([]);
      expect(line('waiting')).not.toBeNull();
    });
  });

  it('says nothing of it while the first run asks them', async () => {
    firstRun.run = { brandId: 'b1', queued: false, progress: null, left: null };
    await render(false);
    expect(line('waiting')).toBeNull();
  });

  it('tracks them now with the brand page’s call, saves the job, and says so in place', async () => {
    await render(false);
    await act(async () => trackNowButton()!.click());
    expect(trackNowApi.trackPromptsNow).toHaveBeenCalledExactlyOnceWith('b1', ['p1', 'p3']);
    expect(jobStore.saveTrackingJob).toHaveBeenCalledExactlyOnceWith({
      jobId: 'job-1',
      brandId: 'b1',
      startedAt: expect.any(Number),
      promptIds: ['p1', 'p3'],
    });
    expect(toast.success).toHaveBeenCalledWith('Tracking 2 prompts now', {
      description: 'Answers arrive over the next minutes. Visibility shows the run as it goes.',
    });
    // The page stays; the line says the run started, with the way to its answers.
    expect(nav.push).not.toHaveBeenCalled();
    expect(line('waiting')).toBeNull();
    expect(line('started')?.textContent).toBe('Tracking 2 prompts now·See answers');
    expect(line('started')?.querySelector('a')?.getAttribute('href')).toBe('/dashboard/insights');
  });

  it('says nothing when every active prompt has answers, or when they couldn’t be read', async () => {
    withPrompts({ p1: answers, p2: answers, p3: answers }, []);
    await render(false);
    expect(line('waiting')).toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    withPrompts({ p2: answers }, null);
    await render(false);
    expect(container.textContent).toContain(fresh.text);
    expect(line('waiting')).toBeNull();
  });

  it('leaves it out for members, who can’t track: not asked for, no line, no button', async () => {
    role.canManage = false;
    await render(false);
    expect(actions.getPromptsPageData.mock.calls[0][1]).toMatchObject({ withoutAnswers: false });
    expect(line('waiting')).toBeNull();
  });

  it('opens the upgrade dialog on a read-only workspace, starting nothing', async () => {
    await render(true);
    await act(async () => trackNowButton()!.click());
    expect(openUpgrade).toHaveBeenCalledWith('Tracking prompts needs a plan');
    expect(trackNowApi.trackPromptsNow).not.toHaveBeenCalled();
  });

  it('offers Track now in the bulk bar for the selected prompts with no answers only', async () => {
    await render(false);
    await select(answered);
    expect(bulkButton('Track now')).toBeUndefined();
    await select(fresh);
    expect(bulkButton('Track 1 now')).toBeDefined();
    await act(async () => bulkButton('Track 1 now')!.click());
    expect(trackNowApi.trackPromptsNow).toHaveBeenCalledExactlyOnceWith('b1', ['p3']);

    await act(async () => root.unmount());
    root = createRoot(container);
    trackNowApi.trackPromptsNow.mockClear();
    await render(true);
    await select(fresh);
    await act(async () => bulkButton('Track now')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Tracking prompts needs a plan');
    expect(trackNowApi.trackPromptsNow).not.toHaveBeenCalled();
  });

  it('says why a run was refused, and keeps the line', async () => {
    trackNowApi.trackPromptsNow.mockResolvedValue({
      ok: false,
      status: 429,
      message: 'Please wait 5 minutes before running another analysis.',
      code: null,
    });
    await render(false);
    await act(async () => trackNowButton()!.click());
    expect(toast.error).toHaveBeenCalledWith("Couldn't start tracking", {
      description: 'Please wait 5 minutes before running another analysis.',
    });
    expect(jobStore.saveTrackingJob).not.toHaveBeenCalled();
    expect(line('waiting')).not.toBeNull();
  });

  it('opens the upgrade dialog when the API says the plan isn’t active', async () => {
    trackNowApi.trackPromptsNow.mockResolvedValue({
      ok: false,
      status: 402,
      message: null,
      code: 'subscription_inactive',
    });
    await render(false);
    await act(async () => trackNowButton()!.click());
    expect(openUpgrade).toHaveBeenCalled();
    expect(jobStore.saveTrackingJob).not.toHaveBeenCalled();
  });

  describe('after a paused prompt is resumed', () => {
    // p2 was answered before it stopped; tracked again it is asked now, not
    // at night. Shown with the waiting ones (Show them), which resume the same way.
    const paused: Prompt = {
      ...answered,
      isActive: false,
      waitingSince: '2026-11-10T09:00:00.000Z',
    };
    const withPaused = () =>
      actions.getPromptsPageData.mockImplementation(
        async (_brandId: string, opts?: { withoutAnswers?: boolean }) => ({
          volumes: [],
          quota: null,
          promptSets: [{ prompts: [prompt, paused, fresh] }],
          visibility: { p2: answers },
          positions: {},
          ...(opts?.withoutAnswers ? { withoutAnswers: ['p1', 'p3'] } : {}),
        }),
      );
    const showPaused = async () => {
      await act(async () => button('Show them')!.click());
    };
    const resumeFromRow = async () => {
      await showPaused();
      const trigger = container.querySelector<HTMLElement>(
        `[aria-label="Actions for ${paused.text}"]`,
      )!;
      await act(async () => trigger.click());
      const resume = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.textContent === 'Track it',
      )!;
      await act(async () => resume.click());
    };

    beforeEach(() => {
      withPaused();
      actions.setPromptActive.mockResolvedValue({ success: true });
      trackNowApi.trackPromptsNow.mockResolvedValue({ ok: true, jobId: 'job-2', count: 1 });
    });

    it('tracks it at once from its row, answered before or not, and says both in one toast', async () => {
      await render(false);
      await resumeFromRow();
      expect(actions.setPromptActive).toHaveBeenCalledWith('p2', true);
      expect(trackNowApi.trackPromptsNow).toHaveBeenCalledExactlyOnceWith('b1', ['p2'], {
        resumed: true,
      });
      expect(jobStore.saveTrackingJob).toHaveBeenCalledWith(
        expect.objectContaining({ jobId: 'job-2', brandId: 'b1', promptIds: ['p2'] }),
      );
      expect(toast.success).toHaveBeenCalledExactlyOnceWith('Resumed: tracking 1 prompt now', {
        description: expect.any(String),
      });
      expect(line('started')?.textContent).toContain('Tracking 1 prompt now');
    });

    it('tracks the ones resumed from the bulk bar', async () => {
      await render(false);
      await showPaused();
      await select(paused);
      await act(async () => bulkButton('Resume')!.click());
      expect(actions.setPromptsActive).toHaveBeenCalledWith(['p2'], true);
      expect(trackNowApi.trackPromptsNow).toHaveBeenCalledExactlyOnceWith('b1', ['p2'], {
        resumed: true,
      });
    });

    it('says the daily run tracks it when today’s on-demand runs are used, not an error', async () => {
      trackNowApi.trackPromptsNow.mockResolvedValue({
        ok: false,
        status: 429,
        message: 'Daily on-demand analysis limit reached (10/day).',
        code: null,
      });
      await render(false);
      await resumeFromRow();
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Resumed. It's tracked in the next daily run.",
        { description: 'Daily on-demand analysis limit reached (10/day).' },
      );
      expect(jobStore.saveTrackingJob).not.toHaveBeenCalled();
    });

    it('says so in the page’s words when the day’s limit for tracking now is reached', async () => {
      trackNowApi.trackPromptsNow.mockResolvedValue({
        ok: false,
        status: 429,
        message: 'From the API.',
        code: 'daily_ceiling',
      });
      await render(false);
      await resumeFromRow();
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Resumed. It's tracked in the next daily run.",
        {
          description:
            "Today's limit for tracking now is reached. The next daily run asks these prompts.",
        },
      );
    });

    it('says how many wait for the daily run, and saves only those asked', async () => {
      trackNowApi.trackPromptsNow.mockResolvedValue({
        ok: true,
        jobId: 'job-2',
        count: 1,
        later: ['p2'],
      });
      await render(false);
      await resumeFromRow();
      expect(jobStore.saveTrackingJob).toHaveBeenCalledWith(
        expect.objectContaining({ promptIds: [] }),
      );
      expect(toast.success).toHaveBeenCalledExactlyOnceWith('Resumed: tracking 1 prompt now', {
        description:
          "1 more prompt is asked in the next daily run: today's limit for tracking now is reached.",
      });
    });

    it('says it has today’s answers when there is nothing to ask', async () => {
      trackNowApi.trackPromptsNow.mockResolvedValue({ ok: true, jobId: null, count: 0 });
      await render(false);
      await resumeFromRow();
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Resumed. It has today's answers already.",
      );
    });

    it('starts nothing when a prompt is paused', async () => {
      await render(false);
      await select(prompt);
      await act(async () => bulkButton('Pause')!.click());
      expect(actions.setPromptsActive).toHaveBeenCalledWith(['p1'], false);
      expect(trackNowApi.trackPromptsNow).not.toHaveBeenCalled();
    });
  });

  describe('while their answers come in', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      jobStore.loadTrackingJob.mockReturnValue(null);
    });
    const twentySeconds = () => act(async () => void vi.advanceTimersByTime(20_000));
    const arriving = () => (container.textContent?.match(/Arriving now/g) ?? []).length;

    it('says the prompts it asks are arriving, and fills them in as their answers land', async () => {
      await render(false);
      expect(arriving()).toBe(0);
      await act(async () => trackNowButton()!.click());
      expect(arriving()).toBe(2);

      // p1's answers are in: its row fills in, p3's still arrives.
      withPrompts({ p1: answers, p2: answers }, ['p3', 'p9']);
      const reads = actions.getPromptsPageData.mock.calls.length;
      await twentySeconds();
      expect(actions.getPromptsPageData.mock.calls.length).toBe(reads + 1);
      expect(arriving()).toBe(1);

      // Then p3's: nothing arrives, and the table is still read for its later answers.
      withPrompts({ p1: answers, p2: answers, p3: answers }, ['p9']);
      await twentySeconds();
      expect(arriving()).toBe(0);
      await twentySeconds();
      expect(actions.getPromptsPageData.mock.calls.length).toBe(reads + 3);
    });

    it('says so after a refresh too, from the run saved here, for half an hour', async () => {
      jobStore.loadTrackingJob.mockReturnValue({
        jobId: 'job-1',
        brandId: 'b1',
        startedAt: Date.now() - 60_000,
        promptIds: ['p3'],
      });
      await render(false);
      expect(arriving()).toBe(1);
      expect(line('started')?.textContent).toBe('Tracking 1 prompt now·See answers');
      // p3 is asked already: the line counts p1 only.
      expect(line('waiting')?.textContent).toBe('1 of 3 prompts answered·Track now');

      await act(async () => root.unmount());
      root = createRoot(container);
      jobStore.loadTrackingJob.mockReturnValue({
        jobId: 'job-1',
        brandId: 'b1',
        startedAt: Date.now() - 31 * 60_000,
        promptIds: ['p3'],
      });
      await render(false);
      expect(arriving()).toBe(0);
      expect(line('started')).toBeNull();
    });
  });

  it('says so when they have answers by now, and drops the line', async () => {
    trackNowApi.trackPromptsNow.mockResolvedValue({ ok: true, jobId: null, count: 0 });
    await render(false);
    await act(async () => trackNowButton()!.click());
    expect(toast.info).toHaveBeenCalledWith('These prompts have answers already.');
    expect(jobStore.saveTrackingJob).not.toHaveBeenCalled();
    expect(line('waiting')).toBeNull();
    expect(line('started')).toBeNull();
  });
});

describe('Tracked Prompts with no prompts yet', () => {
  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [] }],
      visibility: {},
      positions: {},
    });
  });

  it('offers Add prompt, and no Manage prompts', async () => {
    await render(false);
    expect(container.textContent).toContain('No prompts yet');
    const adds = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === 'Add prompt',
    );
    // The header's and the empty state's.
    expect(adds).toHaveLength(2);
    expect(container.textContent).not.toContain('Manage prompts');
    expect(container.querySelector('a[href="/dashboard/brands/b1/prompts"]')).toBeNull();
  });

  it('tells a member whom to ask, with nothing to click', async () => {
    role.canManage = false;
    await render(false);
    expect(container.textContent).toContain('No prompts yet');
    expect(container.textContent).toContain('Ask an admin or a manager to add prompts.');
    expect(container.textContent).not.toContain('Manage prompts');
    expect(button('Add prompt')).toBeUndefined();
  });
});

/** A promise the test settles when it wants. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const volumeOf = (p: Prompt, estAiVolume: number, competitionIndex: number | null = 42) => ({
  id: `v-${p.id}`,
  promptId: p.id,
  promptText: p.text,
  promptCategory: 'Coffee',
  intent: 'commercial',
  keywords: ['coffee subscription'],
  googleVolumes: { 'coffee subscription': estAiVolume * 2.5 },
  totalGoogleVolume: estAiVolume * 2.5,
  aiVolumeMultiplier: 0.4,
  estAiVolume,
  competitionIndex,
  competition: competitionIndex === null ? null : 'MEDIUM',
  fetchedAt: '2026-10-20T00:00:00.000Z',
});

/** The table's row for a prompt, and its cell under a header. */
const rowOf = (p: Prompt) =>
  [...container.querySelectorAll<HTMLTableRowElement>('tbody tr')].find((tr) =>
    tr.textContent?.includes(p.text),
  )!;
const cellOf = (p: Prompt, header: string) => {
  const heads = [...container.querySelectorAll<HTMLTableCellElement>('thead th')];
  const at = heads.findIndex((th) => th.textContent?.trim() === header);
  return rowOf(p).querySelectorAll('td')[at] as HTMLTableCellElement;
};

/** A prompt's Demand as the table shows it: its bars, or the cell's text without them. */
const demandIn = (p: Prompt) => {
  const cell = cellOf(p, 'Demand');
  const bars = cell.querySelector('[data-demand-bars]');
  return bars ? `${bars.getAttribute('data-demand-bars')} bars` : cell.textContent;
};

describe("Tracked Prompts' first view: one read before the table, none a row (load speed)", () => {
  const many: Prompt[] = Array.from({ length: 30 }, (_, i) => ({
    ...prompt,
    id: `p${i + 1}`,
    text: `Prompt number ${i + 1}?`,
  }));

  // Every server action the page could send, from the mocked action modules.
  // getPromptsPageData itself runs behind /api/prompts/read (readPromptsPageData).
  const serverActions = () => [
    ...Object.values(actions).filter((fn) => fn !== actions.getPromptsPageData),
    ...Object.values(volumes),
    ...Object.values(topicActions),
    ...Object.values(improving),
    ...Object.values(swap),
    getOpenSuggestionForPrompt,
  ];
  const actionCalls = () => serverActions().reduce((n, fn) => n + fn.mock.calls.length, 0);

  it('sends no server action before the table: its read is one fetch, which also brings its columns', async () => {
    const rows = deferred<unknown>();
    pageReads.readPromptsPageData.mockReturnValue(rows.promise);
    await render(false);

    // The table waits for its one read, which nothing queued holds up.
    expect(pageReads.readPromptsPageData).toHaveBeenCalledOnce();
    expect(pageReads.readPromptsPageData).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ first: true, withoutAnswers: true, volumes: false }),
    );
    expect(actionCalls()).toBe(0);
    expect(container.querySelector('tbody tr')).toBeNull();

    await act(async () =>
      rows.resolve({
        promptSets: [{ prompts: many }],
        visibility: {},
        positions: {},
        improving: {},
        withoutAnswers: [],
        tableViews: { mine: { order: ['topic', 'volume'], hidden: [] }, brand: null },
      }),
    );
    await act(async () => {});
    expect(container.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    // Its own columns from the first frame: no read of them of its own.
    expect(container.querySelector('thead')?.textContent).toMatch(/^PromptTopicDemand/);
    expect(container.querySelector('thead')?.textContent).not.toContain('Visibility');
    // Still no server action for what the rows show (Improve links, Track now, volumes' status).
    expect(improving.getImprovingPrompts).not.toHaveBeenCalled();
    expect(volumes.getVolumeAnalysisStatus).not.toHaveBeenCalled();
  });

  it('reads once for 30 rows: no read a row, nor a page of rows', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: many.map((p, i) => volumeOf(p, 100 + i)),
      quota: null,
      promptSets: [{ prompts: many }],
      visibility: {},
      positions: {},
      improving: {},
      withoutAnswers: [],
    });
    await render(false);
    expect(container.querySelectorAll('tbody tr').length).toBeGreaterThan(10);

    expect(pageReads.readPromptsPageData).toHaveBeenCalledOnce();
    expect(pageReads.readPromptVolumes).toHaveBeenCalledOnce();
    expect(visibilityReads.getBrandFilterOptions).toHaveBeenCalledOnce();
    // The only server action of the first view, once the rows are in: the
    // content quota the row menu and the bulk bar use.
    expect(getOpenSuggestionForPrompt).not.toHaveBeenCalled();
    expect(improving.getImprovingPrompts).not.toHaveBeenCalled();
    expect(volumes.getVolumeAnalysisStatus).not.toHaveBeenCalled();
    expect(topicActions.getTopics).not.toHaveBeenCalled();
    expect(actionCalls()).toBe(0);
  });

  it('keeps the Location filter in its place until the brand’s locations are read', async () => {
    const twoPlaces = { ...prompt, regions: ['US', 'GB'] };
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [twoPlaces] }],
      visibility: {},
      positions: {},
    });
    const regions = deferred<{ regions: string[] }>();
    visibilityReads.getBrandFilterOptions.mockReturnValueOnce(regions.promise);
    await render(false);
    const row = container.querySelector('[data-filter-row]')!;
    expect(row.querySelector('[data-location-filter-pending]')).not.toBeNull();

    await act(async () => regions.resolve({ regions: ['GB', 'US'] }));
    expect(row.querySelector('[data-location-filter-pending]')).toBeNull();
    expect(row.querySelector('[aria-label="Location"]')).not.toBeNull();
  });
});

describe('Demand and Competition on the first view', () => {
  const second: Prompt = { ...prompt, id: 'p2', text: 'Best espresso beans?' };
  const third: Prompt = { ...prompt, id: 'p3', text: 'Coffee grinder for beginners?' };
  const rowsRead = (list: Prompt[]) => ({
    promptSets: [{ prompts: list }],
    visibility: {},
    positions: {},
    improving: {},
  });
  const volumesRead = (list: ReturnType<typeof volumeOf>[]) => ({
    volumes: list,
    quota: { used: 1, limit: 10, remaining: 9 },
    status: null,
  });
  // A saved view with both, as every first view has them now.
  const withCompetition = { mine: { order: ['volume', 'competition'], hidden: [] }, brand: null };

  it('fills them from the first render on', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      ...rowsRead([prompt, second, third]),
      volumes: [volumeOf(prompt, 400, 42), volumeOf(second, 900, 77)],
      quota: { used: 2, limit: 10, remaining: 8 },
      tableViews: withCompetition,
    });
    await render(false);

    // Bars among the brand's prompts, from their Google searches: no number in
    // the cell, the searches are in the card the bars open.
    expect(demandIn(second)).toBe('5 bars');
    expect(demandIn(prompt)).toBe('3 bars');
    expect(cellOf(second, 'Demand').querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'Demand: 5 of 5',
    );
    for (const p of [prompt, second]) expect(cellOf(p, 'Demand').textContent).not.toMatch(/\d/);
    expect(
      cellOf(prompt, 'Competition').querySelector('[aria-label="Competition 42 of 100"]'),
    ).not.toBeNull();
    expect(
      cellOf(second, 'Competition').querySelector('[aria-label="Competition 77 of 100"]'),
    ).not.toBeNull();
    expect(demandIn(third)).toBe('Not enough data');
    expect(pageReads.readPromptVolumes).toHaveBeenCalledOnce();
  });

  // Both show from the start, so no one looks for them (owner, 2026-12-14).
  it('shows Demand and Competition without Columns', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      ...rowsRead([prompt, second]),
      volumes: [volumeOf(prompt, 400, 42), volumeOf(second, 900, 77)],
      quota: null,
    });
    await render(false);
    const heads = [...container.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(heads).toContain('Demand');
    expect(heads).toContain('Competition');
  });

  it('keeps their cells waiting in place while the volumes are on their way', async () => {
    actions.getPromptsPageData.mockResolvedValue({
      ...rowsRead([prompt, second, third]),
      tableViews: withCompetition,
    });
    const read = deferred<ReturnType<typeof volumesRead>>();
    pageReads.readPromptVolumes.mockReturnValueOnce(read.promise);
    await render(false);

    // The rows are in; their Demand and Competition wait in place.
    expect(rowOf(third)).toBeDefined();
    expect(cellOf(prompt, 'Demand').querySelector('[data-volume-pending]')).not.toBeNull();
    expect(cellOf(prompt, 'Competition').querySelector('[data-volume-pending]')).not.toBeNull();

    await act(async () =>
      read.resolve(volumesRead([volumeOf(prompt, 400), volumeOf(second, 900)])),
    );
    expect(container.querySelector('[data-volume-pending]')).toBeNull();
    expect(demandIn(prompt)).toBe('3 bars');
  });

  it('tries a failed volumes read again before saying anything, and shows what it brings', async () => {
    actions.getPromptsPageData.mockResolvedValue(rowsRead([prompt, second]));
    pageReads.readPromptVolumes
      .mockRejectedValueOnce(new Error('Server error: 429'))
      .mockResolvedValueOnce(volumesRead([volumeOf(prompt, 400), volumeOf(second, 900)]));
    await render(false);
    expect(pageReads.readPromptVolumes).toHaveBeenCalledTimes(2);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(demandIn(second)).toBe('5 bars');
  });

  it('says the volumes are unavailable when the second try fails too', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    actions.getPromptsPageData.mockResolvedValue(rowsRead([prompt, second]));
    pageReads.readPromptVolumes.mockRejectedValue(new Error('timeout'));
    await render(false);
    expect(toast.warning).toHaveBeenCalledWith(
      'Demand levels are temporarily unavailable — showing prompts without them.',
    );
    error.mockRestore();
  });

  it('keeps the newer read when an older one lands after it', async () => {
    const older = deferred<unknown>();
    const newer = deferred<unknown>();
    pageReads.readPromptsPageData
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    await render(false);

    // Another range before the first read is back: a second read, sent beside it.
    const range = container.querySelector('[role="group"][aria-label="Date Range"]')!;
    const sevenDays = [...range.querySelectorAll<HTMLButtonElement>('button')][1];
    await act(async () => sevenDays.click());
    expect(pageReads.readPromptsPageData).toHaveBeenCalledTimes(2);

    await act(async () => newer.resolve(rowsRead([second])));
    expect(rowOf(second)).toBeDefined();
    await act(async () => older.resolve(rowsRead([third])));
    await act(async () => {});
    expect(rowOf(second)).toBeDefined();
    expect(container.textContent).not.toContain(third.text);
    // The volumes have no date: the range change didn't read them again.
    expect(pageReads.readPromptVolumes).toHaveBeenCalledOnce();
  });

  it('keeps the newer volumes when an older volumes read lands after them', async () => {
    actions.getPromptsPageData.mockResolvedValue(rowsRead([prompt, second]));
    const older = deferred<ReturnType<typeof volumesRead>>();
    pageReads.readPromptVolumes
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(volumesRead([volumeOf(prompt, 400), volumeOf(second, 900)]));
    await render(false);

    // A change to the prompts (a bulk Pause) reads the table and its volumes again.
    const box = container.querySelector<HTMLElement>(`[aria-label="Select ${second.text}"]`)!;
    await act(async () => box.click());
    await act(async () => button('Pause')!.click());
    await act(async () => {});
    expect(pageReads.readPromptVolumes).toHaveBeenCalledTimes(2);
    expect(demandIn(prompt)).toBe('3 bars');

    // The first read, answered late with no volumes, changes nothing.
    await act(async () => older.resolve(volumesRead([])));
    expect(demandIn(prompt)).toBe('3 bars');
  });
});

describe('the column headers’ hints', () => {
  it('show their (?) only on hover or focus, keeping its place (owner, 22 Dec 2026)', async () => {
    await render(false);
    const hints = [...container.querySelectorAll<HTMLElement>('thead [data-header-hint]')];
    // Every header with a hint, the Prompt column's included.
    expect(hints.length).toBeGreaterThan(3);
    for (const hint of hints) {
      expect(hint.closest('th')?.className).toContain('group/head');
      // Hidden only where the device can hover; its place stays (opacity, not display).
      expect(hint.className).toContain('[@media(hover:hover)]:opacity-0');
      expect(hint.className).toContain('group-hover/head:opacity-100');
      expect(hint.className).toContain('group-focus-within/head:opacity-100');
      expect(hint.className).not.toMatch(/(^|\s)hidden(\s|$)/);
      // Reachable with the keyboard, its hint read out.
      expect(hint.tabIndex).toBe(0);
      expect(hint.getAttribute('aria-label')).toBeTruthy();
    }
  });

  it('opens a hint from the keyboard', async () => {
    await render(false);
    const hint = container.querySelector<HTMLElement>('thead [data-header-hint]')!;
    await act(async () => hint.focus());
    expect(document.body.textContent).toContain(hint.getAttribute('aria-label')!);
    await act(async () => hint.blur());
  });
});

describe('the Prompt column: always readable, in full', () => {
  const long: Prompt = {
    ...prompt,
    text: 'What are the most effective ways to measure brand visibility in AI search answers for a small coffee roaster?',
  };

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [long] }],
      visibility: {},
      positions: {},
    });
  });
  afterEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
  });

  const promptCell = () => container.querySelector<HTMLTableCellElement>('td[data-prompt-cell]')!;
  const promptText = () => promptCell().querySelector<HTMLElement>('[data-prompt-text]')!;

  it('shows the whole prompt, wrapping, with no clamp and no hover needed', async () => {
    await render(false);
    const text = promptText();
    expect(text.textContent).toBe(long.text);
    expect(text.className).not.toContain('line-clamp');
    expect(text.className).not.toContain('truncate');
    expect(text.className).toContain('whitespace-normal');
    expect(promptCell().getAttribute('title')).toBeNull();
    // It still opens the prompt's page.
    expect(text.getAttribute('href')).toBe('/dashboard/prompts/p1');
  });

  it('keeps the toolbar and the count at the top while the page scrolls, from md up (owner, 22 Dec 2026)', async () => {
    await render(false);
    const header = container
      .querySelector('[data-filter-row]')!
      .closest<HTMLElement>('[data-slot="card-header"]')!;
    const card = header.closest<HTMLElement>('[data-slot="card"]')!;
    // The card pins its header: sticky at the top from md up, on the card's colour.
    expect(card.className).toContain('md:[&>[data-slot=card-header]]:sticky');
    expect(card.className).toContain('md:[&>[data-slot=card-header]]:top-0');
    expect(card.className).toContain('[&>[data-slot=card-header]]:bg-card');
    // It clips instead of hiding its overflow, so the header can pin to the page.
    expect(card.className).toContain('overflow-clip');
    expect(card.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/);
    // Not stuck until the page has scrolled past it.
    expect(card.hasAttribute('data-toolbar-stuck')).toBe(false);
    expect(card.querySelector('[data-toolbar-marker]')?.nextElementSibling).toBe(header);
  });

  it('has no Full text | Compact switch: the prompt always shows in full', async () => {
    await render(false);
    const row = container.querySelector('[data-filter-row]')!;
    expect(row.textContent).not.toContain('Compact');
    expect(row.textContent).not.toContain('Full text');
  });

  it('puts the views, Columns and the search on the first line, only filters and Suggest prompts on the second (owner, 28 Dec 2026)', async () => {
    await render(false);
    const views = container.querySelector('[data-toolbar-views]')!;
    const search = openSearch(views).closest('[data-search]')!;
    expect(views.querySelector('[role="group"]')).not.toBeNull();
    expect(views.lastElementChild).toBe(search);
    expect(search.className).toContain('ms-auto');
    // A small button at the right that opens the field in place (owner, 22 Dec 2026).
    expect(search.querySelector('[data-slot="collapsed-search"]')).not.toBeNull();

    const filters = container.querySelector('[data-toolbar-filters]')!;
    // Neither line wraps, but on a phone or beside Chat.
    expect(views.classList).not.toContain('flex-wrap');
    expect(filters.classList).not.toContain('flex-wrap');
    expect(views.classList).toContain('@max-[560px]/toolbar:flex-wrap');
    expect(filters.classList).toContain('@max-[560px]/filters:flex-wrap');
    // Columns leads the table's own buttons; Suggest prompts is last, pinned at the right.
    expect(search.querySelector('button')!.textContent).toMatch(/^Columns/);
    expect(filters.textContent).not.toContain('Columns');
    const suggest = filters.querySelector('[data-action="prompts.suggestPrompts"]')!;
    expect(filters.lastElementChild).toBe(suggest);
    expect(suggest.className).toContain('ms-auto');
    expect(suggest.className).toContain('shrink-0');
    // The saved views before the filters (#4238), then these in order, Stage the first to move into More, where Work always is.
    const keys = [...filters.querySelectorAll<HTMLElement>('[data-filter-key]')].map(
      (el) => el.dataset.filterKey,
    );
    expect(keys).toEqual(['views', 'status', 'performance', 'source', 'stage', 'rival']);
    expect(filters.querySelector('[data-more-filters]')).not.toBeNull();
    // No filter keeps a fixed width: each is as wide as its choice.
    for (const trigger of filters.querySelectorAll('[data-slot="select-trigger"]')) {
      expect(trigger.className).not.toMatch(/(^|\s)w-\d/);
    }
  });

  it('reads "Performance" on the Performance filter until a choice is picked', async () => {
    await render(false);
    const trigger = container.querySelector('[aria-label="Performance"]')!;
    expect(trigger.textContent).toContain('Performance');
    expect(trigger.textContent).not.toContain('All performance');
  });

  it('keeps the checkbox and the prompt pinned on the left, on the card’s background, at least 320px wide', async () => {
    await render(false);
    const table = container.querySelector('table')!;
    expect(table.className).toContain('[&_tr>*:first-child]:sticky');
    expect(table.className).toContain('[&_tr>*:first-child]:start-0');
    expect(table.className).toContain('[&_tr>*:first-child]:bg-card');
    expect(table.className).toContain('[&_tbody_tr:hover>*:first-child]:bg-');
    // The pinned cell is the row's first, and holds the checkbox, the prompt and its icons.
    const cell = promptCell();
    expect(cell.parentElement!.firstElementChild).toBe(cell);
    expect(cell.querySelector('[role="checkbox"]')).not.toBeNull();
    expect(cell.querySelector('[data-prompt-text]')).not.toBeNull();
    expect(cell.querySelector('.min-w-\\[320px\\]')).not.toBeNull();
    expect(cell.className).not.toContain('max-w-');
    // The header's first cell, with Select all and "Prompt", is pinned with it.
    const head = table.querySelector('thead th')!;
    expect(head.textContent).toContain('Prompt');
    expect(head.querySelector('[role="checkbox"]')).not.toBeNull();
  });

  it('shows that the table scrolls sideways: a scrollbar in view and, from md up, a fade on the end side only', async () => {
    await render(false);
    const scroller = container.querySelector('[data-slot="table-container"]')!;
    expect(scroller.className).toContain('table-scroll');
    const fades = [...container.querySelectorAll<HTMLElement>('[data-slot="table-scroll-fade"]')];
    // The start fade only on a phone, where the prompt column isn't pinned.
    expect(fades.map((fade) => fade.dataset.edge)).toEqual(['start', 'end']);
    expect(fades[0].className).toContain('md:hidden');
  });

  it('marks a ticked row as selected, so its pinned cell takes the selected tint', async () => {
    await render(false);
    const row = promptCell().parentElement!;
    expect(row.getAttribute('data-state')).toBeNull();
    await act(async () => promptCell().querySelector<HTMLElement>('[role="checkbox"]')!.click());
    expect(row.getAttribute('data-state')).toBe('selected');
    expect(container.querySelector('table')!.className).toContain(
      'dark:[&_tbody_tr[data-state=selected]>*:first-child]:bg-muted',
    );
  });

  it('shows the same full prompt, pinned, in the Locations view', async () => {
    actions.getPromptLocationMatrix.mockResolvedValue({});
    actions.getLocationQuota.mockResolvedValue({
      maxPrompts: 200,
      used: 3,
      planId: 'growth',
      planName: 'Growth',
    });
    await render(false);
    await act(async () => button('Locations')!.click());
    await act(async () => {});
    expect(promptText().textContent).toBe(long.text);
    expect(promptText().className).not.toContain('line-clamp');
    expect(container.querySelector('table')!.className).toContain('[&_tr>*:first-child]:sticky');
    expect(promptCell().querySelector('.min-w-\\[320px\\]')).not.toBeNull();
  });
});

describe('the Board (?layout=board)', () => {
  const todo: Prompt = {
    ...prompt,
    id: 'p2',
    text: 'Coffee beans every week?',
    workStatus: 'todo',
  };

  beforeEach(async () => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, todo] }],
      visibility: {},
      positions: {},
    });
    const workflow = await import('@/lib/actions/prompt-workflow');
    vi.mocked(workflow.setPromptWorkStatus).mockResolvedValue(undefined);
  });
  // The view is kept in the URL: the next tests start on the table.
  afterEach(() => window.history.replaceState(null, '', window.location.pathname));

  const board = () => container.querySelector<HTMLElement>('[data-slot="prompt-board"]');
  const cardsIn = (column: string) =>
    [
      ...container.querySelectorAll<HTMLElement>(
        `section[data-column="${column}"] [data-slot="prompt-card"]`,
      ),
    ].map((card) => card.dataset.promptId);
  // Work sits in More: with no tags, More is there only while Work is.
  const hasWorkFilter = () => container.querySelector('[data-more-filters]') !== null;
  const showBoard = async () => {
    await act(async () => button('Board')!.click());
    await act(async () => {});
  };

  it('opens from the Table | Board | Locations switch, kept in the URL, with no Work filter', async () => {
    await render(false);
    expect(board()).toBeNull();
    expect(hasWorkFilter()).toBe(true);

    await showBoard();
    expect(board()).not.toBeNull();
    expect(container.querySelector('table')).toBeNull();
    expect(cardsIn('none')).toEqual(['p1']);
    expect(cardsIn('todo')).toEqual(['p2']);
    expect(new URLSearchParams(window.location.search).get('layout')).toBe('board');
    // Its columns are the work statuses.
    expect(hasWorkFilter()).toBe(false);

    await act(async () => button('Table')!.click());
    expect(board()).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get('layout')).toBeNull();
  });

  it('opens on the Board from the URL', async () => {
    window.history.replaceState(null, '', `${window.location.pathname}?layout=board`);
    await render(false);
    expect(board()).not.toBeNull();
  });

  it('moves a card on to To do, at once', async () => {
    const workflow = await import('@/lib/actions/prompt-workflow');
    await render(false);
    await showBoard();
    const move = container.querySelector<HTMLButtonElement>(
      '[data-prompt-id="p1"] [data-action="prompts.board.move.none"]',
    )!;
    await act(async () => move.click());
    expect(workflow.setPromptWorkStatus).toHaveBeenCalledWith('p1', 'todo');
    expect(cardsIn('none')).toEqual([]);
    expect(cardsIn('todo')).toEqual(['p1', 'p2']);
  });

  it('opens the upgrade dialog instead on a read-only workspace', async () => {
    const workflow = await import('@/lib/actions/prompt-workflow');
    await render(true);
    await showBoard();
    const move = container.querySelector<HTMLButtonElement>(
      '[data-prompt-id="p2"] [data-action="prompts.board.move.todo"]',
    )!;
    await act(async () => move.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Setting a work status needs a plan');
    expect(workflow.setPromptWorkStatus).not.toHaveBeenCalled();
  });

  it('shows members the statuses, without the buttons that change them', async () => {
    role.canManage = false;
    await render(false);
    await showBoard();
    expect(cardsIn('todo')).toEqual(['p2']);
    expect(container.querySelector('[data-action^="prompts.board.move"]')).toBeNull();
  });
});

describe('the funnel stage filter and the Stage column', () => {
  const learnA: Prompt = { ...prompt, id: 'p1', text: 'How do I brew cold brew?' };
  const learnB: Prompt = { ...prompt, id: 'p2', text: 'What is a flat white?' };
  const choose: Prompt = { ...prompt, id: 'p3', text: 'Best coffee subscription?' };
  const unstaged: Prompt = { ...prompt, id: 'p4', text: 'Decaf options?' };
  const withIntent = (p: Prompt, intent: string) => ({ ...volumeOf(p, 400), intent });
  const answers = (score: number) => ({
    avgVisibility: score,
    avgVisibilityVisible: score,
    totalMentions: 1,
    totalCitations: 0,
    runs: 2,
    visibleRuns: 1,
    visibilityRate: 50,
    score,
    mentionAnswers: 1,
    citationAnswers: 0,
    positionFactor: null,
    lastRunAt: '2026-11-16T09:00:00.000Z',
  });
  const at = (performance: string) => ({ avg: null, delta: null, dots: [], performance });

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      // No volume for the fourth: its intent isn't read yet.
      volumes: [
        withIntent(learnA, 'how-to'),
        withIntent(learnB, 'what-is'),
        withIntent(choose, 'best-top'),
      ],
      quota: null,
      promptSets: [{ prompts: [learnA, learnB, choose, unstaged] }],
      visibility: { p1: answers(40), p2: answers(60), p3: answers(10) },
      positions: { p1: at('good'), p2: at('missing'), p3: at('missing') },
    });
  });

  const shown = () =>
    [learnA, learnB, choose, unstaged].filter((p) => container.textContent?.includes(p.text));
  const trigger = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === label,
    )!;
  const openMenu = async (label: string) => {
    await act(async () => trigger(label).click());
  };
  // A menu's options; a menu closed before stays in the page here, so by its first option.
  const options = (first: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="listbox"]')]
      .map((list) => [...list.querySelectorAll('[role="option"]')].map((el) => el.textContent))
      .find((texts) => texts[0]?.startsWith(first));
  const pick = async (name: string) => {
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.startsWith(name),
    )!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => option.click());
  };

  it('shows each prompt’s stage as its code, its name and questions on hover', async () => {
    await render(false);
    expect(cellOf(learnA, 'Stage').textContent).toBe('TOFU');
    expect(cellOf(learnA, 'Stage').querySelector('[title]')?.getAttribute('title')).toBe(
      'Learn · TOFU: How-to, what-is and problem-solving questions',
    );
    expect(cellOf(choose, 'Stage').textContent).toBe('BOFU');
    expect(cellOf(unstaged, 'Stage').textContent).toBe('—');
  });

  it('gives each stage its prompts and their average visibility', async () => {
    await render(false);
    await openMenu('Funnel stage');
    expect(options('All stages')).toEqual([
      'All stages4',
      'Learn · TOFU2 · visibility 50',
      'Compare · MOFU0',
      'Choose · BOFU1 · visibility 10',
      'No stage yet1',
    ]);
  });

  it('narrows the table to a stage, and counts with the Performance filter', async () => {
    await render(false);
    await openMenu('Funnel stage');
    await pick('Learn · TOFU');
    expect(shown()).toEqual([learnA, learnB]);
    expect(trigger('Funnel stage').textContent).toContain('Learn · TOFU');

    // Performance counts out of the stage, and the stages out of the performance.
    await openMenu('Performance');
    expect(options('All performance')).toContain('Missing · 1');
    await pick('Missing');
    expect(shown()).toEqual([learnB]);
    await openMenu('Funnel stage');
    expect(options('All stages')).toEqual([
      'All stages2',
      'Learn · TOFU1 · visibility 60',
      'Compare · MOFU0',
      'Choose · BOFU1 · visibility 10',
      'No stage yet0',
    ]);
  });

  it('labels the prompts named only sometimes, and keeps only them when picked', async () => {
    const page = await actions.getPromptsPageData();
    actions.getPromptsPageData.mockResolvedValue({
      ...page,
      unsteady: {
        [learnB.id]: [{ platform: 'gemini-web', answers: 30, named: 12, answers7: 7, named7: 2 }],
      },
    });
    await render(false);
    const labels = container.querySelectorAll<HTMLElement>('[data-slot=unsteady-label]');
    expect(labels).toHaveLength(1);
    expect(labels[0].title).toBe(
      'Named only sometimes on Gemini: in 29% of the last 7 days’ answers, 40% of the last 30 days’.',
    );
    await openMenu('Performance');
    expect(options('All performance')).toContain('Sometimes named · 1');
    await pick('Sometimes named');
    expect(shown()).toEqual([learnB]);
  });

  it('keeps the prompts with no stage yet apart', async () => {
    await render(false);
    await openMenu('Funnel stage');
    await pick('No stage yet');
    expect(shown()).toEqual([unstaged]);
  });

  it('shows the stage a prompt was written for until its intent is read, then the intent’s', async () => {
    // Added from a staged suggestion (00610): Compare, its intent not read yet.
    // The first was written for Compare too, but its intent reads Learn.
    const written: Prompt = { ...unstaged, funnelStage: 'compare' };
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [withIntent(learnA, 'how-to')],
      quota: null,
      promptSets: [{ prompts: [{ ...learnA, funnelStage: 'compare' }, written] }],
      visibility: {},
      positions: {},
    });
    await render(false);
    expect(cellOf(written, 'Stage').textContent).toBe('MOFU');
    expect(cellOf(learnA, 'Stage').textContent).toBe('TOFU');
    await openMenu('Funnel stage');
    expect(options('All stages')).toEqual([
      'All stages2',
      'Learn · TOFU1',
      'Compare · MOFU1',
      'Choose · BOFU0',
      'No stage yet0',
    ]);
  });

  it('says when a stage has no prompts here, and leads back to all of them', async () => {
    await render(false);
    await openMenu('Funnel stage');
    await pick('Compare · MOFU');
    expect(container.textContent).toContain('No Compare · MOFU prompts here.');
    await act(async () => button('Show all stages')!.click());
    expect(shown()).toEqual([learnA, learnB, choose, unstaged]);
  });
});

describe('a large brand: the table pages on the server (Scale PR 5)', () => {
  const counts = { tracked: 1500, active: 1500, new: 0, paused: 0, waiting: 0, all: 1500 };
  const stage = { count: 0, visibility: null };
  const tablePage = (rows: Prompt[], total: number) => ({
    rows,
    visibility: {},
    positions: {},
    volumes: [],
    demand: {},
    improving: {},
    total,
    page: 0,
    pageSize: 100,
    statusCounts: counts,
    performanceCounts: { all: total, best: 0, good: 0, late: 0, missing: 0 },
    stageSummary: { all: stage, learn: stage, compare: stage, choose: stage, none: stage },
    tagOptions: [],
    promptCount: 1500,
    quota: null,
    volumesDegraded: false,
    visibilityDegraded: false,
  });

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [],
      visibility: {},
      positions: {},
      server: {
        promptCount: 1500,
        statusCounts: counts,
        notable: [],
        unseen: null,
        locations: ['US'],
        multipleRuns: false,
        weeklyPrompts: false,
      },
    });
    pageReads.readPromptTablePage.mockResolvedValue(tablePage([prompt], 1500));
  });

  it('shows the page the server read, counted out of every prompt', async () => {
    await render(false);
    await act(async () => {});
    expect(pageReads.readPromptTablePage).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ withoutAnswers: true }),
      expect.objectContaining({ page: 0, pageSize: 100, search: '', volumes: true }),
    );
    expect(container.textContent).toContain('Best coffee subscription?');
    expect(container.textContent).toContain('1,500');
  });

  it('reads the first page with the summary, in one request, with ?paging=server', async () => {
    query.search = 'paging=server';
    const summary = (await actions.getPromptsPageData('b1')) as Record<string, unknown>;
    actions.getPromptsPageData.mockResolvedValue({
      ...summary,
      serverPage: { ...tablePage([prompt], 1500), partial: true },
    });
    let answer: (page: unknown) => void = () => {};
    pageReads.readPromptTablePage.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    await render(false);
    await act(async () => {});
    expect(pageReads.readPromptsPageData).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        serverOver: 1,
        table: expect.objectContaining({ page: 0, pageSize: 100, volumes: false }),
      }),
    );
    expect(container.textContent).toContain('Best coffee subscription?');
    // Page 0's rows came with the summary; its volumes wait in their cells.
    expect(pageReads.readPromptTablePage.mock.calls.map((c) => c[2].page)).toEqual([0]);
    expect(container.querySelector('[data-volume-pending]')).not.toBeNull();
    // They come with the page: the whole brand's are never read here.
    expect(pageReads.readPromptVolumes).not.toHaveBeenCalled();
    await act(async () => answer(tablePage([prompt], 1500)));
    expect(container.querySelector('[data-volume-pending]')).toBeNull();
  });

  it('selects every matching prompt, on every page, and pauses them all', async () => {
    const all = [1, 2, 3].map((n) => ({ ...prompt, id: `p${n}`, text: `Coffee ${n}?` }));
    pageReads.readPromptTablePage.mockResolvedValue(tablePage([all[0]], 3));
    pageReads.readMatchingPrompts.mockResolvedValue(all);
    actions.setPromptsActive.mockResolvedValue({ updated: 3 });
    await render(false);
    await act(async () => {});
    const head = container.querySelector<HTMLElement>(
      '[aria-label="Select every prompt on this page"]',
    )!;
    await act(async () => head.click());
    await act(async () => button('Select all 3 matching prompts')!.click());
    expect(pageReads.readMatchingPrompts).toHaveBeenCalledWith(
      'b1',
      expect.anything(),
      expect.objectContaining({ status: 'tracked' }),
    );
    expect(container.textContent).toContain('All 3 matching prompts are selected.');
    await act(async () => button('Pause')!.click());
    expect(actions.setPromptsActive).toHaveBeenCalledExactlyOnceWith(['p1', 'p2', 'p3'], false);
  });

  it('keeps the page ticked and says so when the matching prompts can’t be read', async () => {
    pageReads.readPromptTablePage.mockResolvedValue(tablePage([prompt], 3));
    pageReads.readMatchingPrompts.mockRejectedValue(new Error('offline'));
    await render(false);
    await act(async () => {});
    const head = container.querySelector<HTMLElement>(
      '[aria-label="Select every prompt on this page"]',
    )!;
    await act(async () => head.click());
    await act(async () => button('Select all 3 matching prompts')!.click());
    expect(button('Select all 3 matching prompts')).toBeDefined();
    expect(button('Pause')).toBeDefined();
  });

  it('asks the server for the search once typing stops', async () => {
    await render(false);
    await act(async () => {});
    pageReads.readPromptTablePage.mockResolvedValue(tablePage([], 0));
    const search = openSearch(container);
    expect(search).not.toBeNull();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(search, 'beans');
      search!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    expect(pageReads.readPromptTablePage).toHaveBeenLastCalledWith(
      'b1',
      expect.anything(),
      expect.objectContaining({ search: 'beans', page: 0 }),
    );
    expect(container.textContent).not.toContain('Best coffee subscription?');
  });
});

describe('the filters say their own choice', () => {
  const filter = (key: string) =>
    container.querySelector<HTMLElement>(
      `[data-filter-key="${key}"] [data-slot="select-trigger"]`,
    )!;
  const clear = () => container.querySelector<HTMLButtonElement>('[data-clear-filters]');

  it('opens on Active + New with nothing gold and nothing to clear (owner, 28 Dec 2026)', async () => {
    await render(false);
    expect(filter('status').textContent).toContain('Status: Active + New');
    expect(filter('performance').textContent).toMatch(/^Performance\W*$/);
    expect(filter('source').textContent).toMatch(/^Source\W*$/);
    expect(filter('stage').textContent).toMatch(/^Stage\W*$/);
    expect(container.querySelector('[data-toolbar-filters] .border-gold[aria-label]')).toBeNull();
    expect(clear()).toBeNull();
    expect(container.querySelector('[data-slot="card-title"]')?.textContent).toMatch(
      /^\d+ of \d+ prompts$/,
    );
  });

  it('opens a paused brand on every status and the days of its last answers', async () => {
    const last = new Date(Date.now() - 17 * 86_400_000).toISOString();
    fresh.current = { stale: true, paused: true, lastDataAt: last };
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [{ ...prompt, isActive: false }] }],
      visibility: {},
      positions: {},
    });
    await render(false);
    expect(container.textContent).toContain('Best coffee subscription?');
    expect(filter('status').textContent).toContain('All');
    expect(pageReads.readPromptsPageData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ days: 30 }),
    );
    // How it opens is no filter: nothing to clear or save.
    expect(clear()).toBeNull();
    expect(button('Save view')).toBeUndefined();

    // Tracked again: as any brand opens.
    fresh.current = CURRENT;
    await render(false);
    expect(filter('status').textContent).toContain('Status: Active + New');
    expect(pageReads.readPromptsPageData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ days: 1 }),
    );
  });

  it('keeps the range and status a link asks for on a paused brand', async () => {
    fresh.current = { stale: true, paused: true, lastDataAt: null };
    query.search = 'range=90d&status=waiting';
    await render(false);
    expect(filter('status').textContent).toContain('Waiting');
    expect(pageReads.readPromptsPageData).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ days: 90 }),
    );
  });

  it('clears a search and goes back to Active + New', async () => {
    await render(false);
    const input = openSearch(container);
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'espresso');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => clear()!.click());
    expect(input.value).toBe('');
    expect(filter('status').textContent).toContain('Status: Active + New');
    expect(clear()).toBeNull();
  });
});

describe('the platform filter (owner, 22 Dec 2026)', () => {
  const both: Prompt = {
    ...prompt,
    id: 'p1',
    text: 'Best coffee subscription?',
    platforms: ['chatgpt-web', 'gemini-web'],
  };
  const geminiOnly: Prompt = {
    ...prompt,
    id: 'p2',
    text: 'Espresso at home?',
    platforms: ['gemini-web'],
  };
  const figures = (mentions: number) => ({
    avgVisibility: 50,
    avgVisibilityVisible: 50,
    totalMentions: mentions,
    totalCitations: 0,
    runs: 10,
    visibleRuns: 5,
    visibilityRate: 50,
    score: 40,
    mentionAnswers: 5,
    citationAnswers: 0,
    positionFactor: null,
    lastRunAt: '2026-12-20T09:00:00.000Z',
  });
  const dot = (id: string, label: string) => ({
    id,
    label,
    state: 'early',
    avg: 1,
    runs: 10,
    mentionedRuns: 5,
  });
  // Each prompt and platform's sums, as prompt_summaries_live gives them.
  const sums = (promptId: string, platform: string, mentions: number) => ({
    prompt_id: promptId,
    platform,
    runs: 10,
    visible_runs: 5,
    mention_answers: 5,
    citation_answers: 0,
    sum_visibility: 500,
    sum_visibility_visible: 250,
    total_mentions: mentions,
    total_citations: 0,
    sum_inv_position: 5,
    inv_position_count: 5,
    last_run_at: '2026-12-20T09:00:00.000Z',
    position_sum: 5,
    position_count: 5,
    entity_sum: 20,
    entity_count: 5,
    prev_runs: 0,
    prev_position_sum: 0,
    prev_position_count: 0,
    prev_visibility_stored: true,
  });

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [both, geminiOnly] }],
      visibility: { p1: figures(9), p2: figures(4) },
      positions: {
        p1: {
          avg: 1,
          delta: null,
          dots: [dot('chatgpt-web', 'ChatGPT'), dot('gemini-web', 'Gemini')],
          performance: 'best',
        },
        p2: { avg: 1, delta: null, dots: [dot('gemini-web', 'Gemini')], performance: 'best' },
      },
    });
    pageReads.readPromptPlatformFigures.mockResolvedValue({
      included: [
        { id: 'chatgpt-web', label: 'ChatGPT' },
        { id: 'gemini-web', label: 'Gemini' },
      ],
      visibility: [
        sums('p1', 'chatgpt-web', 3),
        sums('p1', 'gemini-web', 6),
        sums('p2', 'gemini-web', 4),
      ],
      current: {},
      previous: {},
    });
    window.history.replaceState(null, '', '/');
  });

  const shown = () =>
    [both, geminiOnly].filter((p) => container.textContent?.includes(p.text)).map((p) => p.id);
  const trigger = () => container.querySelector<HTMLButtonElement>('[aria-label="Platform"]')!;

  it('opens on the platform in the link, with its figures only, and says so', async () => {
    query.search = 'platform=chatgpt-web';
    await render(false);
    expect(pageReads.readPromptPlatformFigures).toHaveBeenCalledWith('b1', {
      from: expect.any(String),
      to: undefined,
      region: undefined,
    });
    expect(shown()).toEqual(['p1']);
    // ChatGPT's mentions only, not every platform's 9.
    expect(cellOf(both, 'Mentions').textContent).toBe('3');
    expect(trigger().textContent).toContain('Platform: ChatGPT');
    expect(trigger().className).toContain('border-gold');
    expect(
      container.querySelector('[data-platform-hint] [role="img"]')?.getAttribute('aria-label'),
    ).toContain("for ChatGPT's answers only");
    // The other logos fade.
    const marks = [...cellOf(both, 'Platforms').querySelectorAll('[data-platforms] > [title]')];
    expect(marks.map((m) => [m.getAttribute('title'), m.classList.contains('opacity-25')])).toEqual(
      [
        ['ChatGPT', false],
        ['Gemini', true],
      ],
    );
  });

  it('goes back to every platform with Clear filters, and leaves the link', async () => {
    query.search = 'platform=chatgpt-web';
    window.history.replaceState(null, '', '/?platform=chatgpt-web');
    await render(false);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-clear-filters]')!.click(),
    );
    expect(shown()).toEqual(['p1', 'p2']);
    expect(cellOf(both, 'Mentions').textContent).toBe('9');
    expect(window.location.search).not.toContain('platform');
  });

  it('lists the platforms the prompts track, with their counts, and keeps the pick in the link', async () => {
    await render(false);
    expect(pageReads.readPromptPlatformFigures).not.toHaveBeenCalled();
    expect(trigger().textContent).toMatch(/^Platform\W*$/);
    await act(async () => trigger().click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
      (el) => el.textContent,
    );
    expect(options).toEqual(['All platforms', 'ChatGPT· 1', 'Gemini· 2']);
    const gemini = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.startsWith('Gemini'),
    )!;
    await act(async () => {
      gemini.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => gemini.click());
    await act(async () => {});
    expect(window.location.search).toContain('platform=gemini-web');
    expect(shown()).toEqual(['p1', 'p2']);
    expect(cellOf(both, 'Mentions').textContent).toBe('6');
    expect(trigger().textContent).toContain('Platform: Gemini');
  });

  it('reads an unknown platform in the link as every platform', async () => {
    query.search = 'platform=nope';
    await render(false);
    expect(pageReads.readPromptPlatformFigures).not.toHaveBeenCalled();
    expect(shown()).toEqual(['p1', 'p2']);
    expect(trigger().textContent).not.toContain('Platform:');
  });
});

describe('the Source column and filter (00751)', () => {
  const other: Prompt = { ...prompt, id: 'p2', text: 'Best espresso beans?' };
  const show = (hidden: string[]) =>
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, other] }],
      visibility: {},
      positions: {},
      tableViews: { mine: { order: ['source', 'positions'], hidden }, brand: null },
    });
  const shown = () =>
    [prompt, other].filter((p) => container.textContent?.includes(p.text)).map((p) => p.id);
  const pick = async (name: string) => {
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-source-filter]')!.click(),
    );
    await act(async () => {});
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
      el.textContent?.startsWith(name),
    )!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => option.click());
    await act(async () => {});
  };

  beforeEach(() => {
    pageReads.readPromptOrigins.mockResolvedValue({
      p1: { source: 'gsc', detail: 'coffee subscription' },
      p2: { source: 'unknown' },
    });
  });

  it('stays hidden, and reads nothing, until someone shows it', async () => {
    show(['source']);
    await render(false);
    expect(container.querySelector('[data-prompt-source]')).toBeNull();
    expect(pageReads.readPromptOrigins).not.toHaveBeenCalled();
  });

  it("names each prompt's source, with what it came from under it", async () => {
    show([]);
    await render(false);
    expect(pageReads.readPromptOrigins).toHaveBeenCalledTimes(1);
    const cell = cellOf(prompt, 'Source');
    expect(cell.textContent).toBe('Google Search Consolecoffee subscription');
    expect(cell.querySelector('[title="coffee subscription"]')?.className).toContain('truncate');
    expect(cellOf(other, 'Source').textContent).toBe('Added directly');
  });

  it('shows a dash when the sources can’t be read', async () => {
    show([]);
    pageReads.readPromptOrigins.mockRejectedValue(new Error('timeout'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(false);
    expect(cellOf(prompt, 'Source').textContent).toBe('—');
    expect(shown()).toEqual(['p1', 'p2']);
  });

  it('lists only the sources the brand has, read as the menu opens, and keeps one’s prompts', async () => {
    show(['source']);
    await render(false);
    await pick('Google Search Console');
    expect(pageReads.readPromptOrigins).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(['p1']);
    expect(container.querySelector('[data-source-filter]')!.textContent).toContain(
      'Source: Google Search Console',
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-clear-filters]')!.click(),
    );
    expect(shown()).toEqual(['p1', 'p2']);
  });
});

describe('the Competitor filter (00766)', () => {
  const other: Prompt = { ...prompt, id: 'p2', text: 'Best espresso beans?' };
  const shown = () =>
    [prompt, other].filter((p) => container.textContent?.includes(p.text)).map((p) => p.id);
  const open = async () => {
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-rival-filter]')!.click(),
    );
    await act(async () => {});
    return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  };
  const pick = async (name: string) => {
    const option = (await open()).find((el) => el.textContent?.startsWith(name))!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => option.click());
    await act(async () => {});
  };

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, other] }],
      visibility: {},
      positions: {},
    });
    pageReads.readRivalLeads.mockResolvedValue([
      { id: 'c1', name: 'Northbound', promptIds: ['p1', 'p2', 'deleted'] },
      { id: 'c2', name: 'Harbor', promptIds: ['p2'] },
    ]);
  });

  it('sits right before More and reads nothing until it opens', async () => {
    await render(false);
    const keys = [...container.querySelectorAll<HTMLElement>('[data-filter-key]')];
    expect(keys.at(-1)!.dataset.filterKey).toBe('rival');
    expect(pageReads.readRivalLeads).not.toHaveBeenCalled();
  });

  it('lists the competitors ahead, with on how many of the prompts shown', async () => {
    await render(false);
    expect((await open()).map((el) => el.textContent)).toEqual(['All', 'Northbound2', 'Harbor1']);
  });

  it('keeps the prompts one is ahead on, says how many, and All or Clear filters undo it', async () => {
    await render(false);
    await pick('Harbor');
    expect(shown()).toEqual(['p2']);
    expect(container.querySelector('[data-rival-filter]')!.textContent).toContain(
      'Competitor: Harbor',
    );
    expect(container.querySelector('[data-rival-ahead]')!.textContent).toBe(
      'Harbor is ahead of you on 1 prompt.',
    );
    await pick('All');
    expect(shown()).toEqual(['p1', 'p2']);
    await pick('Harbor');
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-clear-filters]')!.click(),
    );
    expect(shown()).toEqual(['p1', 'p2']);
  });
});

describe('keyboard and screen readers on Tracked (#3452)', () => {
  const both: Prompt = {
    ...prompt,
    id: 'p1',
    text: 'Best coffee subscription?',
    platforms: ['chatgpt-web', 'gemini-web'],
  };
  const second: Prompt = { ...both, id: 'p2', text: 'Best espresso beans?' };

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      promptSets: [{ prompts: [both, second] }],
      visibility: {},
      positions: {},
      volumes: [volumeOf(both, 400, 42), volumeOf(second, 900, 77)],
      quota: { used: 2, limit: 10, remaining: 8 },
      tableViews: { mine: { order: ['volume', 'competition'], hidden: [] }, brand: null },
    });
  });

  it('names every filter, header, button and mark on the table', async () => {
    await render(false);
    expect(container.querySelector('tbody tr')).not.toBeNull();
    // The Work filter, the platform marks and the Competition bars had no name a screen reader could read.
    expect(unnamedControls(document.body)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
    expect(prohibitedLabels(document.body)).toEqual([]);
    expect(nestedControls(document.body)).toEqual([]);
    const bars = cellOf(both, 'Competition').querySelector('[aria-label="Competition 42 of 100"]');
    expect(bars?.getAttribute('role')).toBe('img');
  });

  it('keeps sortable headers telling their order', async () => {
    await render(false);
    const sortable = [...container.querySelectorAll('thead th[aria-sort]')];
    expect(sortable.length).toBeGreaterThan(0);
    for (const th of sortable) {
      expect(['ascending', 'descending', 'none']).toContain(th.getAttribute('aria-sort'));
      // Each sorts from a real button, reachable with Tab.
      expect(th.querySelector('button')).not.toBeNull();
    }
  });

  it("keeps the stage menu's lines out of its list of options", async () => {
    await render(false);
    const trigger = container.querySelector<HTMLElement>(
      `[role="combobox"][aria-label="${messages.insights.funnel.filter}"]`,
    )!;
    await act(async () => trigger.click());
    const list = document.querySelector('[role="listbox"]')!;
    expect(list.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
    // A listbox holds options only: its separators are drawn for the eye.
    const lines = [...list.querySelectorAll('[role="separator"]')];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.getAttribute('aria-hidden')).toBe('true');
  });

  it("names Add Prompt's pickers and each platform's remove button", async () => {
    await render(false);
    await act(async () => button('Add prompt')!.click());
    const open = dialog()!;
    expect(open).not.toBeNull();
    expect(unnamedControls(open)).toEqual([]);
    const combos = [...open.querySelectorAll('[role="combobox"]')].map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(combos).toEqual(expect.arrayContaining(['Topic', 'Platform & Models']));
    expect(open.querySelector('button[aria-label^="Remove "]')).not.toBeNull();
  });
});

describe('select all prompts matching the filters (owner, 23 Dec 2026)', () => {
  // A full page of 100 rows renders and is ticked several times: about a second here, but
  // past Vitest's 5 s on CI's runners, where it failed main twice (23 Dec 2026).
  const SELECT_ALL_TIMEOUT = 20_000;
  const many: Prompt[] = Array.from({ length: 120 }, (_, i) => ({
    ...prompt,
    id: `p${i + 1}`,
    text: `Coffee question ${i + 1}?`,
  }));
  const strip = () => container.querySelector('[data-slot="select-all-matching"]');

  beforeEach(() => {
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: many }],
      visibility: {},
      positions: {},
    });
    actions.setPromptsActive.mockResolvedValue({ updated: 120 });
  });

  it(
    'offers every matching prompt once the page is ticked, and pauses them all',
    async () => {
      await render(false);
      expect(strip()).toBeNull();
      const head = container.querySelector<HTMLElement>(
        '[aria-label="Select every prompt on this page"]',
      )!;
      await act(async () => head.click());
      expect(strip()!.textContent).toContain('All 100 prompts on this page are selected.');
      await act(async () => button('Select all 120 matching prompts')!.click());
      expect(strip()!.textContent).toContain('All 120 matching prompts are selected.');

      await act(async () => button('Pause')!.click());
      expect(actions.setPromptsActive).toHaveBeenCalledExactlyOnceWith(
        many.map((p) => p.id),
        false,
      );
    },
    SELECT_ALL_TIMEOUT,
  );

  it(
    'clears every matching prompt at once',
    async () => {
      await render(false);
      const head = container.querySelector<HTMLElement>(
        '[aria-label="Select every prompt on this page"]',
      )!;
      await act(async () => head.click());
      await act(async () => button('Select all 120 matching prompts')!.click());
      await act(async () => button('Clear selection')!.click());
      expect(strip()).toBeNull();
      expect(button('Pause')).toBeUndefined();
    },
    SELECT_ALL_TIMEOUT,
  );
});

describe('focus mode (owner, 24 Dec 2026)', () => {
  const focusButton = () =>
    container.querySelector<HTMLButtonElement>('[data-action="prompts.focusMode"]');
  const card = () => container.querySelector<HTMLElement>('[data-tour="positions"]');
  const tabs = () => container.querySelector('nav[aria-label="Prompts pages"]');
  const wide = (matches: boolean) =>
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  beforeEach(() => window.localStorage.removeItem('prompts-table-focus'));
  afterEach(() => window.localStorage.removeItem('prompts-table-focus'));

  it('puts its switch just before the search button, and hides the header and tabs when on', async () => {
    wide(true);
    await render(false);
    const search = container.querySelector('button[aria-label="Search prompts"]')!;
    expect(focusButton()?.getAttribute('aria-label')).toBe('Focus mode');
    expect(focusButton()?.nextElementSibling).toBe(search);
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');

    await act(async () => focusButton()!.click());
    expect(container.querySelector('h1')).toBeNull();
    expect(tabs()!.closest('.hidden')).not.toBeNull();
    expect(card()?.hasAttribute('data-table-focus')).toBe(true);
    // The way back, named and with its key in sight; the date range stays.
    expect(focusButton()?.getAttribute('aria-label')).toBe('Exit focus mode');
    expect(focusButton()?.textContent).toBe('ExitEsc');
    expect(card()!.querySelector('[role="group"][aria-label="Date Range"]')).not.toBeNull();
    expect(window.localStorage.getItem('prompts-table-focus')).toBe('1');

    await act(async () => focusButton()!.click());
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');
    expect(card()?.hasAttribute('data-table-focus')).toBe(false);
    expect(window.localStorage.getItem('prompts-table-focus')).toBeNull();
  });

  it('opens in focus mode once chosen, and Esc leaves it', async () => {
    wide(true);
    window.localStorage.setItem('prompts-table-focus', '1');
    await render(false);
    expect(card()?.hasAttribute('data-table-focus')).toBe(true);

    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(card()?.hasAttribute('data-table-focus')).toBe(false);
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');
  });

  it('leaves the page as it is on a narrow window and on the other tabs', async () => {
    wide(false);
    window.localStorage.setItem('prompts-table-focus', '1');
    await render(false);
    expect(card()?.hasAttribute('data-table-focus')).toBe(false);
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');

    act(() => root.unmount());
    root = createRoot(container);
    wide(true);
    nav.pathname = '/dashboard/prompts/topics';
    await render(false);
    expect(container.querySelector('h1')?.textContent).toBe('Prompts');
    expect(focusButton()).toBeNull();
  });
});

describe('named views (#4238)', () => {
  const paused: Prompt = { ...prompt, id: 'p2', text: 'Espresso at home?', isActive: false };
  const mine = {
    id: 'v1',
    name: 'Paused ones',
    shared: false,
    config: { filters: { status: 'paused', tags: ['spring'] } },
  };
  const shared = { ...mine, id: 'v2', name: 'Weekly meeting', shared: true };
  const rowsShown = () => container.querySelector('[data-slot="table-body"]')?.textContent ?? '';
  const trigger = () => container.querySelector<HTMLButtonElement>('[data-saved-views]')!;
  const press = (el: Element | null | undefined) =>
    act(async () => (el as HTMLButtonElement).click());
  const viewRow = (name: string) =>
    [...document.querySelectorAll('li')].find((li) => li.textContent?.includes(name));
  const type = (input: HTMLInputElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  beforeEach(() => {
    // The dialog's tick boxes measure themselves.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [{ ...prompt, tags: ['summer'] }, paused] }],
      visibility: {},
      positions: {},
    });
    viewActions.getSavedViews.mockResolvedValue({ views: [mine, shared], rivals: {} });
  });

  it('are read when the menu opens; one opens without a tag that is gone, and says so', async () => {
    await render(false);
    expect(viewActions.getSavedViews).not.toHaveBeenCalled();
    expect(trigger().textContent).toBe('Views');
    await press(trigger());
    expect(document.body.textContent).toContain('Everyone on Acme');
    await press(viewRow('Paused ones')!.querySelector('button'));

    expect(trigger().textContent).toBe('Paused ones');
    expect(container.querySelector('[data-view-gone]')?.textContent).toContain(
      'No longer here, so left out: Tags: spring.',
    );
    expect(container.querySelector('[data-view-changed]')).toBeNull();
    expect(viewActions.updateSavedView).not.toHaveBeenCalled();
    expect(rowsShown()).toContain('Espresso at home?');
    expect(rowsShown()).not.toContain('Best coffee subscription?');
  });

  it('says it changed, keeps it as it was until Update, and Undo brings it back', async () => {
    await render(false);
    await press(trigger());
    await press(viewRow('Paused ones')!.querySelector('button'));
    await type(openSearch(container), 'espresso');
    expect(container.querySelector('[data-view-changed]')).not.toBeNull();
    expect(viewActions.updateSavedView).not.toHaveBeenCalled();

    await press(button('Undo'));
    expect(container.querySelector('[data-view-changed]')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('[data-search] input')?.value ?? '').toBe('');

    await type(openSearch(container), 'espresso');
    const config = { filters: { status: 'paused', search: 'espresso' } };
    viewActions.updateSavedView.mockResolvedValue({ ok: true, view: { ...mine, config } });
    await press(button('Update'));
    expect(viewActions.updateSavedView).toHaveBeenCalledExactlyOnceWith('b1', 'v1', { config });
    expect(container.querySelector('[data-view-line]')).toBeNull();
    expect(container.querySelector('[data-view-gone]')).toBeNull();
  });

  it("offers no change to a shared view to someone who can't manage the brand", async () => {
    role.canManage = false;
    await render(false);
    await press(trigger());
    expect(viewRow('Paused ones')!.querySelectorAll('button')).toHaveLength(2);
    expect(viewRow('Weekly meeting')!.querySelectorAll('button')).toHaveLength(1);
    await press(viewRow('Weekly meeting')!.querySelector('button'));
    await type(openSearch(container), 'espresso');
    expect(container.textContent).toContain('View changed');
    expect(button('Update')).toBeUndefined();
    expect(button('Save as new')).toBeDefined();
  });

  it('are saved from the filters picked, with the columns unless unticked', async () => {
    viewActions.createSavedView.mockResolvedValue({
      ok: true,
      view: { ...mine, id: 'v3', name: 'Espresso', config: { filters: { search: 'espresso' } } },
    });
    await render(false);
    expect(container.querySelector('[data-save-view]')).toBeNull();
    await type(openSearch(container), 'espresso');
    await press(container.querySelector('[data-save-view]'));
    expect(document.body.textContent).toContain('Search: espresso');
    await type(document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, 'Espresso');
    await press(document.querySelector('form [role="checkbox"]'));
    await press(document.querySelector('form [type="submit"]'));
    expect(viewActions.createSavedView).toHaveBeenCalledExactlyOnceWith('b1', 'prompts', {
      name: 'Espresso',
      shared: false,
      config: { filters: { search: 'espresso' } },
    });
    expect(trigger().textContent).toBe('Espresso');
  });

  const readyRow = (id: string) => document.querySelector<HTMLElement>(`[data-ready-view="${id}"]`);
  const readyIds = () =>
    [...document.querySelectorAll<HTMLElement>('[data-ready-view]')].map(
      (el) => el.dataset.readyView,
    );
  const menuItem = (name: string) =>
    [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent === name);

  it('has ready ones for everyone, with their counts; one filters the table', async () => {
    viewActions.getSavedViews.mockResolvedValue({ views: [], rivals: {} });
    actions.getPromptsPageData.mockResolvedValue({
      volumes: [],
      quota: null,
      promptSets: [{ prompts: [prompt, { ...paused, isActive: true }] }],
      visibility: {},
      positions: {
        p1: { avg: 1, performance: 'best', delta: null, dots: [] },
        p2: { avg: null, performance: 'missing', delta: null, dots: [] },
      },
    });
    await render(false);
    await press(trigger());
    expect(readyIds()).toEqual(['missing', 'buying', 'late', 'sometimes']);
    expect(readyRow('missing')!.textContent).toBe(
      'Prompts that don’t name youPerformance: Missing1',
    );
    expect(document.querySelector('[data-save-row]')?.textContent).toBe(
      'To save a view of your own, pick a filter first.',
    );
    await press(readyRow('missing'));
    expect(trigger().textContent).toBe('Prompts that don’t name you');
    expect(rowsShown()).toContain('Espresso at home?');
    expect(rowsShown()).not.toContain('Best coffee subscription?');
    expect(viewActions.createSavedView).not.toHaveBeenCalled();
  });

  it('a ready one is taken off the menu for this person, and all come back', async () => {
    await render(false);
    await press(trigger());
    await press(readyRow('late')!.closest('li')!.querySelector('button[aria-haspopup="menu"]'));
    await press(menuItem('Remove from my list'));
    expect(cardActions.hideCard).toHaveBeenCalledExactlyOnceWith('b1', 'prompt-view:late', null);
    expect(readyIds()).toEqual(['missing', 'buying', 'sometimes']);

    await press(document.querySelector('[data-restore-views]'));
    expect(cardActions.showCard).toHaveBeenCalledExactlyOnceWith('b1', 'prompt-view:late');
    expect(readyIds()).toEqual(['missing', 'buying', 'late', 'sometimes']);
    expect(document.querySelector('[data-restore-views]')).toBeNull();
  });

  it('keeps a ready one on the menu when taking it off was not saved', async () => {
    cardActions.hideCard.mockResolvedValueOnce({ ok: false });
    await render(false);
    await press(trigger());
    await press(readyRow('late')!.closest('li')!.querySelector('button[aria-haspopup="menu"]'));
    await press(menuItem('Remove from my list'));
    expect(readyIds()).toEqual(['missing', 'buying', 'late', 'sometimes']);
  });

  it('stays off the menu on the next visit', async () => {
    visibilityReads.readUserBrandState.mockResolvedValueOnce({
      navSeen: {},
      focus: [],
      hidden: { 'prompt-view:missing': null },
    });
    await render(false);
    await press(trigger());
    expect(readyIds()).toEqual(['buying', 'late', 'sometimes']);
    expect(document.querySelector('[data-restore-views]')).not.toBeNull();
  });

  it('saves the filters picked from the menu itself', async () => {
    viewActions.createSavedView.mockResolvedValue({
      ok: true,
      view: { ...mine, id: 'v3', name: 'Espresso', config: { filters: { search: 'espresso' } } },
    });
    await render(false);
    await type(openSearch(container), 'espresso');
    await press(trigger());
    const row = document.querySelector('[data-save-row]')!;
    expect(row.textContent).toContain('Search: espresso');
    await press(row.querySelector('button'));
    await type(document.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, 'Espresso');
    await press(document.querySelector('form [type="submit"]'));
    expect(viewActions.createSavedView).toHaveBeenCalledOnce();
    expect(trigger().textContent).toBe('Espresso');
  });
});
