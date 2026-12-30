import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';

/**
 * Competitors on a read-only workspace (plan not active): Add, Suggest (it
 * asks the AI as its dialog opens) and Delete open the upgrade dialog instead.
 */

const competitorActions = vi.hoisted(() => ({
  getCompetitors: vi.fn(),
  addCompetitor: vi.fn(),
  deleteCompetitor: vi.fn(),
  setCompetitorTypes: vi.fn(),
  getMergedCompetitors: vi.fn(async () => []),
  getCompetitorTimeline: vi.fn(async () => ({ weeks: [], events: [] })),
}));
vi.mock('@/lib/actions/competitor', () => competitorActions);
// The page's reads, sent through /api/visibility/read.
vi.mock('@/lib/visibility-reads', () => {
  const getCompetitorComparison = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    brands: [],
  }));
  return {
    getBrandFilterOptions: vi.fn(async () => ({ regions: [], models: [], platforms: null })),
    getCompetitors: competitorActions.getCompetitors,
    getMergedCompetitors: competitorActions.getMergedCompetitors,
    getCompetitorTimeline: competitorActions.getCompetitorTimeline,
    getCompetitorComparison,
    // 24h, the default, is the Overview's read: here the same comparison.
    getInsightsSections: vi.fn(async (brandId: string, opts: unknown) => ({
      sections: { competitors: await getCompetitorComparison(brandId, opts) },
      failedSections: [],
      trackingWindow: null,
    })),
    getHeadToHeadComparison: vi.fn(),
    getCompetitorGoalTopics: vi.fn(async () => []),
    getHeadToHeadRuns: vi.fn(),
    getCompetitorSentiment: vi.fn(async () => ({ brand: null, competitors: {} })),
  };
});
const suggestCompetitors = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai-brand-setup', () => ({ suggestCompetitors }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({ canUse: () => true, isCloud: true }),
}));
// The type pickers and the type filter as native selects over their items.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    items,
    value,
    onValueChange,
  }: {
    items: { value: string; label: string }[];
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <select value={value} onChange={(e) => onValueChange(e.target.value)}>
      {items.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));
const brand = {
  id: 'b1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: 'https://cdn.example/acme-logo.png',
  domains: [
    { domain: 'acme-shop.com', isPrimary: false },
    { domain: 'acme.com', isPrimary: true },
  ],
};
// The real avatar, inside a probe that shows which logo and domain it was given
// (jsdom never loads an image, so the <img> itself never shows).
vi.mock('@/components/brand-avatar', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/brand-avatar')>();
  return {
    ...real,
    BrandAvatar: (props: Parameters<typeof real.BrandAvatar>[0]) => (
      <span
        data-slot="avatar-probe"
        data-logo={props.logoUrl ?? ''}
        data-domain={props.primaryDomain ?? real.getPrimaryDomain(props.domains) ?? ''}
      >
        <real.BrandAvatar {...props} />
      </span>
    ),
  };
});
// Staff can turn a brand's sentiment off (00622): sentimentEnabled false.
const sentimentSwitch = vi.hoisted(() => ({ on: true }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) =>
    select({
      getActiveBrand: () => brand,
      brands: [{ ...brand, sentimentEnabled: sentimentSwitch.on }],
      activeBrandId: brand.id,
    }),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
// The range control's props, as the page last gave them.
const dateRange = vi.hoisted(() => ({
  props: null as null | { value: string; presets: string[] },
}));
vi.mock('@/components/filters/date-range-filter', () => ({
  DateRangeFilter: (props: { value: string; presets: string[] }) => {
    dateRange.props = props;
    return null;
  },
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children?: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
// What the page keeps between ranges, a fresh one for each render of it.
vi.mock('@/components/brand-visibility/read-cache', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/brand-visibility/read-cache')>();
  return { ...real, pageReadCache: () => real.createReadCache() };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The brand's first run, as useFirstRun reads it; none unless a test sets one.
const firstRun = vi.hoisted(() => ({ run: null as unknown }));
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => firstRun.run }));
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

const { chatPage, chatPanel } = vi.hoisted(() => ({
  chatPage: vi.fn(),
  chatPanel: vi.fn(
    (): {
      available: boolean;
      open: boolean;
      fill: (text: string) => void;
      toggle: () => void;
    } | null => null,
  ),
}));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
  useChatPanel: chatPanel,
}));
const { default: CompetitorsPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

async function render(isLocked: boolean, role: TeamRole = 'manager') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <CompetitorsPage />
          </UpgradeDialogContext.Provider>
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

// The header's buttons, by name: an icon's aria-label (its tooltip repeats
// it), or a word button's text. The empty state below repeats Add and Suggest.
const headerButton = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )!;
const dialog = () => document.querySelector('[role="dialog"]');

beforeEach(() => {
  vi.clearAllMocks();
  sentimentSwitch.on = true;
  fresh.value = { stale: false, paused: false, lastDataAt: null };
  fresh.day = null;
  competitorActions.getCompetitors.mockResolvedValue([
    { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.com', createdAt: '2026-10-01' },
  ]);
  suggestCompetitors.mockResolvedValue({ competitors: [] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Competitors on a read-only workspace', () => {
  it('asks the AI for nothing: Suggest opens the upgrade dialog, not its own', async () => {
    await render(true);
    await act(async () => headerButton('Suggest competitors').click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Suggesting competitors needs a plan');
    expect(suggestCompetitors).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('adds and deletes nothing', async () => {
    await render(true);
    await act(async () => headerButton('Add Competitor').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding competitors needs a plan');
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!;
    await act(async () => remove.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting competitors needs a plan');
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(dialog()).toBeNull();
    expect(competitorActions.deleteCompetitor).not.toHaveBeenCalled();
  });

  it('opens Suggest, which asks the AI, on an active plan', async () => {
    await render(false);
    await act(async () => headerButton('Suggest competitors').click());
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    expect(suggestCompetitors).toHaveBeenCalledTimes(1);
  });
});

// Competitor types (00542): a label on each card, a filter and groups once
// any competitor has one, and Set type for admins and managers.
describe('Competitor types', () => {
  const typed = [
    { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.com', type: 'direct' },
    { id: 'c2', brandId: 'b1', name: 'Sky Air', domain: 'sky.example', type: 'Airline' },
    { id: 'c3', brandId: 'b1', name: 'Plain Co', domain: '', type: null },
  ];
  const cardNames = () =>
    [...container.querySelectorAll('.group span.text-sm.font-medium')].map((el) => el.textContent);
  /** The select whose options include this label (the filter, or a type picker). */
  const selectWith = (label: string, root: ParentNode = container) =>
    [...root.querySelectorAll('select')].find((el) =>
      [...el.options].some((o) => o.textContent === label),
    )!;
  const choose = async (select: HTMLSelectElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(
        select,
        value,
      );
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };
  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('labels each card with its type, and filters and groups the list by type', async () => {
    competitorActions.getCompetitors.mockResolvedValue(typed);
    await render(false);
    expect(container.textContent).toContain('Direct competitor');
    expect(container.textContent).toContain('Airline');
    expect(cardNames()).toEqual(['Rival', 'Sky Air', 'Plain Co']);

    const filter = selectWith('All types');
    // Only the types the brand's competitors have, and No type for the rest.
    expect([...filter.options].map((o) => o.textContent)).toEqual([
      'All types',
      'Direct competitor',
      'Airline',
      'No type',
    ]);
    await choose(filter, 'Airline');
    expect(cardNames()).toEqual(['Sky Air']);
    await choose(filter, 'none');
    expect(cardNames()).toEqual(['Plain Co']);
    await choose(filter, ' all');
    expect(cardNames()).toEqual(['Rival', 'Sky Air', 'Plain Co']);

    await act(async () => headerButton('Group by type').click());
    expect(headerButton('Group by type').getAttribute('aria-pressed')).toBe('true');
    const groups = [...container.querySelectorAll('section[aria-label]')].map((el) => [
      el.getAttribute('aria-label'),
      [...el.querySelectorAll('.group span.text-sm.font-medium')].map((c) => c.textContent),
    ]);
    expect(groups).toEqual([
      ['Direct competitor', ['Rival']],
      ['Airline', ['Sky Air']],
      ['No type', ['Plain Co']],
    ]);
  });

  it('shows the list as before to a brand that never set a type', async () => {
    await render(false);
    expect(container.querySelector('select')).toBeNull();
    expect(headerButton('Group by type')).toBeUndefined();
    expect(cardNames()).toEqual(['Rival']);
  });

  it("sets a competitor's type from its card, and shows it", async () => {
    competitorActions.getCompetitors.mockResolvedValue(typed);
    competitorActions.setCompetitorTypes.mockResolvedValue([{ ...typed[2], type: 'Airline' }]);
    await render(false);
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Set type for Plain Co"]',
    )!;
    await act(async () => button.click());
    expect(dialog()?.textContent).toContain('Type of Plain Co');
    // The brand's own label is offered beside the generic types.
    const picker = selectWith('New type…', dialog()!);
    expect([...picker.options].map((o) => o.textContent)).toEqual([
      'No type',
      'Direct competitor',
      'Marketplace / aggregator',
      'Publisher / review site',
      'Other',
      'Airline',
      'New type…',
    ]);
    await choose(picker, 'Airline');
    const save = [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    await act(async () => save.click());
    expect(competitorActions.setCompetitorTypes).toHaveBeenCalledWith('b1', ['c3'], 'Airline');
    expect(dialog()).toBeNull();
    await choose(selectWith('All types'), 'Airline');
    expect(cardNames()).toEqual(['Sky Air', 'Plain Co']);
  });

  it('adds a competitor with a new type typed in', async () => {
    competitorActions.addCompetitor.mockResolvedValue({ id: 'c9' });
    await render(false);
    await act(async () => headerButton('Add Competitor').click());
    await type(dialog()!.querySelector<HTMLInputElement>('#comp-name')!, 'Blue Ferry');
    await choose(selectWith('New type…', dialog()!), ' new');
    const typed = dialog()!.querySelector<HTMLInputElement>('input[placeholder="e.g. Reseller"]')!;
    await type(typed, 'Ferry line');
    const add = [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Add')!;
    await act(async () => add.click());
    expect(competitorActions.addCompetitor).toHaveBeenCalledWith('b1', {
      name: 'Blue Ferry',
      domain: '',
      type: 'Ferry line',
    });
  });

  it('opens the upgrade dialog for Set type on a read-only workspace', async () => {
    await render(true);
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Set type for Rival"]',
    )!;
    await act(async () => button.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Setting competitor types needs a plan');
    expect(dialog()).toBeNull();
    expect(competitorActions.setCompetitorTypes).not.toHaveBeenCalled();
  });

  it.each(['analyst', 'agency_partner'] as const)('gives an %s no Set type', async (role) => {
    competitorActions.getCompetitors.mockResolvedValue(typed);
    await render(false, role);
    expect(container.textContent).toContain('Airline');
    expect(container.querySelector('button[aria-label^="Set type for"]')).toBeNull();
  });
});

describe('Competitors for a member who is not an admin or a manager', () => {
  it.each(['analyst', 'agency_partner'] as const)(
    'shows an %s the competitors without Add, Suggest or Delete',
    async (role) => {
      await render(false, role);
      expect(container.textContent).toContain('Rival');
      expect(headerButton('Add Competitor')).toBeUndefined();
      expect(headerButton('Suggest competitors')).toBeUndefined();
      expect(container.querySelector('button[aria-label="Delete"]')).toBeNull();
    },
  );
});

describe("?add=1, the link in the trial's day-3 e-mail", () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('opens the Add dialog once for a manager and drops the parameter', async () => {
    window.history.replaceState(null, '', '/?add=1&preset=7d');
    await render(false);
    expect(dialog()?.textContent).toContain('Add Competitor');
    expect(window.location.search).not.toContain('add=');
  });

  it('opens nothing for someone who may only read', async () => {
    window.history.replaceState(null, '', '/?add=1');
    await render(false, 'analyst');
    expect(dialog()).toBeNull();
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('sends its period, the competitors by id with their domains, and the one open', async () => {
    window.history.replaceState(null, '', '/?competitor=c1&preset=7d');
    await render(false);
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'Competitors',
      dateRange: { from: '7d', to: null, label: 'Last 7 days' },
      view: {
        rows: [{ ref: 'c1', label: 'Rival (rival.com)' }],
        total: 1,
        // Its id is the URL's (?competitor=); its name comes with it.
        open: { ref: 'c1', label: 'Rival' },
      },
    });
  });

  it('sends no rows while it reads, and nothing open until one is picked', async () => {
    competitorActions.getCompetitors.mockReturnValue(new Promise(() => {}));
    await render(false);
    expect(chatPage.mock.lastCall![0].view).toEqual({});
  });
});

describe('the prompt set under each card’s score (UX audit CP-03)', () => {
  it('names the prompts the count is out of, and the picker’s range', async () => {
    const tracking = await import('@/lib/visibility-reads');
    const entry = (name: string, isOwnBrand: boolean, competitorId?: string) => ({
      name,
      isOwnBrand,
      competitorId,
      avgVisibilityScore: 0,
      visibilityRate: 0,
      visiblePrompts: 12,
      promptCount: 227,
      change: null,
      score: 37.4,
      scoreChange: null,
      mentionAnswers: 40,
      citationAnswers: 5,
      positionFactor: 0.5,
      totalMentions: 60,
      totalCitations: 5,
      resultCount: 300,
    });
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      brands: [entry('Acme', true), entry('Rival', false, 'c1')],
      providerRows: [],
    });
    window.history.replaceState(null, '', '/?preset=30d');
    await render(false);
    const count = [...container.querySelectorAll<HTMLElement>('[title]')].find(
      (el) => el.textContent === '12/227 prompts',
    );
    expect(count?.title).toBe('227 prompts with answers in the last 30 days');
    window.history.replaceState(null, '', '/');
  });
});

describe('the grid by Visibility score, You in its place (UX audit CP-06)', () => {
  it('ranks the cards highest first with You among them, and leaves a low sample unranked', async () => {
    const tracking = await import('@/lib/visibility-reads');
    competitorActions.getCompetitors.mockResolvedValue([
      { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.com', type: null },
      { id: 'c2', brandId: 'b1', name: 'Bigger', domain: 'big.example', type: null },
      { id: 'c3', brandId: 'b1', name: 'Tiny', domain: 'tiny.example', type: null },
    ]);
    const entry = (name: string, isOwnBrand: boolean, score: number, visiblePrompts = 20) => ({
      name,
      isOwnBrand,
      avgVisibilityScore: 0,
      visibilityRate: 0,
      visiblePrompts,
      promptCount: 100,
      change: null,
      score,
      scoreChange: null,
      mentionAnswers: 10,
      citationAnswers: 1,
      positionFactor: 0.5,
      totalMentions: 10,
      totalCitations: 1,
      resultCount: 100,
    });
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      brands: [
        entry('Acme', true, 40),
        entry('Rival', false, 30),
        entry('Bigger', false, 55),
        entry('Tiny', false, 80, 2),
      ],
      providerRows: [],
    });
    await render(false);
    const grid = container.querySelector('[data-slot="you-card"]')!.parentElement!;
    const rows = [...grid.children].map((card) => [
      card.querySelector('[data-slot="grid-rank"]')?.textContent,
      card.querySelector('span.text-sm.font-medium')?.textContent,
      !!card.querySelector('[data-slot="low-sample"]'),
    ]);
    expect(rows).toEqual([
      ['#1', 'Bigger', false],
      ['#2', 'Acme', false],
      ['#3', 'Rival', false],
      ['', 'Tiny', true],
    ]);
    expect(grid.querySelector('[data-slot="you-card"]')!.textContent).toContain('You');
  });
});

describe('the brand’s first run under way', () => {
  beforeEach(() => {
    // The competitor's timeline chart sizes itself; jsdom has no ResizeObserver.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    firstRun.run = null;
    window.history.replaceState(null, '', '/');
  });

  it('says the answers are arriving, with how many are in, not to run a tracking check', async () => {
    firstRun.run = {
      brandId: 'b1',
      queued: false,
      progress: { current: 16, total: 300 },
      left: { minutes: 6 },
    };
    window.history.replaceState(null, '', '/?competitor=c1');
    await render(false);
    expect(container.textContent).toContain(
      'Your first answers are arriving (16 of 300) · ~6 min. This fills in when tracking finishes.',
    );
    expect(container.textContent).not.toContain('Run a tracking check from Visibility');
  });

  it('says nothing of it once no first run goes on', async () => {
    window.history.replaceState(null, '', '/?competitor=c1');
    await render(false);
    expect(container.textContent).not.toContain('Your first answers are arriving');
    expect(container.textContent).toContain('Run a tracking check from Visibility');
  });
});

describe('the head-to-head over the picker’s days (UX audit CP-02, CP-08)', () => {
  beforeEach(() => {
    // The competitor's timeline chart sizes itself; jsdom has no ResizeObserver.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  const h2hCall = async () => {
    const tracking = await import('@/lib/visibility-reads');
    // The open competitor's read (the goal rival's has its own).
    return vi
      .mocked(tracking.getHeadToHeadComparison)
      .mock.calls.filter((call) => call[1] === 'c1')
      .at(-1);
  };

  it('reads the open competitor over the same days as the cards', async () => {
    window.history.replaceState(null, '', '/?competitor=c1&preset=7d');
    await render(false);
    const call = (await h2hCall())!;
    expect(call.slice(0, 2)).toEqual(['b1', 'c1']);
    // Seven UTC days, today included, as the cards' window.
    const { dayFrom, dayTo } = call[2]!;
    expect((Date.parse(dayTo!) - Date.parse(dayFrom!)) / 86_400_000).toBe(6);
  });

  it('reads all time with All', async () => {
    window.history.replaceState(null, '', '/?competitor=c1&preset=all');
    await render(false);
    expect(await h2hCall()).toEqual(['b1', 'c1', {}]);
  });
});

describe('the Prompt-by-Prompt list (UX audit CP-11, CP-12)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  const noParts = {
    answers: 0,
    mentionAnswers: 0,
    citationAnswers: 0,
    invPosition: 0,
    positionCount: 0,
  };
  const group = (promptId: string, promptText: string) => ({
    promptId,
    promptText,
    platform: 'ChatGPT',
    rawPlatform: 'chatgpt',
    modelUsed: '',
    rawModelUsed: null,
    runs: 12,
    brandScore: 20,
    competitorScore: 60,
    diff: -40,
    latestAt: '2026-11-19T10:00:00Z',
    parts: { brand: noParts, competitor: noParts },
  });

  it('puts the date range under the header, and searches the prompts, naming case repeats', async () => {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getHeadToHeadComparison).mockResolvedValue({
      groups: [
        group('p1', 'Best CRM for startups'),
        group('p2', 'best crm for startups'),
        group('p3', 'CRM pricing'),
      ],
      platformRows: [],
      brandAvg: 0,
      competitorAvg: 0,
      gaps: [],
      strengths: [],
    } as never);
    window.history.replaceState(null, '', '/?competitor=c1');
    await render(false);
    // The range has its own row, not the header's (CP-11).
    expect(container.querySelector('[data-slot="competitors-filters"]')).not.toBeNull();
    // The Visibility link is as tall as the range buttons, on the row's bottom edge: centred on them, under the label.
    const filters = container.querySelector('[data-slot="competitors-filters"]')!;
    expect(filters.className).toContain('items-end');
    expect(
      filters.querySelector('[data-action="competitors.openVisibility"]')!.className,
    ).toContain('h-8');
    expect(container.querySelector('[data-slot="prompt-list-count"]')!.textContent).toBe(
      '3 of 3 prompts',
    );
    expect(container.querySelector('[data-slot="prompt-case-repeats"]')!.textContent).toContain(
      '1 prompt repeats another but for letter case',
    );
    const search = container.querySelector<HTMLInputElement>(
      '[data-action="competitors.searchPrompts"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        search,
        'pricing',
      );
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('[data-slot="prompt-list-count"]')!.textContent).toBe(
      '1 of 1 prompt',
    );
  });
});

describe('the competitor card (UX audit CP-10)', () => {
  it('shows Selected as its border only, and its buttons over its corner', async () => {
    // The competitor's timeline chart sizes itself; jsdom has no ResizeObserver.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    window.history.replaceState(null, '', '/?competitor=c1');
    await render(false);
    const card = container.querySelector('.group')!;
    // "Selected" is for screen readers only: the name keeps its width.
    expect(card.querySelector('.sr-only')?.textContent).toBe('Selected');
    expect(card.className).toContain('border-primary');
    // The buttons sit over the card's corner, not beside the name.
    const actions = card.querySelector('[data-slot="card-actions"]')!;
    expect(actions.className).toContain('absolute');
    expect(actions.querySelector('button[aria-label="Set type for Rival"]')).not.toBeNull();
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  });
});

describe('a gap’s next steps (UX audit CP-09)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    chatPanel.mockReset().mockReturnValue(null);
    window.history.replaceState(null, '', '/');
  });

  const noParts = {
    answers: 0,
    mentionAnswers: 0,
    citationAnswers: 0,
    invPosition: 0,
    positionCount: 0,
  };
  const gap = (platform: string) => ({
    promptId: 'p1',
    promptText: 'Best CRM for startups',
    platform,
    rawPlatform: platform.toLowerCase(),
    modelUsed: '',
    rawModelUsed: null,
    runs: 12,
    brandScore: 20,
    competitorScore: 60,
    diff: -40,
    latestAt: '2026-11-19T10:00:00Z',
    parts: { brand: noParts, competitor: noParts },
  });

  async function openGaps(brandAvg = 0, competitorAvg = 0) {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getHeadToHeadComparison).mockResolvedValue({
      groups: [gap('ChatGPT'), gap('Gemini')],
      platformRows: [],
      brandAvg,
      competitorAvg,
      gaps: [gap('ChatGPT'), gap('Gemini')],
      strengths: [],
    } as never);
    window.history.replaceState(null, '', '/?competitor=c1');
    await render(false);
  }

  it('offers Create action and Ask Chat on each gap, which write the gap in Chat’s box', async () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.mockReturnValue({ available: true, open: false, fill, toggle });
    await openGaps();
    const create = container.querySelector<HTMLButtonElement>(
      '[data-action="competitors.gapCreateAction"]',
    )!;
    expect(create.textContent).toBe('Create action');
    await act(async () => create.click());
    expect(fill).toHaveBeenLastCalledWith(
      expect.stringContaining('Send this gap to the Action Center'),
    );
    expect(fill.mock.lastCall![0]).toContain('“Best CRM for startups”');
    expect(fill.mock.lastCall![0]).toContain('platforms: ChatGPT, Gemini');
    // "Opens Chat…": the closed panel opens with the gap in its box.
    expect(toggle).toHaveBeenCalledTimes(1);
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-action="competitors.gapAskChat"]')!.click(),
    );
    expect(fill.mock.lastCall![0]).toMatch(/^Why does Rival score \d+ and we score \d+/);
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  it('leaves an open panel open', async () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.mockReturnValue({ available: true, open: true, fill, toggle });
    await openGaps();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-action="competitors.gapAskChat"]')!.click(),
    );
    expect(fill).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled();
  });

  it('says who leads by how much, and names the tabs by who wins', async () => {
    await openGaps(40, 45.3);
    expect(container.textContent).toContain('You trail by5.3');
    expect(container.textContent).toContain('Where Rival wins (2)');
    expect(container.textContent).toContain('Where you win (0)');
  });

  it('says You lead by from the other side', async () => {
    await openGaps(45.3, 40);
    expect(container.textContent).toContain('You lead by5.3');
  });

  it('says Level on the same score', async () => {
    await openGaps();
    expect(container.textContent).toContain('Level0');
  });

  it('shows neither where Chat’s panel isn’t', async () => {
    await openGaps();
    expect(container.textContent).toContain('Best CRM for startups');
    expect(container.querySelector('[data-action="competitors.gapCreateAction"]')).toBeNull();
  });
});

describe('the header’s buttons (the redesign’s header)', () => {
  const hoverName = async (el: HTMLElement) => {
    const span = el.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
    await act(async () => {
      span.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      span.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      span.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    const name = document.querySelector('[data-slot="tooltip-content"]')?.textContent;
    await act(async () => {
      span.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      span.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    return name;
  };

  it('puts Suggest with its icon and name, as Ask Chat, and Add at the date range row’s right', async () => {
    await render(false);
    const actions = container.querySelector('[data-slot="competitors-actions"]')!;
    // Beside the date range, not in the title's row.
    expect(
      actions.parentElement!.contains(container.querySelector('[data-slot="competitors-filters"]')),
    ).toBe(true);
    expect(container.querySelector('h1')!.parentElement!.contains(actions)).toBe(false);
    // Wrapped under it by a long name, still at the right.
    expect(actions.className).toContain('ms-auto');
    const [suggest, add] = [...actions.querySelectorAll<HTMLButtonElement>('button')];
    // Named on the button, not only on hover: outlined, with its icon, as Ask Chat.
    expect(suggest.textContent).toBe('Suggest competitors');
    expect(suggest.querySelector('svg')).not.toBeNull();
    expect(suggest.className).toContain('border-border');
    expect(suggest.closest('[data-slot="header-icon-action"]')).toBeNull();
    // "Add" on the button, its full name for screen readers.
    expect(add.textContent).toBe('Add');
    expect(add.getAttribute('aria-label')).toBe('Add Competitor');
    await act(async () => add.click());
    expect(dialog()?.textContent).toContain('Add Competitor');
  });

  it('makes Merge and Export CSV in Tracked Competitors icons named on hover', async () => {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
    competitorActions.getCompetitors.mockResolvedValue([
      { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.com', createdAt: '2026-10-01' },
      { id: 'c2', brandId: 'b1', name: 'Other', domain: 'other.com', createdAt: '2026-10-01' },
    ]);
    await render(false);
    const merge = headerButton('Merge duplicate competitors (e.g. two domains of one brand)');
    const exportCsv = headerButton('Export CSV');
    for (const icon of [merge, exportCsv]) {
      expect(icon.textContent).toBe('');
      expect(icon.closest('[data-slot="header-icon-action"]')).not.toBeNull();
    }
    expect(await hoverName(merge)).toBe(
      'Merge duplicate competitors (e.g. two domains of one brand)',
    );
    // With nothing compared yet it waits, still named on hover.
    expect(exportCsv.disabled).toBe(true);
    expect(await hoverName(exportCsv)).toBe('Export CSV');
    await act(async () => merge.click());
    expect(dialog()).not.toBeNull();
  });
});

describe('the competitor card’s name and score', () => {
  it('holds each card’s place while the scores load, and says "No data" only once they came back empty', async () => {
    const tracking = await import('@/lib/visibility-reads');
    let answer!: (value: unknown) => void;
    vi.mocked(tracking.getCompetitorComparison).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)) as never,
    );
    await render(false);
    expect(container.querySelector('[data-slot="competitor-grid-loading"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="card-score"]')).toBeNull();
    expect(container.textContent).not.toContain('No data');

    await act(async () => answer({ brands: [], providerRows: [] }));
    expect(container.querySelector('[data-slot="competitor-grid-loading"]')).toBeNull();
    expect(container.querySelector('[data-slot="card-score"]')!.textContent).toBe('No data');
  });

  it('end a long name and domain in an ellipsis, with the full text on hover, and never shrink the score', async () => {
    const tracking = await import('@/lib/visibility-reads');
    const name = 'An Extraordinarily Long Competitor Name That Never Ends';
    const domain = 'an-extraordinarily-long-competitor-domain.example.com';
    competitorActions.getCompetitors.mockResolvedValue([
      { id: 'c1', brandId: 'b1', name, domain, createdAt: '2026-10-01' },
    ]);
    const entry = (entryName: string, isOwnBrand: boolean) => ({
      name: entryName,
      isOwnBrand,
      avgVisibilityScore: 0,
      visibilityRate: 0,
      visiblePrompts: 228,
      promptCount: 233,
      change: null,
      score: 44.1,
      scoreChange: null,
      mentionAnswers: 40,
      citationAnswers: 5,
      positionFactor: 0.5,
      totalMentions: 60,
      totalCitations: 5,
      resultCount: 300,
    });
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      brands: [entry('Acme', true), entry(name, false)],
      providerRows: [],
    });
    await render(false);
    const card = [...container.querySelectorAll<HTMLElement>('.group')].find((el) =>
      el.textContent?.includes(name),
    )!;
    expect(card.className).toContain('min-w-0');
    const nameEl = card.querySelector<HTMLElement>('[data-slot="card-name"]')!;
    const domainEl = card.querySelector<HTMLElement>('[data-slot="card-domain"]')!;
    for (const [el, text] of [
      [nameEl, name],
      [domainEl, domain],
    ] as const) {
      expect(el.className).toContain('truncate');
      expect(el.className).toContain('min-w-0');
      expect(el.title).toBe(text);
    }
    const score = card.querySelector<HTMLElement>('[data-slot="card-score"]')!;
    expect(score.className).toContain('shrink-0');
    expect(score.className).toContain('whitespace-nowrap');
    expect(score.textContent).toContain('228/233 prompts');
    // The brand's own card too.
    const you = container.querySelector<HTMLElement>('[data-slot="you-card"]')!;
    expect(you.querySelector('[data-slot="card-name"]')!.className).toContain('truncate');
    expect(you.querySelector<HTMLElement>('[data-slot="card-name"]')!.title).toBe('Acme');
    expect(you.querySelector('[data-slot="card-score"]')!.className).toContain('shrink-0');
    // As many columns as fit at 20rem by the grid's own width, never by the
    // window's, and the change under the domain rather than over the score
    // (owner, 24 Dec 2026).
    const grid = container.querySelector<HTMLElement>('[data-slot="competitor-grid"]')!;
    expect(grid.className).toContain('grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))]');
    expect(grid.className).not.toMatch(/\b(sm|lg):grid-cols/);
    expect(you.querySelector('[data-slot="card-domain"]')!.parentElement!.className).toContain(
      'flex-wrap',
    );
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
  });
});

// The owner's mockup (30 Nov 2026): with many competitors the grid folds to
// its first 12, and a pick brings the head-to-head under it into view.
describe('the folded grid, and the head-to-head brought into view on a pick', () => {
  const rivals = Array.from({ length: 19 }, (_, i) => ({
    id: `c${i + 1}`,
    brandId: 'b1',
    name: `Rival ${i + 1}`,
    domain: `rival${i + 1}.example`,
    type: null,
  }));
  const entry = (name: string, isOwnBrand: boolean, score: number) => ({
    name,
    isOwnBrand,
    avgVisibilityScore: 0,
    visibilityRate: 0,
    visiblePrompts: 20,
    promptCount: 233,
    change: null,
    score,
    scoreChange: null,
    mentionAnswers: 10,
    citationAnswers: 1,
    positionFactor: 0.5,
    totalMentions: 10,
    totalCitations: 1,
    resultCount: 100,
  });
  const scrollIntoView = vi.fn();
  const withScores = async (own: number) => {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      brands: [entry('Acme', true, own), ...rivals.map((r, i) => entry(r.name, false, 90 - i))],
      providerRows: [],
    });
  };
  const cards = () => [...container.querySelectorAll<HTMLElement>('.group')];
  const cardOf = (name: string) =>
    cards().find((el) => el.querySelector('[data-slot="card-name"]')?.textContent === name)!;
  const toggle = () =>
    container.querySelector<HTMLButtonElement>('[data-action="competitors.showMore"]');
  const heading = () => container.querySelector<HTMLElement>('h2[tabindex="-1"]');

  beforeEach(() => {
    competitorActions.getCompetitors.mockResolvedValue(rivals);
    // The competitor's timeline chart sizes itself; jsdom has no ResizeObserver
    // and no scrollIntoView.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    window.history.replaceState(null, '', '/');
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
  });

  it('shows the first 12 and You, and Show 7 more reveals all 19', async () => {
    await withScores(85);
    await render(false);
    expect(cards()).toHaveLength(12);
    expect(cards().at(-1)!.textContent).toContain('Rival 12');
    expect(container.querySelector('[data-slot="you-card"]')).not.toBeNull();
    expect(toggle()!.textContent).toBe('Show 7 more');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('false');

    await act(async () => toggle()!.click());
    expect(cards()).toHaveLength(19);
    expect(toggle()!.textContent).toBe('Show fewer');
    expect(toggle()!.getAttribute('aria-expanded')).toBe('true');

    await act(async () => toggle()!.click());
    expect(cards()).toHaveLength(12);
  });

  it('always shows your own brand, even ranked below the first 12', async () => {
    await withScores(1);
    await render(false);
    expect(cards()).toHaveLength(12);
    const grid = container.querySelector('[data-slot="you-card"]')!.parentElement!;
    expect(grid.lastElementChild!.getAttribute('data-slot')).toBe('you-card');
    expect(toggle()!.textContent).toBe('Show 7 more');
  });

  it('lights your card when the pointer comes onto it', async () => {
    await withScores(85);
    await render(false);
    const you = container.querySelector<HTMLElement>('[data-slot="you-card"]')!;
    expect(you.classList).toContain('brand-shine');
    await act(async () => you.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(you.getAttribute('data-brand-shine')).toBe('play');
  });

  it('keeps the open competitor in view when it is folded away, without scrolling to it', async () => {
    await withScores(85);
    window.history.replaceState(null, '', '/?competitor=c19');
    await render(false);
    expect(cards()).toHaveLength(13);
    expect(cardOf('Rival 19').className).toContain('border-primary');
    expect(toggle()!.textContent).toBe('Show 6 more');
    // Opened from the address: the page stays where it is.
    expect(heading()).not.toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(heading());
  });

  const atComparison =
    '/?competitor=c19&preset=custom&from=2026-12-22&to=2026-12-24&view=comparison';

  it('opens at the comparison once it is read, on the link’s days, and drops the parameter', async () => {
    const tracking = await import('@/lib/visibility-reads');
    await withScores(85);
    let ready: (value: unknown) => void = () => {};
    const read = vi.mocked(tracking.getCompetitorComparison);
    const comparison = await read('b1', { days: {} } as never);
    read.mockReturnValue(new Promise((resolve) => (ready = resolve)) as never);
    window.history.replaceState(null, '', atComparison);
    await render(false);
    // Still reading what is above it: nothing scrolls yet.
    expect(scrollIntoView).not.toHaveBeenCalled();
    await act(async () => ready(comparison));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(heading());
    expect(heading()!.textContent).toContain('Rival 19');
    expect(read.mock.lastCall![1]).toMatchObject({
      days: { dayFrom: '2026-12-22', dayTo: '2026-12-24' },
    });
    expect(window.location.search).toBe(
      '?competitor=c19&preset=custom&from=2026-12-22&to=2026-12-24',
    );
  });

  it('stays where the person is when they scroll before the comparison is read', async () => {
    const tracking = await import('@/lib/visibility-reads');
    await withScores(85);
    let ready: (value: unknown) => void = () => {};
    const read = vi.mocked(tracking.getCompetitorComparison);
    const comparison = await read('b1', { days: {} } as never);
    read.mockReturnValue(new Promise((resolve) => (ready = resolve)) as never);
    window.history.replaceState(null, '', atComparison);
    await render(false);
    await act(async () => void window.dispatchEvent(new Event('wheel')));
    await act(async () => ready(comparison));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(heading()).not.toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls the head-to-head’s heading to the top on a click, and moves focus there', async () => {
    await withScores(85);
    await render(false);
    await act(async () => cardOf('Rival 3').click());
    expect(cardOf('Rival 3').getAttribute('aria-pressed')).toBe('true');
    expect(heading()!.textContent).toContain('Rival 3');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
    expect(scrollIntoView.mock.contexts[0]).toBe(heading());
    expect(document.activeElement).toBe(heading());
    // A second click closes it: nothing to scroll to.
    await act(async () => cardOf('Rival 3').click());
    expect(heading()).toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('picks with Enter on a focused card, and jumps without motion when asked for less', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    await withScores(85);
    await render(false);
    const card = cardOf('Rival 5');
    expect(card.tabIndex).toBe(0);
    await act(async () => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(heading()!.textContent).toContain('Rival 5');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: 'auto', block: 'start' });
    expect(document.activeElement).toBe(heading());
  });

  it('leaves the card alone when Enter is pressed on its own buttons', async () => {
    await withScores(85);
    await render(false);
    const setType = cardOf('Rival 2').querySelector<HTMLButtonElement>(
      'button[aria-label="Set type for Rival 2"]',
    )!;
    await act(async () => {
      setType.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(heading()).toBeNull();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

// The owner's mockup (1 Dec 2026): your next goal and the Road to #1 above the
// grid, and your own card with its logo, from data the page already reads.
describe('your next goal, the Road to #1 and your own card', () => {
  const rivals = [
    { id: 'c1', brandId: 'b1', name: 'Profound', domain: 'tryprofound.com', type: null },
    { id: 'c2', brandId: 'b1', name: 'Ahrefs', domain: 'ahrefs.com', type: null },
    { id: 'c3', brandId: 'b1', name: 'Peec AI', domain: 'peec.ai', type: null },
    { id: 'c4', brandId: 'b1', name: 'GetCito', domain: 'getcito.com', type: null },
  ];
  const entry = (
    name: string,
    isOwnBrand: boolean,
    score: number,
    scoreChange: number | null,
    competitorId?: string,
  ) => ({
    name,
    isOwnBrand,
    competitorId,
    avgVisibilityScore: 0,
    visibilityRate: 0,
    visiblePrompts: 200,
    promptCount: 233,
    change: null,
    score,
    scoreChange,
    mentionAnswers: 10,
    citationAnswers: 1,
    positionFactor: 0.5,
    totalMentions: 10,
    totalCitations: 1,
    resultCount: 100,
  });
  // Acme ranks #4 at 28.2: Peec AI (#3) 3.4 ahead, Ahrefs 3.5, Profound 15.9;
  // GetCito was ahead of Acme the period before (32.3 to 28.1).
  const comparison = {
    brands: [
      entry('Acme', true, 28.2, 0.1),
      entry('Profound', false, 44.1, 1, 'c1'),
      entry('Ahrefs', false, 31.7, 0, 'c2'),
      entry('Peec AI', false, 31.6, 2, 'c3'),
      entry('GetCito', false, 22.3, -10, 'c4'),
    ],
    providerRows: [
      { provider: 'ChatGPT', Acme: 24, Profound: 50, Ahrefs: 30, 'Peec AI': 38, GetCito: 10 },
      { provider: 'Gemini', Acme: 30, Profound: 40, Ahrefs: 30, 'Peec AI': 31, GetCito: 5 },
    ],
  };
  const parts = (answers: number, mentionAnswers: number) => ({
    answers,
    mentionAnswers,
    citationAnswers: 0,
    invPosition: mentionAnswers,
    positionCount: mentionAnswers,
  });
  const group = (promptId: string, topic: string, you: number, them: number) => ({
    promptId,
    promptText: `Prompt ${promptId}`,
    promptCategory: topic,
    platform: 'ChatGPT',
    rawPlatform: 'chatgpt',
    modelUsed: '',
    rawModelUsed: null,
    runs: 12,
    brandScore: 0,
    competitorScore: 0,
    diff: 0,
    latestAt: '2026-11-30T10:00:00Z',
    parts: { brand: parts(12, you), competitor: parts(12, them) },
  });
  const h2h = {
    groups: [group('p1', 'AI rank tracking', 2, 10), group('p2', 'AI citations', 4, 6)],
    platformRows: [],
    brandAvg: 0,
    competitorAvg: 0,
    gaps: [],
    strengths: [],
  };
  const topics = [
    { topic: 'AI rank tracking', you: 10, them: 40, diff: -30 },
    { topic: 'AI citations', you: 20, them: 30, diff: -10 },
  ];
  const scrollIntoView = vi.fn();
  const slot = (name: string) => container.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  const pickRange = (preset: string) =>
    act(async () =>
      (dateRange.props as unknown as { onChange: (next: string) => void }).onChange(preset),
    );
  const action = (name: string) =>
    container.querySelector<HTMLButtonElement>(`[data-action="competitors.${name}"]`);
  const cardOf = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('.group')].find(
      (el) => el.querySelector('[data-slot="card-name"]')?.textContent === name,
    )!;

  beforeEach(async () => {
    const tracking = await import('@/lib/visibility-reads');
    competitorActions.getCompetitors.mockResolvedValue(rivals);
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue(comparison);
    vi.mocked(tracking.getHeadToHeadComparison).mockResolvedValue(h2h as never);
    vi.mocked(tracking.getCompetitorGoalTopics).mockResolvedValue(topics);
    // Over 30 days: "this month".
    window.history.replaceState(null, '', '/?preset=30d');
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      value: scrollIntoView,
      configurable: true,
      writable: true,
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    chatPanel.mockReset().mockReturnValue(null);
    window.history.replaceState(null, '', '/');
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
  });

  it('shows your own card with the brand’s logo, its primary domain, a highlight and its change', async () => {
    await render(false);
    const you = slot('you-card')!;
    const probe = you.querySelector<HTMLElement>('[data-slot="avatar-probe"]')!;
    // The logo the sidebar's brand switcher shows, its favicon from the primary domain after it.
    expect(probe.dataset.logo).toBe('https://cdn.example/acme-logo.png');
    expect(probe.dataset.domain).toBe('acme.com');
    expect(you.querySelector('[data-slot="card-domain"]')!.textContent).toBe('acme.com');
    expect(you.className).toContain('border-2');
    expect(you.className).toContain('border-primary');
    expect(you.className).toContain('dark:bg-primary/10');
    expect(you.className).not.toContain('border-dashed');
    expect(you.textContent).toContain('You');
    expect(slot('you-change')!.textContent).toBe('+0.1 this month');
    expect(slot('you-change')!.className).toContain('dark:text-green-400');
  });

  it('reads nothing new on the first render, then the goal rival’s topics after it shows', async () => {
    const tracking = await import('@/lib/visibility-reads');
    let answer!: (value: typeof comparison) => void;
    vi.mocked(tracking.getCompetitorComparison).mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );
    let answerTopics!: (value: typeof topics) => void;
    vi.mocked(tracking.getCompetitorGoalTopics).mockReturnValue(
      new Promise((resolve) => (answerTopics = resolve)),
    );
    await render(false);
    // The first render's reads, as before: the competitors, the merged ones, the comparison.
    expect(competitorActions.getCompetitors).toHaveBeenCalledTimes(1);
    expect(competitorActions.getMergedCompetitors).toHaveBeenCalledTimes(1);
    expect(tracking.getCompetitorComparison).toHaveBeenCalledTimes(1);
    expect(tracking.getCompetitorGoalTopics).not.toHaveBeenCalled();
    expect(competitorActions.getCompetitorTimeline).not.toHaveBeenCalled();
    expect(slot('next-goal')).toBeNull();
    // Its place is held, so the list under it stays where it is.
    expect(slot('next-goal-loading')).not.toBeNull();

    await act(async () => answer(comparison));
    // The goal shows at once from the comparison; only its topics wait.
    expect(slot('next-goal')!.querySelector('h2')!.textContent).toBe('Pass Peec AI for #3');
    expect(slot('next-goal-loading')).toBeNull();
    expect(slot('goal-platform')!.textContent).toContain('names you in 24% of prompts');
    expect(slot('goal-topics-loading')).not.toBeNull();
    expect(slot('you-card')).not.toBeNull();
    expect(tracking.getCompetitorGoalTopics).toHaveBeenCalledTimes(1);
    const call = vi.mocked(tracking.getCompetitorGoalTopics).mock.lastCall!;
    // The few topics, not the whole head-to-head.
    expect(tracking.getHeadToHeadComparison).not.toHaveBeenCalled();
    expect(call.slice(0, 2)).toEqual(['b1', 'c3']);
    const { dayFrom, dayTo } = call[2]!;
    expect((Date.parse(dayTo!) - Date.parse(dayFrom!)) / 86_400_000).toBe(29);

    await act(async () => answerTopics(topics));
    expect(slot('goal-topics-loading')).toBeNull();
    expect([...slot('goal-topics')!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'AI rank tracking',
      'AI citations',
    ]);
    // Read once per rival and window: nothing again on a re-render.
    await render(false);
    expect(tracking.getCompetitorGoalTopics).toHaveBeenCalledTimes(1);
  });

  it('keeps the last range on screen, dimmed, and reads the topics beside the new ranking', async () => {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorSentiment).mockResolvedValue({
      brand: { positive: 7, neutral: 2, negative: 1 },
      competitors: {},
    });
    await render(false);
    vi.mocked(tracking.getCompetitorGoalTopics).mockClear();
    let answer!: (value: typeof comparison) => void;
    vi.mocked(tracking.getCompetitorComparison).mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );
    let answerTopics!: (value: typeof topics) => void;
    vi.mocked(tracking.getCompetitorGoalTopics).mockReturnValue(
      new Promise((resolve) => (answerTopics = resolve)),
    );
    vi.mocked(tracking.getCompetitorSentiment).mockReturnValue(new Promise(() => {}));

    await pickRange('7d');
    // Nothing leaves the page: the goal, its topics, the cards and their tone.
    expect(slot('goal-and-road')!.getAttribute('aria-busy')).toBe('true');
    expect(slot('goal-topics')).not.toBeNull();
    expect(slot('competitor-grid')!.closest('[aria-busy="true"]')).not.toBeNull();
    expect(slot('you-card')!.querySelector('[data-slot="card-sentiment"]')).not.toBeNull();
    expect(slot('sentiment-key')).not.toBeNull();
    // For the rival on screen, without waiting for the ranking.
    const call = vi.mocked(tracking.getCompetitorGoalTopics).mock.lastCall!;
    expect(call.slice(0, 2)).toEqual(['b1', 'c3']);
    expect((Date.parse(call[2]!.dayTo!) - Date.parse(call[2]!.dayFrom!)) / 86_400_000).toBe(6);

    await act(async () => answer(comparison));
    expect(slot('goal-and-road')!.getAttribute('aria-busy')).toBeNull();
    // Only what is still the last range's is dimmed.
    expect(slot('goal-topics')!.parentElement!.getAttribute('aria-busy')).toBe('true');
    await act(async () => answerTopics([topics[1]]));
    expect(slot('goal-topics')!.parentElement!.getAttribute('aria-busy')).toBeNull();
    expect(slot('goal-topics')!.textContent).toBe('AI citations');
    expect(tracking.getCompetitorGoalTopics).toHaveBeenCalledTimes(1);
  });

  it('shows a range picked again at once, and reads it again quietly', async () => {
    const tracking = await import('@/lib/visibility-reads');
    await render(false);
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      ...comparison,
      brands: [entry('Acme', true, 28.2, 0), entry('Ahrefs', false, 40, 0, 'c2')],
    });
    await pickRange('7d');
    expect(slot('next-goal')!.querySelector('h2')!.textContent).toBe('Pass Ahrefs for #1');
    vi.mocked(tracking.getCompetitorComparison).mockClear();
    vi.mocked(tracking.getCompetitorComparison).mockReturnValue(new Promise(() => {}));
    vi.mocked(tracking.getCompetitorGoalTopics).mockReturnValue(new Promise(() => {}));
    await pickRange('30d');
    expect(slot('next-goal')!.querySelector('h2')!.textContent).toBe('Pass Peec AI for #3');
    expect(slot('goal-and-road')!.getAttribute('aria-busy')).toBeNull();
    expect(slot('goal-topics')).not.toBeNull();
    expect(tracking.getCompetitorComparison).toHaveBeenCalledTimes(1);
  });

  it('keeps the open head-to-head, dimmed, while a new range’s is read', async () => {
    const tracking = await import('@/lib/visibility-reads');
    window.history.replaceState(null, '', '/?preset=30d&competitor=c1');
    await render(false);
    expect(slot('head-to-head')!.getAttribute('aria-busy')).toBeNull();
    vi.mocked(tracking.getHeadToHeadComparison).mockReturnValue(new Promise(() => {}));
    await pickRange('7d');
    expect(slot('head-to-head')!.getAttribute('aria-busy')).toBe('true');
    // Another competitor's never shows under this one's name.
    await act(async () => cardOf('Ahrefs').click());
    expect(slot('head-to-head')).toBeNull();
  });

  it('lays out the Road to #1 with the near rivals, and the one you passed this month', async () => {
    await render(false);
    expect(
      [...container.querySelectorAll<HTMLElement>('[data-slot="road-rung"]')].map((el) => [
        el.textContent,
        el.dataset.near,
      ]),
    ).toEqual([
      ['#3 Peec AI +3.4', 'true'],
      ['#2 Ahrefs +3.5', 'true'],
      ['#1 Profound +15.9', 'false'],
    ]);
    expect(slot('road-headline')!.textContent).toBe(
      '2 rivals score within 4 of you: 2 places within reach',
    );
    expect(slot('road-passed')!.textContent).toBe('This monthYou passed GetCito.');
    // Above the grid.
    const grid = slot('you-card')!;
    expect(
      slot('road-to-top')!.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('fills Chat’s box with the plan request and opens the panel', async () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.mockReturnValue({ available: true, open: false, fill, toggle });
    await render(false);
    await act(async () => action('goalPlan')!.click());
    const text = fill.mock.lastCall![0] as string;
    expect(text).toContain('Peec AI is #3 with a Visibility score of 31.6');
    expect(text).toContain('3.4 behind');
    expect(text).toContain('On ChatGPT, answers name Peec AI in 38% of our prompts and us in 24%.');
    expect(text).toContain('on the topics AI rank tracking and AI citations');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('compares head-to-head as a click on the rival’s card does', async () => {
    const tracking = await import('@/lib/visibility-reads');
    await render(false);
    vi.mocked(tracking.getHeadToHeadComparison).mockClear();
    await act(async () => action('goalCompare')!.click());
    expect(cardOf('Peec AI').getAttribute('aria-pressed')).toBe('true');
    const heading = container.querySelector<HTMLElement>('h2[tabindex="-1"]')!;
    expect(heading.textContent).toContain('Peec AI');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(heading);
    // Its topics now come from the comparison opened: the comparison's own read only.
    expect(tracking.getHeadToHeadComparison).toHaveBeenCalledExactlyOnceWith(
      'b1',
      'c3',
      expect.any(Object),
    );
    expect(slot('goal-topics')).not.toBeNull();
    // Pressed again it stays open and brings the comparison back into view.
    await act(async () => action('goalCompare')!.click());
    expect(cardOf('Peec AI').getAttribute('aria-pressed')).toBe('true');
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('waits with the goal and the road while a paused brand gets no new answers (owner, 11 Dec 2026)', async () => {
    fresh.value = { stale: true, paused: true, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await render(false);
    expect(slot('next-goal')).toBeNull();
    expect(slot('road-to-top')).toBeNull();
    expect(slot('goal-waits')!.textContent).toBe(
      'Your next goal comes back once tracking resumes.',
    );
    // The scores stay, with no change.
    expect(slot('you-card')).not.toBeNull();
    expect(slot('you-change')).toBeNull();
  });

  it('says the goal comes back with the next run for a brand with none in 36 hours', async () => {
    fresh.value = { stale: true, paused: false, lastDataAt: '2026-10-08T03:00:00Z' };
    fresh.day = 'Oct 8';
    await render(false);
    expect(slot('goal-waits')!.textContent).toBe(
      'Your next goal comes back with the next tracking run.',
    );
  });

  it('shows no goal and no road without scores', async () => {
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
    await render(false);
    expect(slot('next-goal')).toBeNull();
    expect(slot('road-to-top')).toBeNull();
    expect(slot('you-change')).toBeNull();
  });
});

describe('the same period, the same goal as Visibility (the owner, 2 Dec 2026)', () => {
  const entry = (
    name: string,
    isOwnBrand: boolean,
    score: number,
    visiblePrompts: number,
    id?: string,
  ) => ({
    name,
    isOwnBrand,
    competitorId: id,
    avgVisibilityScore: 0,
    visibilityRate: 0,
    visiblePrompts,
    promptCount: 120,
    change: null,
    score,
    scoreChange: null,
    mentionAnswers: 10,
    citationAnswers: 1,
    positionFactor: 0.5,
    totalMentions: 10,
    totalCitations: 1,
    resultCount: 100,
  });
  // You are #3 of the ranked: Rival Two leads by more, but Rival Three is named in
  // 9 prompts only, so it isn't ranked; Rival One is the one right above you.
  const comparison = {
    brands: [
      entry('Example Brand', true, 24.9, 40),
      entry('Rival One', false, 33.3, 30, 'r1'),
      entry('Rival Two', false, 41.0, 50, 'r2'),
      entry('Rival Three', false, 60.0, 9, 'r3'),
      entry('Rival Four', false, 10.0, 20, 'r4'),
    ],
    providerRows: [],
  };
  const rivals = [
    { id: 'r1', brandId: 'b1', name: 'Rival One', domain: 'one.example', type: null },
    { id: 'r2', brandId: 'b1', name: 'Rival Two', domain: 'two.example', type: null },
    { id: 'r3', brandId: 'b1', name: 'Rival Three', domain: 'three.example', type: null },
    { id: 'r4', brandId: 'b1', name: 'Rival Four', domain: 'four.example', type: null },
  ];
  const slot = (name: string) => container.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  const visibilityLink = () =>
    container.querySelector<HTMLAnchorElement>('[data-action="competitors.openVisibility"]')!;

  beforeEach(async () => {
    const tracking = await import('@/lib/visibility-reads');
    competitorActions.getCompetitors.mockResolvedValue(rivals);
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue(comparison);
    vi.mocked(tracking.getHeadToHeadComparison).mockResolvedValue({ groups: [] } as never);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
    const tracking = await import('@/lib/visibility-reads');
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({ brands: [], providerRows: [] });
  });

  it("offers the Overview's presets in its order, and opens on its default, the latest run", async () => {
    const { ALL_DATE_PRESETS } = await import('@/config/date-presets');
    const { OVERVIEW_DEFAULT_RANGE } = await import('@/lib/brand-visibility');
    const tracking = await import('@/lib/visibility-reads');
    await render(false);
    expect(dateRange.props!.presets).toEqual([...ALL_DATE_PRESETS]);
    expect(dateRange.props!.value).toBe(OVERVIEW_DEFAULT_RANGE);
    // 24h is read as the Overview reads it: its own read, anchored to the latest run.
    expect(tracking.getInsightsSections).toHaveBeenCalledExactlyOnceWith(
      'b1',
      expect.objectContaining({ anchor24h: true, samePrompts: true }),
      ['competitors'],
    );
    expect(slot('next-goal')!.textContent).toContain('Your next goal · last 24 hours');
  });

  it('sets the goal the Visibility band sets from the same comparison, leaving out a brand named in under 10 prompts', async () => {
    const { firstMoves } = await import('@/lib/insights-first-moves');
    window.history.replaceState(null, '', '/?preset=30d');
    await render(false);
    const band = firstMoves({
      brands: comparison.brands,
      providerRows: [],
      eligible: () => true,
      topicMap: null,
      opportunities: null,
      canManage: true,
    }).goal!;
    expect(band).toMatchObject({ kind: 'pass', rival: { name: 'Rival One', rank: 2 } });
    expect(slot('next-goal')!.querySelector('h2')!.textContent).toBe('Pass Rival One for #2');
    expect(slot('next-goal')!.textContent).toContain('Your next goal · last 30 days');
    expect(slot('next-goal')!.textContent).toContain(
      'Rival One scores 33.3/100, you 24.9. Close 8.4 to pass them.',
    );
  });

  it('opens Visibility on the same range, a custom one with its days', async () => {
    await render(false);
    expect(visibilityLink().getAttribute('href')).toBe('/dashboard/insights');
    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/?preset=7d');
    await render(false);
    expect(visibilityLink().getAttribute('href')).toBe('/dashboard/insights?range=7d');
    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/?preset=custom&from=2026-11-01&to=2026-11-15');
    await render(false);
    expect(visibilityLink().getAttribute('href')).toBe(
      '/dashboard/insights?range=custom&from=2026-11-01&to=2026-11-15',
    );
  });
});

// Each brand's tone in its card (00688; the owner's mockup, 24 Dec 2026).
describe('the cards’ sentiment', () => {
  const entry = (name: string, isOwnBrand: boolean, score: number) => ({
    name,
    isOwnBrand,
    avgVisibilityScore: 0,
    visibilityRate: 0,
    visiblePrompts: 20,
    promptCount: 100,
    change: null,
    score,
    scoreChange: null,
    mentionAnswers: 10,
    citationAnswers: 1,
    positionFactor: 0.5,
    totalMentions: 10,
    totalCitations: 1,
    resultCount: 100,
  });
  const setUp = async () => {
    const tracking = await import('@/lib/visibility-reads');
    competitorActions.getCompetitors.mockResolvedValue([
      { id: 'c1', brandId: 'b1', name: 'Rival', domain: 'rival.com', type: null },
      { id: 'c2', brandId: 'b1', name: 'Quiet', domain: 'quiet.example', type: null },
    ]);
    vi.mocked(tracking.getCompetitorComparison).mockResolvedValue({
      brands: [entry('Acme', true, 40), entry('Rival', false, 30), entry('Quiet', false, 20)],
      providerRows: [],
    });
    vi.mocked(tracking.getCompetitorSentiment).mockResolvedValue({
      brand: { positive: 7, neutral: 2, negative: 1 },
      competitors: { c1: { positive: 1, neutral: 1, negative: 1 } },
    });
    return tracking;
  };
  const cardOf = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="you-card"], [role="button"]')].find(
      (card) => card.querySelector('[data-slot="card-name"]')?.textContent === name,
    )!;

  it('shows each brand’s split, adding up to 100, and the key once in the header', async () => {
    const tracking = await setUp();
    window.history.replaceState(null, '', '/?preset=30d');
    await render(false);
    window.history.replaceState(null, '', '/');
    expect(tracking.getCompetitorSentiment).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ dayTo: expect.any(String) }),
    );
    const you = cardOf('Acme').querySelector('[data-slot="card-sentiment"]')!;
    expect(you.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe(
      'Sentiment: 70% positive, 20% neutral, 10% negative, over 10 answers',
    );
    const rival = cardOf('Rival').querySelector('[data-slot="card-sentiment"]')!;
    expect(rival.textContent).toBe('34%33%33%');
    // One never read has no bar rather than an empty one.
    expect(cardOf('Quiet').querySelector('[data-slot="card-sentiment"]')).toBeNull();
    const key = container.querySelectorAll('[data-slot="sentiment-key"]');
    expect(key).toHaveLength(1);
    expect(key[0].textContent).toContain('SentimentPositiveNeutralNegative');
  });

  it('reads none and shows none when staff turned the brand’s sentiment off (00622)', async () => {
    const tracking = await setUp();
    sentimentSwitch.on = false;
    await render(false);
    expect(tracking.getCompetitorSentiment).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot^="card-sentiment"]')).toBeNull();
    expect(container.querySelector('[data-slot="sentiment-key"]')).toBeNull();
  });

  it('keeps the cards when the read fails', async () => {
    const tracking = await setUp();
    vi.mocked(tracking.getCompetitorSentiment).mockRejectedValue(new Error('down'));
    await render(false);
    expect(cardOf('Rival')).toBeTruthy();
    expect(container.querySelector('[data-slot^="card-sentiment"]')).toBeNull();
  });

  it('holds the row’s place in each card until the first read is back', async () => {
    const tracking = await setUp();
    vi.mocked(tracking.getCompetitorSentiment).mockReturnValue(new Promise(() => {}));
    await render(false);
    expect(cardOf('Rival').querySelector('[data-slot="card-sentiment-loading"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="sentiment-key"]')).not.toBeNull();
  });
});
