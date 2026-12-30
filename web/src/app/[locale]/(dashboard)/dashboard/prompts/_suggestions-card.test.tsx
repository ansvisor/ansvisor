import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReads } from '@/lib/read-cache';
import messages from '../../../../../../messages/en.json';
import type { PromptSuggestion, TrackAllSuggestionsResult } from '@/lib/actions/prompt-suggestions';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { SuggestionSourceStates } from '@/lib/actions/integrations';
import { SuggestionsCard, type SuggestionsExporter } from './_suggestions-card';
import { useBrandStore } from '@/stores/use-brand-store';
import { lockSuggestions, type LockedPreview } from '@/lib/prompts/locked-preview';
import type { Brand } from '@/types';

/** The search opens from its small button (owner, 22 Dec 2026): click it, then the field. */
function openSearch(root: ParentNode): HTMLInputElement {
  const button = root.querySelector<HTMLButtonElement>('button[aria-label="Search prompts"]');
  if (button) act(() => button.click());
  return root.querySelector<HTMLInputElement>('input[placeholder="Search prompts…"]')!;
}

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const actions = vi.hoisted(() => ({
  getWritingUsage: vi.fn(async () => null),
  getPromptSuggestions: vi.fn(),
  refreshPromptSuggestions: vi.fn(),
  // Not due unless a test says otherwise (beforeEach): the list stays as it is.
  topUpPromptSuggestions: vi.fn(),
  acceptSuggestion: vi.fn(),
  dismissSuggestion: vi.fn(),
  dismissSuggestions: vi.fn(),
  trackAllSuggestions: vi.fn(),
  suggestPromptsFromBusinessHub: vi.fn(),
  readAllPromptSuggestions: vi.fn(),
  getSuggestionSourceCounts: vi.fn(),
}));
const rules = vi.hoisted(() => ({
  getPromptRules: vi.fn(async (): Promise<string[]> => []),
  setPromptRules: vi.fn(),
}));
vi.mock('@/lib/actions/prompt-rules', () => rules);
vi.mock('@/lib/actions/prompt-suggestions', () => actions);
vi.mock('@/lib/prompt-tab-reads', () => actions);

// The stage of the list last asked for, kept per brand in memory here
// rather than in the browser's storage.
const lastStage = vi.hoisted(() => {
  const kept = new Map<string, string>();
  return {
    kept,
    readLastSuggestionStage: vi.fn((brandId: string) => kept.get(brandId) ?? null),
    writeLastSuggestionStage: vi.fn(
      (brandId: string, stage: string) => void kept.set(brandId, stage),
    ),
  };
});
vi.mock('@/lib/prompts/last-suggestion-stage', () => lastStage);

// How often a row was drawn: each draws its text once.
const rowsDrawn = vi.hoisted(() => ({ count: 0 }));
vi.mock('./_suggestion-text', async (original) => {
  const { SuggestionText } = await original<typeof import('./_suggestion-text')>();
  return {
    SuggestionText: (props: Parameters<typeof SuggestionText>[0]) => {
      rowsDrawn.count += 1;
      return <SuggestionText {...props} />;
    },
  };
});

// The Business Hub dialog's quota line.
const quota = vi.hoisted(() => ({ getLocationQuota: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => quota);
const reads = vi.hoisted(() => ({ getFirstAnswers: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => reads);

// The plan: self-hosted unless a test puts it on a trial without a card.
const trial = vi.hoisted(() => ({ noCardTrial: false }));
vi.mock('@/components/providers/plan-provider', async (original) => {
  const real = await original<typeof import('@/components/providers/plan-provider')>();
  return {
    ...real,
    usePlanContext: () => ({ ...real.usePlanContext(), noCardTrial: trial.noCardTrial }),
  };
});
// Generate by topic's picker reads the brand's topics; its own tests are in _topic-prompts.test.
const topicActions = vi.hoisted(() => ({ getTopics: vi.fn(async () => []) }));
vi.mock('@/lib/actions/topic', () => topicActions);
vi.mock('@/lib/actions/first-week', () => ({ markFirstWeekStep: vi.fn() }));

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => 'progress'),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
// The catalog's focus strip reads the API on its own (_catalog-focus.test.tsx).
vi.mock('./_catalog-focus', () => ({ CatalogFocus: () => null }));
// The keyword import's window, card and review read the API on their own
// (_keyword-import.test.tsx, _keyword-import-review.test.tsx).
vi.mock('./_keyword-import', () => ({
  KeywordImportDialog: ({ open, importId }: { open: boolean; importId?: string | null }) =>
    open ? <div data-slot="keyword-window">{importId ?? 'new list'}</div> : null,
  KeywordImportCard: ({ onGroups }: { onGroups: (id: string) => void }) => (
    <button type="button" data-slot="keyword-card" onClick={() => onGroups('imp1')} />
  ),
}));
vi.mock('./_keyword-import-review', () => ({ KeywordImportReview: () => null }));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));

// The viewer's role: an admin unless a test says otherwise.
const viewer = vi.hoisted(() => ({ role: 'admin' as string }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({
    role: viewer.role,
    canManage: viewer.role === 'admin' || viewer.role === 'manager',
    canAdmin: viewer.role === 'admin',
  }),
}));

/** Picks a stage in Find New Prompts' open menu, and starts the search. */
async function findFor(stage: string) {
  await act(async () =>
    document.body
      .querySelector<HTMLElement>(`[data-slot="find-prompts-menu"] [data-stage="${stage}"]`)!
      .click(),
  );
  await act(async () =>
    document.body.querySelector<HTMLElement>('[data-action="suggestions.startFind"]')!.click(),
  );
}

const suggestion = (n: number): PromptSuggestion => ({
  id: `s${n}`,
  brandId: 'b1',
  suggestedText: `Prompt ${n}`,
  topicName: null,
  topicId: null,
  reason: null,
  estVolume: null,
  relevance: null,
  source: 'llm',
  sourceData: null,
  status: 'new',
  generatedAt: '2026-10-21T08:00:00.000Z',
  expiresAt: '2026-11-21T08:00:00.000Z',
});

const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `s${from + i}`);

let container: HTMLDivElement;
let root: Root;
const onAccepted = vi.fn();
// The workspace's plan: active unless a test says it's read-only.
let isLocked = false;
const openUpgrade = vi.fn();

async function render(
  count: number,
  onAddTopic?: () => void,
  read: {
    everGenerated?: boolean;
    suggestions?: PromptSuggestion[];
    lockedPreview?: LockedPreview | null;
  } = {},
  upgradeAction?: (label: string) => React.ReactNode,
  tracked?: number,
  onAddList?: () => void,
) {
  actions.getPromptSuggestions.mockResolvedValue({
    ok: true,
    suggestions: Array.from({ length: count }, (_, i) => suggestion(i + 1)),
    stale: false,
    ...read,
  });
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <SuggestionsCard
            brandId="b1"
            onAccepted={onAccepted}
            onAddTopic={onAddTopic}
            onAddList={onAddList}
            tracked={tracked}
            sourceStates={null}
            limitActions={<button type="button">Upgrade plan</button>}
            upgradeAction={upgradeAction}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const addAllButton = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Track All');
const rows = () => container.querySelectorAll('li');

// Add All asks first (UX-01): the dialog's Add N button confirms it.
const confirmAddButton = (name = 'Track now') =>
  [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (b) => b.textContent === name,
  );
/** Said under the toast when the first run didn't start. */
const NEXT_RUN = 'They will be picked up by the next tracking run.';

/** Add All's call with the dialog's platforms left as they open: every one the plan has. */
const ALL_PLATFORMS = {
  platforms: expect.arrayContaining(['chatgpt-web']),
  models: expect.any(Array),
};

async function clickAddAll({ confirm = true }: { confirm?: boolean } = {}) {
  await act(async () => {
    addAllButton()!.click();
  });
  const add = confirm ? confirmAddButton() : undefined;
  if (add) {
    await act(async () => {
      add.click();
    });
  }
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
  actions.topUpPromptSuggestions.mockResolvedValue({ ok: true, refreshed: false });
  actions.getSuggestionSourceCounts.mockResolvedValue(null);
  lastStage.kept.clear();
  isLocked = false;
  viewer.role = 'admin';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// Each test opens the page fresh: nothing kept from the one before.
afterEach(() => forgetReads());

describe('SuggestionsCard — narrow card (sidebar and Chat open)', () => {
  it('lays rows out by the card width, the prompt in a column that never collapses', async () => {
    await render(3);
    const scroll = container.querySelector('[data-slot="suggestions-scroll"]')!;
    expect(scroll.classList.contains('@container')).toBe(true);
    const row = scroll.querySelector('ul > li:not([data-slot])')!;
    // No window breakpoint: the four columns come only once the card is wide.
    expect(row.className).not.toMatch(/(^|\s)sm:grid-cols/);
    expect(row.className).toContain('grid-cols-[2.25rem_minmax(0,1fr)_auto]');
    expect(row.className).toContain('@3xl:grid-cols-[2.25rem_minmax(0,1fr)_18rem_5rem]');
  });

  it('keeps Track All and Clear All together when the toolbar wraps', async () => {
    await render(3);
    const track = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Track All',
    )!;
    const clear = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Clear All',
    )!;
    expect(track.parentElement).toBe(clear.parentElement);
  });
});

describe('SuggestionsCard — the brand’s rules (00764)', () => {
  it('says them in Find New Prompts’ menu, and brings the menu back after their window', async () => {
    rules.getPromptRules.mockResolvedValue(['No rentals']);
    await render(1);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    const line = () =>
      document.body.querySelector('[data-slot="find-prompts-menu"] [data-slot="prompt-rules"]');
    expect(line()?.textContent).toContain('1 rule applies');
    await act(async () => line()!.querySelector('button')!.click());
    const dialog = () => document.body.querySelector('[data-slot="prompt-rules-dialog"]');
    expect(dialog()?.querySelector('textarea')?.value).toBe('No rentals');
    const cancel = [...dialog()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Cancel',
    )!;
    await act(async () => cancel.click());
    expect(dialog()).toBeNull();
    expect(line()).not.toBeNull();
  });
});

describe('SuggestionsCard — Add All', () => {
  it('sits between Find New Prompts and Clear All', async () => {
    await render(3);
    const labels = [...container.querySelectorAll('button')].map(
      (b) => b.textContent || b.getAttribute('aria-label'),
    );
    const at = (label: string) => labels.indexOf(label);
    expect(at('Find New Prompts')).toBeGreaterThan(-1);
    expect(at('Track All')).toBe(at('Find New Prompts') + 1);
    expect(at('Clear All')).toBe(at('Track All') + 1);
  });

  it('tracks every suggestion listed and takes them off the list', async () => {
    await render(3);
    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: ids(1, 3),
      skippedIds: [],
    } satisfies TrackAllSuggestionsResult);

    await clickAddAll();

    expect(actions.trackAllSuggestions).toHaveBeenCalledExactlyOnceWith(ids(1, 3), {
      ...ALL_PLATFORMS,
      start: true,
    });
    expect(rows()).toHaveLength(0);
    expect(onAccepted).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith('3 prompts added to your tracked list', {
      description: NEXT_RUN,
    });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('sends a long list in one call, saying it runs until it is done', async () => {
    await render(30);
    actions.trackAllSuggestions.mockImplementation(async (all: string[]) => ({
      trackedIds: all,
      skippedIds: [],
    }));

    await clickAddAll();

    expect(actions.trackAllSuggestions).toHaveBeenCalledExactlyOnceWith(ids(1, 30), {
      ...ALL_PLATFORMS,
      start: true,
    });
    expect(toast.loading).toHaveBeenCalledWith('Adding 30 prompts…', {
      description: 'This keeps going if you leave the page.',
    });
    expect(toast.dismiss).toHaveBeenCalledWith('progress');
    expect(rows()).toHaveLength(0);
    expect(toast.success).toHaveBeenCalledWith('30 prompts added to your tracked list', {
      description: NEXT_RUN,
    });
  });

  it('shows every platform as a chip to drop before tracking, and needs one', async () => {
    await render(2);
    actions.trackAllSuggestions.mockResolvedValue({ trackedIds: ids(1, 2), skippedIds: [] });
    await clickAddAll({ confirm: false });
    const removes = () => [
      ...document.body.querySelectorAll<HTMLButtonElement>(
        '[data-slot="platform-chips"] button[aria-label^="Remove "]',
      ),
    ];
    expect(removes().length).toBeGreaterThan(1);
    expect(actions.trackAllSuggestions).not.toHaveBeenCalled();
    // Drop all but ChatGPT, then ChatGPT too: nothing can start.
    for (const r of removes()) {
      if (r.getAttribute('aria-label') !== 'Remove ChatGPT') await act(async () => r.click());
    }
    const chatgpt = () =>
      document.body.querySelector<HTMLButtonElement>('[aria-label="Remove ChatGPT"]')!;
    await act(async () => chatgpt().click());
    expect(confirmAddButton()!.disabled).toBe(true);
    await act(async () =>
      document.body.querySelector<HTMLButtonElement>('[aria-label="Add ChatGPT"]')!.click(),
    );
    await act(async () => confirmAddButton()!.click());
    expect(actions.trackAllSuggestions).toHaveBeenCalledExactlyOnceWith(ids(1, 2), {
      platforms: ['chatgpt-web'],
      models: [],
      start: true,
    });
  });

  it('asks right away on Track now, and leaves Just add to the next run', async () => {
    await render(3);
    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: ids(1, 3),
      skippedIds: [],
      analysisStarted: true,
    } satisfies TrackAllSuggestionsResult);
    await clickAddAll();
    expect(toast.success).toHaveBeenLastCalledWith(expect.any(String), {
      description: 'Analyzing them now.',
    });

    act(() => root.unmount());
    root = createRoot(container);
    await render(3);
    actions.trackAllSuggestions.mockResolvedValue({ trackedIds: ids(1, 3), skippedIds: [] });
    await clickAddAll({ confirm: false });
    await act(async () => confirmAddButton('Just add')!.click());
    expect(actions.trackAllSuggestions).toHaveBeenLastCalledWith(ids(1, 3), ALL_PLATFORMS);
    expect(toast.success).toHaveBeenLastCalledWith(expect.any(String), { description: NEXT_RUN });
  });

  it('says how many were already tracked and stay listed', async () => {
    await render(3);
    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: ids(1, 2),
      skippedIds: [],
      duplicateIds: ['s3'],
    } satisfies TrackAllSuggestionsResult);
    await clickAddAll();
    expect(rows()).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith('2 prompts added to your tracked list', {
      description: `${NEXT_RUN} 1 was already tracked and stays in the list`,
    });
  });

  it('reports any other failure as an error and keeps what was not added', async () => {
    await render(3);
    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: ['s1'],
      skippedIds: [],
      error: 'Something broke',
    } satisfies TrackAllSuggestionsResult);

    await clickAddAll();

    expect(rows()).toHaveLength(2);
    expect(toast.success).toHaveBeenCalledWith('1 prompt added to your tracked list', {
      description: NEXT_RUN,
    });
    expect(toast.error).toHaveBeenCalledWith('Something broke');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('says so when every suggestion was already handled elsewhere', async () => {
    await render(2);
    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: [],
      skippedIds: ids(1, 2),
    } satisfies TrackAllSuggestionsResult);

    await clickAddAll();

    expect(rows()).toHaveLength(0);
    expect(onAccepted).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith('These suggestions were already added or dismissed');
  });
});

describe('SuggestionsCard — Add All asks first, with what it uses (UX-01)', () => {
  const dialogText = () => document.body.querySelector('[role="dialog"]')?.textContent ?? '';
  const quotaOf = (maxPrompts: number, used: number) => ({
    maxPrompts,
    used,
    planId: 'starter',
    planName: 'Starter',
  });

  it('lists the count and how many go now and wait, and adds nothing until confirmed', async () => {
    quota.getLocationQuota.mockResolvedValue(quotaOf(50, 47));
    await render(5);
    await clickAddAll({ confirm: false });

    expect(dialogText()).toContain('Add 5 suggestions to your tracked prompts?');
    expect(dialogText()).toContain(
      'Uses 5 of your 3 prompt locations left · 3 go now · 2 wait, plan full',
    );
    expect(actions.trackAllSuggestions).not.toHaveBeenCalled();

    actions.trackAllSuggestions.mockResolvedValue({
      trackedIds: ids(1, 5),
      skippedIds: [],
      waitingIds: ids(4, 5),
    } satisfies TrackAllSuggestionsResult);
    await act(async () => confirmAddButton()!.click());
    expect(actions.trackAllSuggestions).toHaveBeenCalledExactlyOnceWith(ids(1, 5), {
      ...ALL_PLATFORMS,
      start: true,
    });
    // The room is read again after the add.
    expect(quota.getLocationQuota).toHaveBeenCalledTimes(2);
  });

  it('says what it uses when everything fits', async () => {
    quota.getLocationQuota.mockResolvedValue(quotaOf(50, 10));
    await render(3);
    await clickAddAll({ confirm: false });
    expect(dialogText()).toContain('Uses 3 of your 40 prompt locations left');
    expect(dialogText()).not.toContain('go now');
  });

  it('says every one waits when the plan is full', async () => {
    quota.getLocationQuota.mockResolvedValue(quotaOf(50, 50));
    await render(2);
    await clickAddAll({ confirm: false });
    expect(dialogText()).toContain('No prompt locations left on your plan · all 2 wait');
  });

  it('leaves the line out on an unlimited plan or an unread quota', async () => {
    quota.getLocationQuota.mockResolvedValue(quotaOf(-1, 900));
    await render(2);
    await clickAddAll({ confirm: false });
    expect(dialogText()).toContain('Add 2 suggestions');
    expect(document.body.querySelector('[data-prompt-room]')).toBeNull();

    quota.getLocationQuota.mockRejectedValue(new Error('down'));
    act(() => root.unmount());
    root = createRoot(container);
    await render(2);
    await clickAddAll({ confirm: false });
    expect(dialogText()).toContain('Add 2 suggestions');
    expect(document.body.querySelector('[data-prompt-room]')).toBeNull();
  });

  it('changes nothing when cancelled', async () => {
    await render(2);
    await clickAddAll({ confirm: false });
    const cancel = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .filter((b) => b.textContent === 'Cancel')
      .at(-1)!;
    await act(async () => cancel.click());
    expect(actions.trackAllSuggestions).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
  });

  it('says on + before the click that a full plan saves it waiting', async () => {
    quota.getLocationQuota.mockResolvedValue(quotaOf(50, 50));
    await render(1);
    const plus = container.querySelector<HTMLButtonElement>(
      '[aria-label="Add to tracked prompts"]',
    )!;
    expect(plus.title).toBe(
      "Your plan's prompt locations are all in use, so this is saved as waiting.",
    );

    quota.getLocationQuota.mockResolvedValue(quotaOf(50, 10));
    act(() => root.unmount());
    root = createRoot(container);
    await render(1);
    expect(
      container.querySelector<HTMLButtonElement>('[aria-label="Add to tracked prompts"]')!.title,
    ).toBe('Add to tracked prompts');
  });
});

describe('SuggestionsCard — Clear All', () => {
  // Suggestions from Search Console and Analytics stay hidden for 30 days once dismissed.
  const measured = (n: number, source: 'gsc' | 'ga'): PromptSuggestion => ({
    ...suggestion(n),
    source,
  });

  it('says when its read is over, failed or not', async () => {
    for (const answer of [
      { ok: true, suggestions: [suggestion(1)], stale: false },
      { ok: false, failure: 'failed', retryable: false },
    ]) {
      let arrive!: (value: unknown) => void;
      actions.getPromptSuggestions.mockReturnValue(new Promise((r) => (arrive = r)));
      const onLoaded = vi.fn();
      await act(async () => {
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <SuggestionsCard
              key={String(answer.ok)}
              brandId={`read-${answer.ok}`}
              sourceStates={null}
              onLoaded={onLoaded}
            />
          </NextIntlClientProvider>,
        );
      });
      expect(onLoaded).not.toHaveBeenCalled();
      await act(async () => arrive(answer));
      expect(onLoaded).toHaveBeenCalled();
    }
  });

  async function renderList(list: PromptSuggestion[], onCountChange?: (count: number) => void) {
    actions.getPromptSuggestions.mockResolvedValue({ ok: true, suggestions: list, stale: false });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <SuggestionsCard
              brandId="b1"
              onAccepted={onAccepted}
              sourceStates={null}
              onCountChange={onCountChange}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
  }
  const button = (label: string, root: ParentNode = container) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === label);
  const dialog = () => document.body.querySelector('[role="dialog"]');
  async function click(target: HTMLButtonElement | undefined) {
    await act(async () => {
      target!.click();
    });
  }

  it('asks first, with how many it dismisses and how many come from Search Console or Analytics', async () => {
    await renderList([suggestion(1), measured(2, 'gsc'), suggestion(3), measured(4, 'ga')]);
    await click(button('Clear All'));
    expect(dialog()?.textContent).toContain('4 suggestions listed will be dismissed.');
    expect(dialog()?.textContent).toContain(
      '2 of them come from Search Console or Analytics: once dismissed, they stay hidden for 30 days.',
    );
    expect(actions.dismissSuggestions).not.toHaveBeenCalled();
  });

  it('changes nothing when cancelled', async () => {
    await renderList([measured(1, 'gsc'), suggestion(2)]);
    await click(button('Clear All'));
    await click(button('Cancel', dialog()!));
    expect(actions.dismissSuggestions).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('clears a list of only Search Console and Analytics suggestions once confirmed', async () => {
    actions.dismissSuggestions.mockResolvedValue({ ok: true, dismissed: ['s1', 's2'], failed: [] });
    await renderList([measured(1, 'gsc'), measured(2, 'ga')]);
    await click(button('Clear All'));
    expect(dialog()?.textContent).toContain('2 suggestions listed will be dismissed.');
    expect(dialog()?.textContent).toContain('2 of them come from Search Console or Analytics');
    await click(button('Clear all', dialog()!));
    expect(actions.dismissSuggestions).toHaveBeenCalledWith(['s1', 's2']);
    expect(rows()).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says nothing of Search Console when none is listed, and brings back what couldn't be dismissed", async () => {
    actions.dismissSuggestions.mockResolvedValue({ ok: true, dismissed: ['s1'], failed: ['s2'] });
    await renderList([suggestion(1), suggestion(2)]);
    await click(button('Clear All'));
    expect(dialog()?.textContent).not.toContain('Search Console');
    await click(button('Clear all', dialog()!));
    expect([...rows()].map((r) => r.textContent).join()).toContain('Prompt 2');
    expect(rows()).toHaveLength(1);
    expect(toast.error).toHaveBeenCalledWith("1 suggestion couldn't be dismissed. Try again.");
  });

  it('tells the page how many are listed once read, and again once cleared', async () => {
    actions.dismissSuggestions.mockResolvedValue({ ok: true, dismissed: ['s1', 's2'], failed: [] });
    const onCountChange = vi.fn();
    await renderList([suggestion(1), suggestion(2)], onCountChange);
    expect(onCountChange).toHaveBeenLastCalledWith(2);
    await click(button('Clear All'));
    await click(button('Clear all', dialog()!));
    expect(onCountChange).toHaveBeenLastCalledWith(0);
  });

  it('puts every one back when the dismiss could not run', async () => {
    actions.dismissSuggestions.mockResolvedValue({ ok: false, failure: 'failed' });
    await renderList([suggestion(1), measured(2, 'gsc')]);
    await click(button('Clear All'));
    await click(button('Clear all', dialog()!));
    expect(rows()).toHaveLength(2);
    expect(toast.error).toHaveBeenCalledWith("Couldn't clear the suggestions. Try again.");
  });
});

describe('SuggestionsCard — estimated volume', () => {
  it("shows no AI's guess of the searches, as a range or a number (owner, 2026-12-14)", async () => {
    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [{ ...suggestion(1), estVolume: 1200 }],
      stale: false,
    });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard brandId="b1" onAccepted={onAccepted} sourceStates={null} />
        </NextIntlClientProvider>,
      );
    });
    expect(container.textContent).toContain(suggestion(1).suggestedText);
    expect(container.querySelector('button[aria-label*="a month"]')).toBeNull();
    expect(container.textContent).not.toContain('/mo');
    expect(container.textContent).not.toMatch(/1,200|2,400/);
  });
});

describe('SuggestionsCard — label colours', () => {
  async function renderOne(s: PromptSuggestion) {
    actions.getPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [s], stale: false });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard brandId="b1" onAccepted={onAccepted} sourceStates={null} />
        </NextIntlClientProvider>,
      );
    });
  }
  const badge = (text: string) =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="badge"]')].find(
      (b) => b.textContent?.trim() === text,
    );

  it('colours each source by where it comes from, gold for your topic and catalog, and leaves numbers plain', async () => {
    await renderOne({
      ...suggestion(1),
      topicName: 'Kids clothing',
      source: 'gsc',
      sourceData: {
        query: 'kids trousers',
        impressions: 1240,
        clicks: 12,
        avgPosition: 8.4,
        badge: 'capture_demand',
        competitionIndex: 30,
      },
    });
    expect(badge('Kids clothing')!.className).toContain('bg-gold/12');
    expect(badge('Google Search Console')!.className).toContain('bg-emerald-50');
    expect(badge('DataForSEO')!.className).toContain('bg-violet-50');
    // Ansvisor Agents, the impressions and the goal keep the plain outline.
    for (const plain of ['Ansvisor Agents', '1,240 impr/mo', 'Capture demand']) {
      expect(badge(plain)!.className).not.toMatch(/bg-(gold|emerald|violet|orange|teal)/);
    }
  });

  it('names a data set with the Google searches behind the prompt, never as AI searches', async () => {
    await renderOne({
      ...suggestion(1),
      source: 'data_set',
      sourceData: {
        dataSetIndustry: 'Education',
        keywords: [{ text: 'online mba', volume: 74_000 }],
        searches: 74_000,
      },
    });
    expect(badge('Prompt Data Set')!.className).toContain('bg-indigo-50');
    expect(container.textContent).toContain('74k Google searches/mo');
  });

  it("shows the Google search behind a first list's prompt, with its searches a month", async () => {
    await renderOne({
      ...suggestion(1),
      source: 'llm',
      sourceData: { keyword: 'running shoes', searches: 12_100, region: 'US' },
    });
    const label = container.querySelector('[data-slot="google-keyword"]')!;
    expect(label.textContent).toBe('running shoes12.1k/mo');
    await act(async () =>
      label.parentElement!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })),
    );
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain(
      'on Google about 12,100 times a month',
    );
  });

  it("marks a catalog suggestion's category and badge gold, as the brand's own", async () => {
    await renderOne({
      ...suggestion(2),
      source: 'catalog',
      sourceData: {
        category: 'Trousers',
        products: 42,
        priceLow: null,
        priceHigh: null,
        priceUnder: null,
        currency: null,
      },
    });
    expect(badge('Trousers')!.className).toContain('bg-gold/12');
    expect(badge('Product catalog')!.className).toContain('bg-gold/12');
  });
});

describe('SuggestionsCard on a read-only workspace (plan not active)', () => {
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name,
    )!;

  it('adds, accepts, dismisses and generates nothing, and says why', async () => {
    isLocked = true;
    await render(2);

    await clickAddAll();
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding prompts needs a plan');
    await act(async () => button('Add to tracked prompts').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding prompts needs a plan');
    await act(async () => button('Dismiss suggestion').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Dismissing suggestions needs a plan');
    // No menu: Find New Prompts opens the upgrade dialog at once.
    await act(async () => button('Find New Prompts').click());
    expect(document.body.querySelector('[data-slot="find-prompts-menu"]')).toBeNull();
    expect(openUpgrade).toHaveBeenLastCalledWith('Suggesting prompts needs a plan');

    expect(openUpgrade).toHaveBeenCalledTimes(4);
    expect(actions.trackAllSuggestions).not.toHaveBeenCalled();
    expect(actions.acceptSuggestion).not.toHaveBeenCalled();
    expect(actions.dismissSuggestion).not.toHaveBeenCalled();
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
  });

  it('accepts on an active plan', async () => {
    await render(1);
    actions.acceptSuggestion.mockResolvedValue({ success: true });
    await act(async () => button('Add to tracked prompts').click());
    expect(actions.acceptSuggestion).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(openUpgrade).not.toHaveBeenCalled();
  });
});

describe('SuggestionsCard on a brand without topics', () => {
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name,
    )!;
  // The dialog renders in a portal, outside the card.
  const askedForTopic = () => document.body.textContent?.includes('Add a topic first') ?? false;
  const addTopicHref = () =>
    [...document.body.querySelectorAll('a')]
      .find((a) => a.textContent === 'Add a topic')
      ?.getAttribute('href');
  const noTopics = {
    error: 'Add a topic first: prompts are grouped under topics.',
    code: 'no_topics',
  };

  it('asks for a topic first when Generate Suggestions finds none, and opens Add Topic in place', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_topics' });
    const onAddTopic = vi.fn();
    await render(0, onAddTopic);
    await act(async () => button('Generate Suggestions').click());
    expect(askedForTopic()).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // On the Prompts page a button, not a link: the page switches to its Topics tab.
    const addTopic = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add a topic',
    )!;
    await act(async () => addTopic.click());
    expect(onAddTopic).toHaveBeenCalledTimes(1);
    expect(askedForTopic()).toBe(false);
  });

  it('links to the Topics tab when no page gives a way in', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_topics' });
    await render(0);
    await act(async () => button('Generate Suggestions').click());
    expect(addTopicHref()).toBe('/dashboard/prompts/topics?new=1');
  });

  it('asks for a topic first when Find New Prompts finds none, and keeps the list', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_topics' });
    await render(2);
    await act(async () => button('Find New Prompts').click());
    await findFor('balanced');
    expect(askedForTopic()).toBe(true);
    expect(rows()).toHaveLength(2);
  });

  it('asks for a topic first when adding a suggestion finds none, and keeps it listed', async () => {
    actions.acceptSuggestion.mockResolvedValue(noTopics);
    await render(2);
    await act(async () => button('Add to tracked prompts').click());
    expect(askedForTopic()).toBe(true);
    expect(rows()).toHaveLength(2);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('asks for a topic first when Add All finds none', async () => {
    actions.trackAllSuggestions.mockResolvedValue({ trackedIds: [], skippedIds: [], ...noTopics });
    await render(3);
    await clickAddAll();
    expect(askedForTopic()).toBe(true);
    expect(rows()).toHaveLength(3);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('generates as before once the brand has a topic', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [suggestion(7)] });
    await render(0);
    await act(async () => button('Generate Suggestions').click());
    expect(rows()).toHaveLength(1);
    expect(askedForTopic()).toBe(false);
    expect(toast.success).toHaveBeenCalledWith('Suggestions refreshed');
  });
});

/**
 * A failed generation says why in plain words (apiFailure), never the
 * message production hides: a used-up allowance, a read-only workspace or
 * the demo brand (the upgrade dialog), a role refusal or an outage.
 */
describe('SuggestionsCard — a failed generation', () => {
  const generate = async () => {
    await render(0);
    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Generate Suggestions',
    )!;
    await act(async () => button.click());
  };

  it("says this month's allowance is used up", async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: false,
      failure: 'limit',
      retryable: false,
    });
    await generate();
    expect(toast.error).toHaveBeenCalledWith(
      "You've used this month's allowance. Upgrade, or wait until it resets.",
      expect.objectContaining({ action: expect.objectContaining({ label: 'Upgrade' }) }),
    );
  });

  it('opens the upgrade dialog for a read-only workspace or the demo brand', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: false,
      failure: 'subscription',
      retryable: false,
    });
    await generate();
    expect(openUpgrade).toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says something went wrong for a refusal or an outage, and when the request itself fails', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    await generate();
    expect(toast.error).toHaveBeenLastCalledWith('Something went wrong. Try again.', {});

    act(() => root.unmount());
    root = createRoot(container);
    actions.refreshPromptSuggestions.mockRejectedValue(new Error('masked in production'));
    await generate();
    expect(toast.error).toHaveBeenLastCalledWith('Something went wrong. Try again.', {});
    expect(toast.error).not.toHaveBeenCalledWith('masked in production');
  });
});

describe('SuggestionsCard by role', () => {
  const labels = () =>
    [...container.querySelectorAll('button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent,
    );

  it('shows an analyst Dismiss and Clear All, but no way to add a prompt', async () => {
    viewer.role = 'analyst';
    await render(2);
    expect(labels()).not.toContain('Find New Prompts');
    expect(labels()).not.toContain('Track All');
    expect(labels()).not.toContain('Add to tracked prompts');
    expect(labels()).toContain('Clear All');
    expect(labels().filter((l) => l === 'Dismiss suggestion')).toHaveLength(2);
  });

  it('leaves an agency partner the list to read, without adding or dismissing', async () => {
    viewer.role = 'agency_partner';
    await render(2);
    expect(rows()).toHaveLength(2);
    for (const label of [
      'Track All',
      'Clear All',
      'Add to tracked prompts',
      'Dismiss suggestion',
    ]) {
      expect(labels(), label).not.toContain(label);
    }
  });

  it('tells an analyst who generates suggestions, instead of Generate Suggestions', async () => {
    viewer.role = 'analyst';
    await render(0);
    expect(labels()).not.toContain('Generate Suggestions');
    expect(container.textContent).toContain(
      'Ask an admin or a manager to generate prompt suggestions.',
    );
  });

  it('offers a manager Generate Suggestions on an empty list', async () => {
    viewer.role = 'manager';
    await render(0);
    expect(labels()).toContain('Generate Suggestions');
  });

  it('shows a manager every action', async () => {
    viewer.role = 'manager';
    await render(1);
    for (const label of [
      'Find New Prompts',
      'Track All',
      'Clear All',
      'Add to tracked prompts',
      'Dismiss suggestion',
    ]) {
      expect(labels(), label).toContain(label);
    }
  });
});

/**
 * The new layout (owner, 11 Dec 2026): the search at the right of the
 * title, longer; the language beside the sources; New topics gone to
 * Discover new areas (Find New Topics); the rows scrolling inside the card
 * under their headings, so the title, search and toolbar stay in view.
 */
describe('SuggestionsCard — layout (2026-12-11)', () => {
  const titled = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === text);

  it('switches between the prompts and New topics, the list kept underneath (owner, 27 Dec 2026)', async () => {
    viewer.role = 'manager';
    const onChange = vi.fn();
    const show = (view: 'prompts' | 'topics') =>
      act(async () =>
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <SuggestionsCard
              brandId="b1"
              onAccepted={onAccepted}
              sourceStates={null}
              newTopics={{ view, onChange, count: 10, content: <p data-ideas>Ideas</p> }}
            />
          </NextIntlClientProvider>,
        ),
      );
    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [suggestion(1), suggestion(2)],
      stale: false,
    });
    await show('prompts');
    const views = () => [
      ...container.querySelectorAll<HTMLButtonElement>('[data-slot="suggestions-views"] button'),
    ];
    expect(views().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Prompts2', 'true'],
      ['New topics10', 'false'],
    ]);
    const purpose = () => container.querySelector('[data-slot="suggestions-purpose"]')?.textContent;
    expect(purpose()).toBe(
      'Questions your buyers ask AI. Add one with + and we track it every day.',
    );
    expect(container.querySelector('[data-ideas]')).toBeNull();
    await act(async () => views()[1].click());
    expect(onChange).toHaveBeenCalledWith('topics');

    await show('topics');
    expect(purpose()).toContain("Subjects you don't track yet.");
    expect(container.querySelector('[data-ideas]')).not.toBeNull();
    expect(container.querySelector('[data-slot="suggestions-toolbar"]')).toBeNull();
    // Still there, out of sight, so nothing picked in it is lost.
    const contents = [...container.querySelectorAll('[data-slot="card-content"]')];
    expect(contents.map((el) => el.classList.contains('hidden'))).toEqual([false, true]);
  });

  it('puts the search above the toolbar, the language beside the sources, and no New topics', async () => {
    viewer.role = 'manager';
    await render(3);
    const header = container.querySelector('[data-slot="card-header"]')!;
    const search = header.querySelector('[data-slot="suggestions-search"]')!;
    // A small search button that opens the field (owner, 22 Dec 2026).
    expect(openSearch(search).placeholder).toMatch(/^Search prompts/);
    // On the purpose's row, not in the toolbar below it.
    expect(search.parentElement?.textContent).toContain('Questions your buyers ask AI.');
    const toolbar = header.querySelector('[data-slot="suggestions-toolbar"]')!;
    expect(toolbar.contains(search)).toBe(false);
    // The toolbar's pickers in order: the sources, then the language.
    const pickers = [...toolbar.children].filter((el) =>
      el.matches('[data-slot="select-trigger"], [data-slot="suggestions-language"]'),
    );
    expect(pickers[0].textContent).toContain('All sources');
    expect(pickers[1].getAttribute('data-slot')).toBe('suggestions-language');
    expect(titled('New topics')).toBeUndefined();
    expect(titled('Find New Prompts')?.title).toBe('Get new prompt suggestions');
  });

  it('scrolls the rows inside the card, under headings that stay', async () => {
    await render(3);
    const scroller = container.querySelector<HTMLElement>('[data-slot="suggestions-scroll"]')!;
    expect(scroller.className).toContain('overflow-auto');
    expect(scroller.className).toContain('max-h-[calc(100dvh-12rem)]');
    expect(scroller.querySelectorAll('li')).toHaveLength(3);
    expect(scroller.firstElementChild?.className).toContain('sticky');
    // The toolbar is above it, not in it.
    expect(scroller.querySelector('[data-slot="suggestions-toolbar"]')).toBeNull();
  });
});

describe('SuggestionsCard — shopping questions from the catalog (ECOM-003)', () => {
  const fromCatalog: PromptSuggestion = {
    ...suggestion(2),
    suggestedText: 'best hiking backpacks under $150',
    source: 'catalog',
    sourceData: {
      category: 'Bags > Hiking backpacks',
      products: 18,
      priceLow: 60,
      priceHigh: 180,
      priceUnder: 150,
      currency: 'USD',
    },
  };

  // A buyer question about one of the catalog's top products (AC plan P-8).
  const fromProduct: PromptSuggestion = {
    ...suggestion(3),
    suggestedText: 'Atmos AG 65 vs Deuter Aircontact for a week-long trek',
    topicName: 'Hiking backpacks',
    estVolume: 900,
    source: 'catalog',
    sourceData: {
      product: 'Atmos AG 65',
      productId: '7a1c2b9e-1111-4c3d-8e9f-000000000001',
      productType: 'Backpack',
      category: 'Bags > Hiking backpacks',
      categoryId: '7a1c2b9e-2222-4c3d-8e9f-000000000002',
      cardPrompts: 4,
      orders: 12,
    },
  };

  async function show(
    search = '',
    extra: PromptSuggestion[] = [],
    states: SuggestionSourceStates | null = null,
    list?: PromptSuggestion[],
  ) {
    window.history.replaceState(null, '', `/dashboard/prompts${search}`);
    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: list ?? [suggestion(1), fromCatalog, ...extra],
      stale: false,
    });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard brandId="b1" onAccepted={onAccepted} sourceStates={states} />
        </NextIntlClientProvider>,
      );
    });
  }

  afterEach(() => window.history.replaceState(null, '', '/'));

  // A store whose catalog was read (owner, 2026-12-22).
  const off = {
    configured: false,
    connected: false,
    mapped: false,
    firstDataAt: null,
    lastDataAt: null,
    property: null,
  };
  const store: SuggestionSourceStates = {
    gsc: off,
    ga: off,
    dataForSeo: { configured: false },
    catalog: { sellsOnline: true, connected: true, synced: true },
  };
  const catalogLine = () => container.querySelector('[data-slot="catalog-line"]');

  it('says how many of the list come from the catalog, and Show lists them', async () => {
    await show('', [fromProduct], store);
    expect(catalogLine()?.textContent).toContain(
      '2 suggestions in this list come from your product catalog.',
    );
    const showButton = [...catalogLine()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show',
    )!;
    await act(async () => showButton.click());
    expect(rows()).toHaveLength(2);
    expect(catalogLine()?.querySelector('button')).toBeNull();
  });

  it('says the next list brings them when this one has none, with Find', async () => {
    await show('', [], store, [suggestion(1)]);
    expect(catalogLine()?.textContent).toContain(
      "Your product catalog's questions come with your next list.",
    );
    expect(catalogLine()?.querySelector('button')?.textContent).toBe('Find');
  });

  it('says nothing without a read catalog', async () => {
    await show('', [], {
      ...store,
      catalog: { sellsOnline: true, connected: true, synced: false },
    });
    expect(catalogLine()).toBeNull();
  });

  /** Find New Prompts' first part, in the order shown. */
  const tiles = () =>
    [...document.body.querySelectorAll('[data-slot="find-prompts-start"] [role="menuitem"]')].map(
      (el) => el.textContent,
    );

  it('offers the catalog alone as a source in Find New Prompts, for a store whose catalog was read', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [fromCatalog] });
    const openMenu = async () =>
      act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
          .click(),
      );
    const item = (selector: string) =>
      document.body.querySelector<HTMLElement>(`[role="menuitem"]${selector}`)!;

    await show('', [], { ...store, catalog: { ...store.catalog!, synced: false } });
    await openMenu();
    const before = document.body.querySelector('[data-slot="find-prompts-source"]')!;
    expect(before.textContent).not.toContain('Catalog only');
    // Its pages, though it has no Analytics.
    expect(tiles()).toEqual([
      'DataPick a source',
      'TopicsPick topics',
      'PagesPick your URLs',
      'KeywordsPaste or upload',
    ]);
    await act(async () => root.unmount());
    root = createRoot(container);

    await show('', [], store);
    await openMenu();
    const source = document.body.querySelector('[data-slot="find-prompts-source"]')!;
    expect(source.textContent).toContain('All sources');
    expect(source.textContent).toContain('Catalog only');
    expect(tiles()).toEqual([
      'DataPick a source',
      'TopicsPick topics',
      'ProductsPick from catalog',
      'KeywordsPaste or upload',
    ]);
    await act(async () => item('[data-source="catalog"]').click());
    // Picking where from leaves the menu open, for the stage.
    await findFor('balanced');
    expect(actions.refreshPromptSuggestions).toHaveBeenLastCalledWith(
      'b1',
      undefined,
      'balanced',
      100,
      { source: 'catalog' },
    );
  });

  it('offers a site without a catalog its pages, and no Catalog only', async () => {
    const ga = {
      ...off,
      configured: true,
      connected: true,
      mapped: true,
      firstDataAt: '2026-12-01',
    };
    await show('', [], {
      ...store,
      ga,
      catalog: { sellsOnline: false, connected: false, synced: false },
    });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    const source = document.body.querySelector('[data-slot="find-prompts-source"]')!;
    expect(source.textContent).toContain('All sources');
    expect(source.textContent).not.toContain('Catalog only');
    expect(tiles()).toEqual([
      'DataPick a source',
      'TopicsPick topics',
      'PagesPick your URLs',
      'KeywordsPaste or upload',
    ]);
    // The data sets are shown as coming, not to be picked.
    const soon = source.querySelector('[data-source="data_sets"]')!;
    expect(soon.textContent).toBe('Ansvisor Prompt Data SetsSoon');
    expect(soon.getAttribute('aria-disabled')).toBe('true');
    // Data is where the menu starts, and picking it leaves the menu open.
    const data = document.body.querySelector<HTMLElement>('[data-action="suggestions.startData"]')!;
    expect(data.getAttribute('aria-current')).toBe('true');
    await act(async () => data.click());
    expect(tiles()).toHaveLength(4);
    // Pages opens the window to pick them in.
    await act(async () =>
      document.body.querySelector<HTMLElement>('[data-action="suggestions.openPicks"]')!.click(),
    );
    expect(document.querySelector('[data-slot="suggestion-picks"]')?.textContent).toContain(
      'Pages (0)',
    );
  });

  it('offers each data source with its count, and why one is off behind its (i)', async () => {
    actions.getSuggestionSourceCounts.mockResolvedValue({
      gap: 12,
      gsc: null,
      ga: 0,
      fanout: 214,
      followUp: 6,
      pending: [],
    });
    const ga = { ...off, configured: true, connected: true, mapped: true };
    await show('', [], { ...store, ga });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    const row = (source: string) =>
      document.body.querySelector<HTMLElement>(`[data-source="${source}"]`)!;
    // Search Console isn't mapped: not offered, and says so.
    expect(row('gsc').getAttribute('role')).toBeNull();
    expect(row('gsc').textContent).toContain('Not connected');
    // Analytics is, with nothing left.
    expect(row('ga').getAttribute('role')).toBeNull();
    expect(row('ga').textContent).toContain('None yet');
    expect(row('fanout').getAttribute('role')).toBe('menuitem');
    expect(row('fanout').textContent).toContain('ChatGPT fan-outs');
    expect(row('gap').getAttribute('role')).toBe('menuitem');
    expect(row('gap').textContent).toBe('GapsNew12 to close');
    expect(row('fanout').textContent).toContain('214 searches');
    expect(row('follow_up').textContent).toContain('6 questions');
    expect(actions.getSuggestionSourceCounts).toHaveBeenCalledWith('b1');
  });

  it('shows the counts it has at once, and asks again for the ones still being made', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const counts = { gap: 12, gsc: null, ga: null, followUp: 6, dataSets: null };
      actions.getSuggestionSourceCounts
        .mockResolvedValueOnce({ ...counts, fanout: null, pending: ['fanout'] })
        .mockResolvedValueOnce({ ...counts, fanout: 214, pending: [] });
      await show('', [], store);
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
          .click(),
      );
      const row = (source: string) =>
        document.body.querySelector<HTMLElement>(`[data-source="${source}"]`)!;
      expect(row('gap').textContent).toContain('12 to close');
      expect(row('gap').querySelector('[data-slot="source-counting"]')).toBeNull();
      // Still counted: it can be picked, with a bar where its count goes.
      expect(row('fanout').getAttribute('role')).toBe('menuitem');
      expect(row('fanout').querySelector('[data-slot="source-counting"]')).not.toBeNull();

      await act(async () => vi.advanceTimersByTimeAsync(4000));
      expect(row('fanout').textContent).toContain('214 searches');
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      expect(actions.getSuggestionSourceCounts).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the stages in view with the button, under the sources that scroll', async () => {
    await show('', [], store);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    const foot = document.body.querySelector<HTMLElement>('[data-slot="find-prompts-foot"]')!;
    expect(foot.className).toContain('sticky');
    expect(foot.querySelectorAll('[data-stage]')).toHaveLength(4);
    expect(foot.querySelector('[data-action="suggestions.startFind"]')).not.toBeNull();
    expect(foot.querySelector('[data-source]')).toBeNull();
    // How many comes after the stages, above the button.
    expect(
      [
        ...foot.querySelectorAll(
          '[data-slot="find-prompts-stage"], [data-slot="find-prompts-count"], [data-action="suggestions.startFind"]',
        ),
      ].map((el) => el.getAttribute('data-slot')),
    ).toEqual(['find-prompts-stage', 'find-prompts-count', 'dropdown-menu-item']);
  });

  it.each([
    [1, '1 new search'],
    [8, '8 new searches'],
  ])('names Google Search Console, with %i as %s', async (n, label) => {
    actions.getSuggestionSourceCounts.mockResolvedValue({
      gap: null,
      gsc: n,
      ga: null,
      fanout: null,
      followUp: null,
      pending: [],
    });
    const gsc = { ...off, configured: true, connected: true, mapped: true };
    await show('', [], { ...store, gsc });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    const row = document.body.querySelector<HTMLElement>('[data-source="gsc"]')!;
    expect(row.getAttribute('role')).toBe('menuitem');
    expect(row.textContent).toBe(`Google Search Console${label}`);
  });

  it('brings ChatGPT fan-outs in as searched, with no stage to pick', async () => {
    actions.getSuggestionSourceCounts.mockResolvedValue({
      gap: null,
      gsc: null,
      ga: null,
      fanout: 12,
      followUp: null,
      pending: [],
    });
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [] });
    await show('', [], store);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    await act(async () =>
      document.body.querySelector<HTMLElement>('[role="menuitem"][data-source="fanout"]')!.click(),
    );
    expect(document.body.querySelector('[data-stage="balanced"]')).toBeNull();
    const fanout = document.body.querySelector('[data-slot="find-prompts-fanout"]')!;
    expect(fanout.textContent).toContain('How should they come in?');
    expect(fanout.textContent).toContain('Skips prompts you track');
    await act(async () =>
      document.body
        .querySelector<HTMLElement>('[data-action="suggestions.fanoutAsSearched"]')!
        .click(),
    );
    expect(actions.refreshPromptSuggestions).toHaveBeenLastCalledWith(
      'b1',
      undefined,
      undefined,
      100,
      { source: 'fanout' },
    );
  });

  describe('Ansvisor Prompt Data Sets', () => {
    const sets = [
      { industry: 'Education', prompts: 412 },
      { industry: 'Fashion & Apparel', prompts: 380 },
    ];
    const none = { gap: null, gsc: null, ga: null, fanout: null, followUp: null, pending: [] };
    const row = () => document.body.querySelector<HTMLElement>('[data-source="data_sets"]')!;
    const industry = () =>
      document.body.querySelector<HTMLElement>('[data-slot="data-set-industry"]');
    const open = async (own: string | null) => {
      actions.getSuggestionSourceCounts.mockResolvedValue({ ...none, dataSets: { own, sets } });
      actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [] });
      await show('', [], store);
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
          .click(),
      );
    };
    const find = async () =>
      act(async () =>
        [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
          .find((el) => el.textContent === 'Find prompts')!
          .click(),
      );

    it("finds prompts for the brand's own industry", async () => {
      await open('Education');
      expect(row().getAttribute('role')).toBe('menuitem');
      expect(row().textContent).toBe('Ansvisor Prompt Data SetsNew');
      expect(industry()).toBeNull();
      await act(async () => row().click());
      expect(industry()!.textContent).toBe('IndustryEducation412 prompts');
      await find();
      expect(actions.refreshPromptSuggestions.mock.lastCall!.at(-1)).toEqual({
        source: 'data_set',
        industry: 'Education',
      });
    });

    it('asks for an industry first when the brand’s own has no set', async () => {
      await open('Real Estate');
      expect(row().textContent).toBe('Ansvisor Prompt Data SetsNew');
      await act(async () => row().click());
      expect(industry()!.textContent).toBe('IndustryPick an industry');
      await find();
      expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
      // The industries that have one are open under the line, and picking is enough.
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
          .click(),
      );
      await act(async () =>
        [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
          .find((el) => el.textContent === 'Fashion & Apparel')!
          .click(),
      );
      expect(industry()!.textContent).toBe('IndustryFashion & Apparel380 prompts');
      await find();
      expect(actions.refreshPromptSuggestions.mock.lastCall!.at(-1)).toEqual({
        source: 'data_set',
        industry: 'Fashion & Apparel',
      });
    });
  });

  it('says so when the picked source has nothing new', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_source_data' });
    await show('', [], store);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    await act(async () =>
      document.body.querySelector<HTMLElement>('[role="menuitem"][data-source="fanout"]')!.click(),
    );
    await act(async () =>
      document.body
        .querySelector<HTMLElement>('[data-action="suggestions.fanoutAsSearched"]')!
        .click(),
    );
    expect(toast.error).toHaveBeenLastCalledWith('That source has nothing new to suggest yet.');
  });

  it('shows the gap a suggestion came from and that its keyword is rising', async () => {
    const gap: PromptSuggestion = {
      ...suggestion(4),
      source: 'gap',
      sourceData: {
        promptId: 'p1',
        gapPrompt: 'Best running shoes for daily use',
        answers: 6,
        brandAnswers: 0,
        rivalAnswers: 5,
        rivals: ['Rival One', 'Rival Two'],
        rising: { keyword: 'daily running shoes', change: 34 },
      },
    };
    await show('?source=gap', [gap]);
    expect(container.textContent).toContain('Rivals 5/6 · You 0/6');
    const tip = async (label: string) => {
      const badge = [...container.querySelectorAll<HTMLElement>('[tabindex="0"]')].find(
        (el) => el.textContent === label,
      )!;
      await act(async () => badge.focus());
      const text = document.body.querySelector('[role="tooltip"]')!.textContent;
      await act(async () => badge.blur());
      return text;
    };
    expect(await tip('Gap')).toBe(
      'On “Best running shoes for daily use”, 5 of 6 AI answers in the last 14 days named rivals (Rival One, Rival Two), and 0 named you. This asks a nearby need another way.',
    );
    expect(await tip('Rising')).toBe(
      'Rising on Google Trends: interest in “daily running shoes” is up 34% over the last 12 months.',
    );
  });

  it('marks a fan-out search as ChatGPT ran it, with no Ansvisor Agents label', async () => {
    const fanout: PromptSuggestion = {
      ...suggestion(4),
      suggestedText: 'best ultralight tent',
      reason: null,
      source: 'fanout',
      sourceData: {
        query: 'best ultralight tent',
        answers: 9,
        prompts: 3,
        examplePrompt: 'what tent for a solo hike',
      },
    };
    await show('?source=fanout', [fanout]);
    const list = [...rows()];
    expect(list).toHaveLength(1);
    const text = list[0].textContent ?? '';
    expect(text).toContain('ChatGPT fan-outs');
    expect(text).toContain('Searched in 9 answers');
    expect(text).toContain('Searched for “what tent for a solo hike” and 2 more prompts');
    expect(text).not.toContain('Ansvisor Agents');
    expect(text).toContain('High frequency');
  });

  it('marks only a fan-out searched in five answers or more High frequency', async () => {
    const fanout = (n: number, answers: number): PromptSuggestion => ({
      ...suggestion(n),
      reason: null,
      source: 'fanout',
      sourceData: { query: `tent ${n}`, answers, prompts: 1, examplePrompt: null },
    });
    await show('?source=fanout', [fanout(4, 5), fanout(5, 4)]);
    expect([...rows()].map((row) => !!row.querySelector('[data-slot="high-frequency"]'))).toEqual([
      true,
      false,
    ]);
  });

  it('lists fifty rows a page, numbered on, with a list’s heading on each page', async () => {
    window.localStorage.removeItem('ansvisor.suggestions.pageSize');
    const list = Array.from({ length: 120 }, (_, i) => ({
      ...suggestion(i + 1),
      generatedAt: i < 60 ? '2026-12-28T10:00:00.000Z' : '2026-12-27T10:00:00.000Z',
    }));
    await show('', [], null, list);
    const items = () => container.querySelectorAll('li.grid');
    const headings = () =>
      [...container.querySelectorAll('[data-slot="suggestion-batch"]')].map((h) => h.textContent);
    const pager = () => container.querySelector('[data-slot="table-pager"]')!;
    const next = () =>
      [...pager().querySelectorAll('button')].find((b) => b.textContent === 'Next')!;
    expect(items()).toHaveLength(50);
    expect(pager().textContent).toContain('1–50 of 120');
    expect(headings()).toHaveLength(1);

    await act(async () => next().click());
    expect(items()).toHaveLength(50);
    expect(items()[0].textContent).toContain('51');
    // The newest list goes on, then the earlier one starts.
    expect(headings()).toHaveLength(2);
    await act(async () => next().click());
    expect(items()).toHaveLength(20);
    expect(next().disabled).toBe(true);
  });

  it('says so when the catalog has nothing to write from', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_catalog' });
    await show('', [], store);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    await findFor('balanced');
    expect(toast.error).toHaveBeenLastCalledWith(
      'Your catalog has nothing to write suggestions from yet.',
    );
  });

  it('lists the catalog ones under From your data', async () => {
    await show('?source=data');
    expect([...rows()].map((li) => li.textContent)).toEqual([
      expect.stringContaining('best hiking backpacks under $150'),
    ]);
  });

  it('marks a suggestion drawn from the catalog as Product catalog', async () => {
    await show();
    const [plain, shopping] = [...rows()];
    expect(plain.textContent).not.toContain('Product catalog');
    expect(shopping.textContent).toContain('Product catalog');
    expect(shopping.textContent).toContain('Ansvisor Agents');
  });

  it('lists only the shopping questions on ?source=shopping', async () => {
    await show('?source=shopping');
    expect([...rows()].map((li) => li.textContent)).toEqual([
      expect.stringContaining('best hiking backpacks under $150'),
    ]);
    expect(container.textContent).toContain('Shopping');
  });

  it('shows the category a shopping question came from on its row', async () => {
    await show();
    const shopping = rows()[1];
    // Read by its attribute: the DOM's selector parser takes a ">" in one as a combinator.
    const chip = [...shopping.querySelectorAll('[title]')].find(
      (el) => el.getAttribute('title') === 'Category from your catalog: Bags > Hiking backpacks',
    );
    expect(chip?.textContent).toBe('Bags > Hiking backpacks');
  });

  it('shows the product a buyer question is about, with its topic', async () => {
    await show('', [fromProduct]);
    const product = rows()[2];
    const chip = product.querySelector('[title="Product from your catalog: Atmos AG 65"]');
    expect(chip?.textContent).toBe('Atmos AG 65');
    expect(product.textContent).toContain('Hiking backpacks');
    expect(product.textContent).toContain('Product catalog');
    // Its category isn't shown as well: the product says more.
    expect(product.querySelector('[title^="Category from your catalog"]')).toBeNull();
  });

  it('lists a product’s questions among the shopping ones', async () => {
    await show('?source=shopping', [fromProduct]);
    expect([...rows()].map((li) => li.textContent)).toEqual([
      expect.stringContaining('best hiking backpacks under $150'),
      expect.stringContaining('Atmos AG 65 vs Deuter Aircontact'),
    ]);
  });
});

describe('SuggestionsCard — opened again', () => {
  it('shows the last list at once, then reads it anew without a spinner', async () => {
    await render(3);
    expect(rows()).toHaveLength(3);
    act(() => root.unmount());
    root = createRoot(container);
    // The next read hangs: what shows is the list kept from the last visit.
    let answer: (value: unknown) => void = () => {};
    actions.getPromptSuggestions.mockReturnValue(new Promise((r) => (answer = r)));
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <SuggestionsCard brandId="b1" onAccepted={onAccepted} sourceStates={null} />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    expect(rows()).toHaveLength(3);
    expect(actions.getPromptSuggestions).toHaveBeenCalledTimes(2);
    await act(async () => {
      answer({ ok: true, suggestions: [suggestion(1)], stale: false });
    });
    expect(rows()).toHaveLength(1);
  });
});

describe('SuggestionsCard — a failed read', () => {
  async function mount() {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard brandId="b1" onAccepted={onAccepted} sourceStates={null} />
        </NextIntlClientProvider>,
      );
    });
  }
  const retryButton = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry');

  afterEach(() => vi.useRealTimers());

  it('tries once more by itself when the API did not answer, and lists what comes back', async () => {
    vi.useFakeTimers();
    actions.getPromptSuggestions
      .mockResolvedValueOnce({ ok: false, failure: 'failed', retryable: true })
      .mockResolvedValueOnce({ ok: true, suggestions: [suggestion(1)], stale: false });
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(actions.getPromptSuggestions).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(1);
    expect(container.textContent).not.toContain("Couldn't load suggestions");
  });

  it("says the API is not answering in plain words, never React's hidden message, and Retry reads again", async () => {
    vi.useFakeTimers();
    actions.getPromptSuggestions.mockResolvedValue({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(actions.getPromptSuggestions).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Couldn't load suggestions");
    expect(container.textContent).toContain("Ansvisor isn't answering right now.");
    expect(container.textContent).not.toContain('Minified React error');

    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [suggestion(1), suggestion(2)],
      stale: false,
    });
    await act(async () => {
      retryButton()!.click();
    });
    expect(rows()).toHaveLength(2);
  });

  it('says why when trying again would not help, without retrying by itself', async () => {
    actions.getPromptSuggestions.mockResolvedValue({
      ok: false,
      failure: 'workspace',
      retryable: false,
    });
    await mount();
    expect(actions.getPromptSuggestions).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("This brand isn't in your workspace.");
    expect(retryButton()).toBeDefined();
  });

  it('reads a server action that threw on its way as no answer', async () => {
    vi.useFakeTimers();
    actions.getPromptSuggestions.mockRejectedValue(new Error('Minified React error #441'));
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(container.textContent).toContain("Ansvisor isn't answering right now.");
    expect(container.textContent).not.toContain('Minified React error');
  });
});

describe('SuggestionsCard — ChatGPT Business Hub topics (Business Hub plan, PR 6)', () => {
  const fromHub = (n: number, topic = 'office coffee subscriptions'): PromptSuggestion => ({
    ...suggestion(n),
    suggestedText: `Hub prompt ${n}`,
    topicName: 'Coffee Subscriptions',
    reason: `From ChatGPT Business Hub: real ChatGPT conversations citing your site are about “${topic}”.`,
    source: 'business_hub',
    sourceData: { topic, periodEnd: '2026-11-09', enteredAt: '2026-11-11T09:00:00.000Z' },
  });
  const button = (name: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    );
  const dialogOpen = () =>
    document.body.textContent?.includes('Suggest prompts from ChatGPT Business Hub') ?? false;

  async function show({
    search = '',
    list = [suggestion(1), fromHub(2)],
    businessHub = true,
  }: { search?: string; list?: PromptSuggestion[]; businessHub?: boolean } = {}) {
    window.history.replaceState(null, '', `/dashboard/prompts${search}`);
    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: list,
      stale: false,
      businessHub,
    });
    // A fresh card each time, as on opening the page: the link is read on mount.
    mounts += 1;
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard key={mounts} brandId="b1" onAccepted={onAccepted} sourceStates={null} />
        </NextIntlClientProvider>,
      );
    });
  }
  let mounts = 0;

  function type(input: HTMLInputElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  beforeEach(() => {
    quota.getLocationQuota.mockResolvedValue({
      maxPrompts: 50,
      used: 47,
      planId: 'starter',
      planName: 'Starter',
    });
  });
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('offers From ChatGPT Business Hub to admins and managers, only while it is on', async () => {
    await show();
    expect(button('From ChatGPT Business Hub')).toBeDefined();

    await show({ businessHub: false });
    expect(button('From ChatGPT Business Hub')).toBeUndefined();

    viewer.role = 'analyst';
    await show();
    expect(button('From ChatGPT Business Hub')).toBeUndefined();
  });

  it('offers it on an empty list too', async () => {
    await show({ list: [] });
    expect(button('Generate Suggestions')).toBeDefined();
    expect(button('From ChatGPT Business Hub')).toBeDefined();
  });

  it('marks a Business Hub suggestion with its badge, beside Ansvisor Agents', async () => {
    await show();
    const [plain, hub] = [...rows()];
    expect(plain.textContent).not.toContain('ChatGPT Business Hub');
    expect(hub.textContent).toContain('ChatGPT Business Hub');
    expect(hub.textContent).toContain('Ansvisor Agents');
  });

  it('lists only the Business Hub ones under their filter, and never under Ansvisor Agents only', async () => {
    await show({ search: '?source=business_hub' });
    expect([...rows()].map((li) => li.textContent)).toEqual([
      expect.stringContaining('Hub prompt 2'),
    ]);

    await show({ search: '?source=agents' });
    expect([...rows()].map((li) => li.textContent)).toEqual([expect.stringContaining('Prompt 1')]);
  });

  it('opens the dialog from ?source=business_hub&hub=1, with how many more prompts the plan tracks', async () => {
    await show({ search: '?source=business_hub&hub=1' });
    expect(dialogOpen()).toBe(true);
    expect(document.body.textContent).toContain('You can track 3 more prompts on your plan.');
    expect(document.body.querySelectorAll('input[id^="business-hub-topic-"]')).toHaveLength(5);
  });

  it('does not open it from the link for an analyst', async () => {
    viewer.role = 'analyst';
    await show({ search: '?source=business_hub&hub=1' });
    expect(dialogOpen()).toBe(false);
  });

  it('sends the topics given, says what it did, and lists the new ones under their filter', async () => {
    actions.suggestPromptsFromBusinessHub.mockResolvedValue({
      ok: true,
      result: {
        added: 2,
        alreadyTracked: 1,
        alreadySuggested: 0,
        topics: [
          { topic: 'decaf beans', added: 2, matchedTopic: null },
          { topic: 'office coffee', added: 0, matchedTopic: 'Coffee Subscriptions' },
        ],
        suggestions: [fromHub(8, 'decaf beans'), fromHub(9, 'decaf beans')],
      },
    });
    await show();
    await act(async () => button('From ChatGPT Business Hub')!.click());
    const inputs = document.body.querySelectorAll<HTMLInputElement>(
      'input[id^="business-hub-topic-"]',
    );
    await act(async () => {
      type(inputs[0], ' decaf beans ');
      type(inputs[2], 'office coffee');
    });
    await act(async () => button('Suggest prompts')!.click());

    expect(actions.suggestPromptsFromBusinessHub).toHaveBeenCalledWith('b1', [
      'decaf beans',
      'office coffee',
    ]);
    expect(document.body.textContent).toContain(
      '2 new suggestions, listed under ChatGPT Business Hub',
    );
    expect(document.body.textContent).toContain(
      'Left out: 1 already tracked, 0 already suggested.',
    );
    expect(document.body.textContent).toContain('2 prompts, new topic');
    expect(document.body.textContent).toContain('nothing new under Coffee Subscriptions');
    expect([...rows()].map((li) => li.textContent)).toEqual([
      expect.stringContaining('Hub prompt 8'),
      expect.stringContaining('Hub prompt 9'),
      expect.stringContaining('Hub prompt 2'),
    ]);
  });

  it('sends nothing without a topic', async () => {
    await show();
    await act(async () => button('From ChatGPT Business Hub')!.click());
    expect(button('Suggest prompts')!.disabled).toBe(true);
    expect(actions.suggestPromptsFromBusinessHub).not.toHaveBeenCalled();
  });

  it('asks for a topic first on a brand without one', async () => {
    actions.suggestPromptsFromBusinessHub.mockResolvedValue({ ok: false, failure: 'no_topics' });
    await show();
    await act(async () => button('From ChatGPT Business Hub')!.click());
    const [first] = document.body.querySelectorAll<HTMLInputElement>(
      'input[id^="business-hub-topic-"]',
    );
    await act(async () => type(first, 'decaf beans'));
    await act(async () => button('Suggest prompts')!.click());
    expect(dialogOpen()).toBe(false);
    expect(document.body.textContent).toContain('Add a topic first');
  });
});

/**
 * A suggestion's text can be edited before it is added (moved from the
 * brand's Manage prompts page): the pencil opens an input, Enter keeps the
 * change and Esc drops it; + and Add All then save the edited text. Generate
 * by topic opens from the card, for admins and managers.
 */
describe('SuggestionsCard — editing before adding', () => {
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name,
    );
  const rowText = (n: number) => rows()[n].querySelector('p')!.textContent;
  function type(input: HTMLInputElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function edit(n: number, text: string, key: 'Enter' | 'Escape' = 'Enter') {
    await act(async () => button(`Edit “Prompt ${n}” before adding`)!.click());
    const input = container.querySelector<HTMLInputElement>('li input')!;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe(`Prompt ${n}`);
    await act(async () => type(input, text));
    await act(async () => {
      if (key === 'Enter') input.form!.requestSubmit();
      else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
  }

  it('keeps an edited text, and + adds it as edited', async () => {
    await render(2);
    await edit(1, '  Prompt one,   better  ');
    expect(container.querySelector('li input')).toBeNull();
    expect(rowText(0)).toBe('Prompt one, betterEdited');
    actions.acceptSuggestion.mockResolvedValue({ promptId: 'p1' });
    await act(async () =>
      rows()[0].querySelector<HTMLButtonElement>('[aria-label="Add to tracked prompts"]')!.click(),
    );
    expect(actions.acceptSuggestion).toHaveBeenCalledExactlyOnceWith(
      's1',
      expect.objectContaining({ platforms: expect.any(Array), text: 'Prompt one, better' }),
    );
  });

  it('drops the change on Esc, and + adds the suggestion as written', async () => {
    await render(1);
    await edit(1, 'Something else', 'Escape');
    expect(container.querySelector('li input')).toBeNull();
    expect(rowText(0)).toBe('Prompt 1');
    actions.acceptSuggestion.mockResolvedValue({ promptId: 'p1' });
    await act(async () => button('Add to tracked prompts')!.click());
    expect(actions.acceptSuggestion).toHaveBeenCalledExactlyOnceWith(
      's1',
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
  });

  it('won’t keep an empty text', async () => {
    await render(1);
    await act(async () => button('Edit “Prompt 1” before adding')!.click());
    const input = container.querySelector<HTMLInputElement>('li input')!;
    await act(async () => type(input, '   '));
    expect(button('Keep this text')!.disabled).toBe(true);
    await act(async () => input.form!.requestSubmit());
    expect(container.querySelector('li input')).not.toBeNull();
  });

  it('Add All adds the edited ones as edited and the rest as written', async () => {
    await render(3);
    await edit(2, 'Prompt two, edited');
    actions.trackAllSuggestions.mockResolvedValue({ trackedIds: ids(1, 3), skippedIds: [] });
    await clickAddAll();
    expect(actions.trackAllSuggestions).toHaveBeenCalledExactlyOnceWith(ids(1, 3), {
      ...ALL_PLATFORMS,
      texts: { s2: 'Prompt two, edited' },
      start: true,
    });
  });

  it('finds an edited suggestion by its new words', async () => {
    await render(2);
    await edit(1, 'decaf beans delivered');
    const search = openSearch(container);
    await act(async () => type(search, 'decaf'));
    expect(rows()).toHaveLength(1);
  });

  it('gives no pencil to those who can’t add prompts', async () => {
    viewer.role = 'analyst';
    await render(2);
    expect(button('Edit “Prompt 1” before adding')).toBeUndefined();
    expect(button('Find New Prompts')).toBeUndefined();
    viewer.role = 'member';
    await render(2);
    expect(button('Edit “Prompt 1” before adding')).toBeUndefined();
  });

  const topicRow = () =>
    document.body.querySelector<HTMLElement>('[data-action="suggestions.openByTopic"]');

  it('opens Generate by topic from Find New Prompts and from an empty list', async () => {
    await render(2);
    expect(button('By topic')).toBeUndefined();
    await act(async () => button('Find New Prompts')!.click());
    expect(topicRow()!.textContent).toBe('TopicsPick topics');
    await act(async () => topicRow()!.click());
    expect(document.body.querySelector('[data-slot="find-prompts-stage"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Generate prompts by topic',
    );
    expect(topicActions.getTopics).toHaveBeenCalledWith('b1');

    act(() => root.unmount());
    root = createRoot(container);
    await render(0);
    expect(button('Generate by topic')).toBeDefined();
  });

  it('opens the upgrade dialog from Generate by topic on a read-only workspace', async () => {
    isLocked = true;
    await render(0, undefined, { everGenerated: true });
    await act(async () => button('Generate by topic')!.click());
    expect(openUpgrade).toHaveBeenCalledWith('Generating prompts needs a plan');
    expect(topicActions.getTopics).not.toHaveBeenCalled();
  });
});

describe('the first list', () => {
  it('writes the first list by itself on a first visit, and says so while it does', async () => {
    let finish: (value: unknown) => void = () => {};
    actions.refreshPromptSuggestions.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(0, undefined, { everGenerated: false });
    expect(actions.refreshPromptSuggestions).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Writing your first suggestions');
    await act(async () => {
      finish({ ok: true, suggestions: [suggestion(1), suggestion(2)] });
    });
    expect(toast.success).toHaveBeenCalledWith('Your first suggestions are ready');
    expect(rows().length).toBe(2);
    // Not asked for: the list filled up later stays on every stage.
    expect(lastStage.writeLastSuggestionStage).not.toHaveBeenCalled();
  });

  it('leaves a brand that already had a list to click', async () => {
    await render(0, undefined, { everGenerated: true });
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
  });

  it("doesn't write it for an analyst", async () => {
    viewer.role = 'analyst';
    await render(0, undefined, { everGenerated: false });
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
  });

  it("doesn't write it in a read-only workspace", async () => {
    isLocked = true;
    await render(0, undefined, { everGenerated: false });
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
  });

  it("doesn't open the topic dialog unasked when the brand has no topic yet", async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'no_topics' });
    await render(0, undefined, { everGenerated: false });
    expect(actions.refreshPromptSuggestions).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});

/**
 * The list filled up again as it runs low (owner, 2026-12-14): once adding
 * leaves fewer than 20, the API is asked once a visit; it writes a new batch
 * around the ones waiting, at most once a day.
 */
describe('SuggestionsCard — the list filled up as it runs low', () => {
  const addFirst = async () => {
    actions.acceptSuggestion.mockResolvedValue({ promptId: 'p1' });
    await act(async () =>
      rows()[0].querySelector<HTMLButtonElement>('[aria-label="Add to tracked prompts"]')!.click(),
    );
  };

  it('asks once adding leaves fewer than 20, and lists the new ones with the ones waiting', async () => {
    await render(20);
    expect(actions.topUpPromptSuggestions).not.toHaveBeenCalled();
    actions.topUpPromptSuggestions.mockResolvedValue({
      ok: true,
      refreshed: true,
      suggestions: [
        suggestion(101),
        suggestion(102),
        ...Array.from({ length: 19 }, (_, i) => suggestion(i + 2)),
      ],
    });

    await addFirst();

    // No list asked for yet: the API writes for every stage.
    expect(actions.topUpPromptSuggestions).toHaveBeenCalledExactlyOnceWith(
      'b1',
      undefined,
      undefined,
    );
    expect(rows()).toHaveLength(21);
    expect(toast.success).toHaveBeenCalledWith('2 new suggestions added to your list');
  });

  it('asks once a visit, and not before anything is added', async () => {
    await render(5);
    expect(actions.topUpPromptSuggestions).not.toHaveBeenCalled();

    await addFirst();
    await addFirst();

    expect(actions.topUpPromptSuggestions).toHaveBeenCalledTimes(1);
    // Not due on the server: nothing is said.
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('new suggestion'));
  });

  it('leaves a list of 20 or more after adding as it is', async () => {
    await render(21);
    await addFirst();
    expect(actions.topUpPromptSuggestions).not.toHaveBeenCalled();
  });

  it('keeps one added while the new ones were written off the list', async () => {
    await render(3);
    let finish: (value: unknown) => void = () => {};
    actions.topUpPromptSuggestions.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await addFirst();
    expect(actions.topUpPromptSuggestions).toHaveBeenCalledTimes(1);
    // s2 is added while the API writes; its answer still lists it.
    await addFirst();
    await act(async () => {
      finish({
        ok: true,
        refreshed: true,
        suggestions: [suggestion(101), suggestion(2), suggestion(3)],
      });
    });
    expect([...rows()].map((r) => r.textContent).join()).not.toContain('Prompt 2');
    expect(rows()).toHaveLength(2);
  });

  it('fills it up for the stage last picked in Find New Prompts (owner, 2026-12-15)', async () => {
    await render(3);
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: Array.from({ length: 20 }, (_, i) => suggestion(i + 1)),
    });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );
    await findFor('choose');
    expect(actions.refreshPromptSuggestions).toHaveBeenCalledWith(
      'b1',
      undefined,
      'choose',
      100,
      undefined,
    );
    expect(lastStage.writeLastSuggestionStage).toHaveBeenCalledExactlyOnceWith('b1', 'choose');

    await addFirst();

    expect(actions.topUpPromptSuggestions).toHaveBeenCalledExactlyOnceWith(
      'b1',
      undefined,
      'choose',
    );
  });

  it('follows the stage picked on an earlier visit, Mixed included', async () => {
    lastStage.kept.set('b1', 'balanced');
    await render(5);
    await addFirst();
    expect(actions.topUpPromptSuggestions).toHaveBeenCalledExactlyOnceWith(
      'b1',
      undefined,
      'balanced',
    );
  });
});

/**
 * The language new suggestions are written in: the brand's, unless another
 * is picked beside the button, such as after a setup in the wrong one.
 */
describe('SuggestionsCard — the language suggestions are written in', () => {
  const pick = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (el as HTMLElement).click();
    });
  };
  const picker = () => container.querySelector('[data-slot="suggestions-language"]')!;
  const generate = () =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Generate Suggestions',
    )!;

  beforeEach(() => {
    useBrandStore.setState({ brands: [{ id: 'b1', language: 'en' } as Brand] });
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [suggestion(7)] });
  });
  afterEach(() => useBrandStore.setState({ brands: [] }));

  it("starts on the brand's language and asks for no other", async () => {
    await render(0);
    expect(picker().textContent).toContain('English (en)');
    await act(async () => generate().click());
    expect(actions.refreshPromptSuggestions).toHaveBeenCalledWith(
      'b1',
      undefined,
      'balanced',
      100,
      undefined,
    );
  });

  it('writes the next list in the language picked', async () => {
    await render(0);
    await pick(picker());
    const turkish = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'Turkish (tr)',
    )!;
    await act(async () => {
      turkish.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await pick(turkish);
    expect(picker().textContent).toContain('Turkish (tr)');
    await act(async () => generate().click());
    expect(actions.refreshPromptSuggestions).toHaveBeenCalledWith(
      'b1',
      'tr',
      'balanced',
      100,
      undefined,
    );
  });

  it('is not offered to those who cannot generate suggestions', async () => {
    viewer.role = 'analyst';
    await render(3);
    expect(container.querySelector('[data-slot="suggestions-language"]')).toBeNull();
  });
});

/**
 * Prompt suggestions by funnel stage (owner, 2026-12-11): Find New Prompts
 * asks which prompts to find, Mixed (a third of each stage, recommended)
 * first, then one stage alone, each with who asks it and an example; an (i)
 * says what TOFU, MOFU and BOFU are. Every other way to a new list asks for
 * Mixed too, so each new suggestion wears its stage.
 */
describe('SuggestionsCard — your own keywords (00731)', () => {
  const entries = () => [
    ...document.body.querySelectorAll<HTMLElement>('[data-action="suggestions.openKeywords"]'),
  ];
  const shown = () => document.body.querySelector('[data-slot="keyword-window"]')?.textContent;
  const openMenu = () =>
    act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="suggestions.findPrompts"]')!
        .click(),
    );

  it('opens from Find New Prompts’ menu, and closes the menu', async () => {
    await render(2);
    // The one way in: no button of its own.
    expect(entries()).toHaveLength(0);
    await openMenu();
    const [row] = entries();
    expect(row.textContent).toContain('Keywords');
    expect(row.textContent).toContain('Paste or upload');
    // In the menu's first part, before the one that starts a search.
    const start = row.closest('[data-slot="find-prompts-start"]')!;
    expect(start).toBe(
      document.body.querySelector('[data-slot="find-prompts-menu"]')!.firstElementChild,
    );
    await act(async () => row.click());
    expect(shown()).toBe('new list');
    expect(document.body.querySelector('[data-action="suggestions.startFind"]')).toBeNull();
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
  });

  it('opens from an empty list', async () => {
    await render(0, undefined, { everGenerated: true });
    const [button] = entries();
    expect(button.textContent).toBe('Use my keywords');
    await act(async () => button.click());
    expect(shown()).toBe('new list');
  });

  it('opens on an import’s waiting groups from its card', async () => {
    await render(2);
    await act(async () =>
      container.querySelector<HTMLElement>('[data-slot="keyword-card"]')!.click(),
    );
    expect(shown()).toBe('imp1');
  });

  it('opens the upgrade dialog instead on a read-only workspace', async () => {
    isLocked = true;
    await render(0, undefined, { everGenerated: true });
    await act(async () => entries()[0].click());
    await act(async () =>
      container.querySelector<HTMLElement>('[data-slot="keyword-card"]')!.click(),
    );
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(shown()).toBeUndefined();
  });

  it('is not offered to an analyst', async () => {
    viewer.role = 'analyst';
    await render(0, undefined, { everGenerated: true });
    expect(entries()).toHaveLength(0);
  });
});

describe('SuggestionsCard — prompts for a funnel stage', () => {
  const staged = (n: number, funnelStage: PromptSuggestion['funnelStage']): PromptSuggestion => ({
    ...suggestion(n),
    funnelStage,
  });
  const findPrompts = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Find New Prompts')!;
  const stageFilter = () => container.querySelector('[data-slot="suggestion-stage-filter"]');
  const pick = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      (el as HTMLElement).click();
    });
  };

  it('asks which prompts to find in one row, Mixed first, with the picked one’s meaning', async () => {
    await render(2);
    await act(async () => findPrompts().click());
    const menu = document.body.querySelector('[data-slot="find-prompts-menu"]')!;
    const stages = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"][data-stage]')];
    expect(stages.map((item) => item.textContent)).toEqual(['Mixed', 'TOFU', 'MOFU', 'BOFU']);
    const meaning = () => menu.querySelector('[data-slot="find-stage-meaning"]')!.textContent;
    expect(stages[0].getAttribute('aria-checked')).toBe('true');
    expect(meaning()).toContain('An equal share of each stage');
    expect(meaning()).toContain('Recommended');
    await act(async () => stages[3].click());
    // The menu stays open, and nothing is written until the button.
    expect(stages[3].getAttribute('aria-checked')).toBe('true');
    expect(meaning()).toContain('People ready to pick one.');
    expect(meaning()).toContain('Best … for small teams');
    expect(actions.refreshPromptSuggestions).not.toHaveBeenCalled();
    expect(menu.querySelector('[aria-label="What are TOFU, MOFU and BOFU?"]')).not.toBeNull();
    expect(menu.textContent).toContain('Find prompts');
  });

  it('writes the list for the stage picked, and a third of each for Mixed', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [staged(9, 'learn')],
    });
    await render(2);
    await act(async () => findPrompts().click());
    await findFor('learn');
    expect(actions.refreshPromptSuggestions).toHaveBeenLastCalledWith(
      'b1',
      undefined,
      'learn',
      100,
      undefined,
    );
    expect(toast.success).toHaveBeenLastCalledWith('New suggestions for Learn · TOFU');

    await act(async () => findPrompts().click());
    await findFor('balanced');
    expect(actions.refreshPromptSuggestions).toHaveBeenLastCalledWith(
      'b1',
      undefined,
      'balanced',
      100,
      undefined,
    );
    expect(toast.success).toHaveBeenLastCalledWith('Suggestions refreshed');
  });

  it('puts a new list on top of the waiting one, and heads each list (owner, 2026-12-22)', async () => {
    const fresh = { ...suggestion(9), generatedAt: '2026-10-22T15:40:00.000Z' };
    actions.refreshPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [fresh, suggestion(1), suggestion(2)],
    });
    await render(2);
    expect(container.querySelector('[data-slot="suggestion-batch"]')).toBeNull();
    await act(async () => findPrompts().click());
    await findFor('balanced');
    expect(toast.success).toHaveBeenLastCalledWith('Suggestions refreshed', {
      description: '1 new suggestion is at the top. Your earlier 2 stay below.',
    });
    const headings = [
      ...container.querySelectorAll<HTMLElement>('[data-slot="suggestion-batch"]'),
    ].map((h) => h.textContent);
    expect(headings).toEqual(['New · Oct 22, 2026, 3:40 PM1', 'Earlier · Oct 21, 2026, 8:00 AM2']);
  });

  it("writes the count picked in the menu, the plan's list unless one is picked", async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: true, suggestions: [suggestion(9)] });
    await render(2);
    await act(async () => findPrompts().click());
    const counts = () => [
      ...document.body.querySelectorAll<HTMLButtonElement>(
        '[data-slot="find-prompts-count"] button',
      ),
    ];
    expect(counts().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['25', 'false'],
      ['50', 'false'],
      ['100', 'true'],
      // 250 is offered on a plan without a limit (the default context), never preselected.
      ['250', 'false'],
    ]);
    expect(counts()[3].disabled).toBe(false);
    await act(async () => counts()[0].click());
    // Picking a count leaves the menu open, for the stage.
    expect(counts()[0].getAttribute('aria-pressed')).toBe('true');
    await findFor('choose');
    expect(actions.refreshPromptSuggestions).toHaveBeenLastCalledWith(
      'b1',
      undefined,
      'choose',
      25,
      undefined,
    );
  });

  it('says the list is full instead of writing more', async () => {
    actions.refreshPromptSuggestions.mockResolvedValue({ ok: false, failure: 'list_full' });
    await render(2);
    await act(async () => findPrompts().click());
    await findFor('balanced');
    expect(toast.error).toHaveBeenLastCalledWith(
      'Your list holds 500 suggestions. Track or dismiss some, or use Clear All, then find new ones.',
    );
  });

  it('shows no stage label or filter while no suggestion has a stage', async () => {
    await render(2);
    expect(container.querySelector('li [data-stage]')).toBeNull();
    expect(stageFilter()).toBeNull();
  });

  it('labels each suggestion with its stage, and narrows the list to one stage', async () => {
    actions.getPromptSuggestions.mockResolvedValueOnce({
      ok: true,
      suggestions: [staged(1, 'learn'), staged(2, 'choose'), staged(3, null)],
      stale: false,
    });
    await render(0);
    expect(
      [...rows()].map((row) => row.querySelector('[data-stage]')?.textContent ?? null),
    ).toEqual(['Learn · TOFU', 'Choose · BOFU', null]);
    expect(stageFilter()?.textContent).toContain('All stages');

    await pick(stageFilter()!);
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((o) => o.textContent)).toEqual([
      'All stages3',
      'Learn · TOFU1',
      'Compare · MOFU0',
      'Choose · BOFU1',
    ]);
    const choose = options[3];
    await act(async () => {
      choose.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await pick(choose);
    expect([...rows()].map((row) => row.textContent)).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Prompt 2');
  });
});

describe('SuggestionsCard — Export CSV', () => {
  const fromHub = (n: number): PromptSuggestion => ({
    ...suggestion(n),
    suggestedText: `Hub prompt ${n}`,
    topicName: 'Coffee Subscriptions',
    source: 'business_hub',
    sourceData: { topic: 'office coffee', periodEnd: null, enteredAt: '2026-11-11T09:00:00.000Z' },
  });

  async function show(search = '') {
    window.history.replaceState(null, '', `/dashboard/prompts${search}`);
    actions.getPromptSuggestions.mockResolvedValue({
      ok: true,
      suggestions: [suggestion(1), fromHub(2)],
      stale: false,
    });
    const exportRef: { current: SuggestionsExporter | null } = { current: null };
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <SuggestionsCard
            brandId="b1"
            onAccepted={onAccepted}
            sourceStates={null}
            exportRef={exportRef}
          />
        </NextIntlClientProvider>,
      );
    });
    return exportRef;
  }

  afterEach(() => window.history.replaceState(null, '', '/'));

  it("reads every open suggestion anew, not the list's own read, with each source named", async () => {
    const exportRef = await show();
    // The brand holds more than the list read: the export reads them all.
    actions.readAllPromptSuggestions.mockResolvedValue([
      suggestion(1),
      fromHub(2),
      ...Array.from({ length: 1500 }, (_, i) => suggestion(i + 3)),
    ]);
    const table = await exportRef.current!();
    expect(actions.readAllPromptSuggestions).toHaveBeenCalledWith('b1');
    expect(table.headers).toEqual([
      'prompt',
      'source',
      'topic',
      'funnel_stage',
      'demand',
      'reason',
      'created_at',
      'status',
    ]);
    expect(table.rows).toHaveLength(1502);
    expect(table.rows.slice(0, 2)).toEqual([
      expect.objectContaining({ prompt: 'Prompt 1', source: 'Ansvisor Agents' }),
      expect.objectContaining({ prompt: 'Hub prompt 2', source: 'ChatGPT Business Hub' }),
    ]);
  });

  it('keeps to the source filter shown', async () => {
    const exportRef = await show('?source=business_hub');
    actions.readAllPromptSuggestions.mockResolvedValue([suggestion(1), fromHub(2), fromHub(3)]);
    const table = await exportRef.current!();
    expect(table.rows.map((r) => r.prompt)).toEqual(['Hub prompt 2', 'Hub prompt 3']);
  });

  it('is let go once the list closes', async () => {
    const exportRef = await show();
    expect(exportRef.current).not.toBeNull();
    act(() => root.unmount());
    expect(exportRef.current).toBeNull();
    root = createRoot(container);
  });
});

describe('SuggestionsCard — locked preview at the plan limit (#3810)', () => {
  const lockedRead = (count: number) => {
    const list = Array.from({ length: count }, (_, i) => ({
      ...suggestion(i + 1),
      id: `s${String(i + 1).padStart(2, '0')}`,
      funnelStage: i % 2 === 0 ? ('choose' as const) : ('compare' as const),
    }));
    return lockSuggestions(list, { maxPrompts: 50, competitorNames: [] });
  };
  const upgrade = (label: string) => <button type="button">{label}</button>;

  beforeEach(() => window.localStorage.clear());

  it('keeps the first 3 readable with a lock in place of +, and locks the rest', async () => {
    await render(0, undefined, lockedRead(10), upgrade);
    expect(container.querySelector('[data-slot="suggestions-plan-full"]')?.textContent).toBe(
      '50 tracked · 0 left on your plan',
    );
    expect(container.querySelectorAll('[data-slot="suggestion-locked-add"]')).toHaveLength(3);
    expect(container.querySelector('button[aria-label="Add to tracked prompts"]')).toBeNull();
    expect(
      container.querySelector('[data-slot="suggestion-locked-add"]')?.getAttribute('title'),
    ).toBe('Your plan tracks 50 prompts. Remove one, or upgrade to track this.');
    // Only the 3 readable rows' words are on the page.
    const text = container.textContent ?? '';
    expect(text).toContain('Prompt 1');
    expect(text).toContain('Prompt 3');
    for (const n of [4, 5, 6, 7, 8, 9, 10]) expect(text).not.toContain(`Prompt ${n}`);
    // Four locked rows behind the card, numbered on from the readable ones.
    const locked = container.querySelectorAll('[data-slot="suggestion-locked-row"]');
    expect(locked).toHaveLength(4);
    expect(locked[0].textContent).toMatch(/^4/);
    expect(locked[0].querySelector('[data-stage]')).not.toBeNull();
    expect(text).toContain('7 more questions your buyers ask AI');
    expect(addAllButton()).toBeUndefined();
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Upgrade')).toBe(
      true,
    );
  });

  it("shows the brand's figures, leaving out a zero", async () => {
    await render(0, undefined, lockedRead(10), upgrade);
    const stats = [...container.querySelectorAll('[data-stat]')].map((s) =>
      s.getAttribute('data-stat'),
    );
    // 3 of the 7 locked are Choose; no Search Console rows, no competitors.
    expect(stats).toEqual(['bofu']);
    expect(container.querySelector('[data-stat="bofu"]')?.textContent).toContain('3');
  });

  it('folds to one line on Not now, and stays folded for the brand', async () => {
    await render(0, undefined, lockedRead(10), upgrade);
    const notNow = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Not now',
    )!;
    await act(async () => notNow.click());
    expect(container.querySelector('[data-slot="locked-preview"][data-folded]')).not.toBeNull();
    expect(container.querySelectorAll('[data-slot="suggestion-locked-row"]')).toHaveLength(0);
    act(() => root.unmount());
    root = createRoot(container);
    forgetReads();
    await render(0, undefined, lockedRead(10), upgrade);
    expect(container.querySelector('[data-slot="locked-preview"][data-folded]')).not.toBeNull();
  });

  it('shows the + and Track All when nothing is locked', async () => {
    await render(5, undefined, { lockedPreview: null }, upgrade);
    expect(container.querySelector('[data-slot="suggestions-plan-full"]')).toBeNull();
    expect(container.querySelectorAll('button[aria-label="Add to tracked prompts"]')).toHaveLength(
      5,
    );
    expect(container.querySelector('[data-slot="locked-preview"]')).toBeNull();
    expect(addAllButton()).toBeDefined();
  });
});

describe('a long list', () => {
  it('draws no row again for a letter typed in the search that keeps it', async () => {
    window.localStorage.setItem('ansvisor.suggestions.pageSize', '500');
    await render(200);
    expect(container.querySelectorAll('ul > li')).toHaveLength(200);
    const field = openSearch(container);
    rowsDrawn.count = 0;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'p');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(field.value).toBe('p');
    expect(container.querySelectorAll('ul > li')).toHaveLength(200);
    expect(rowsDrawn.count).toBe(0);
    window.localStorage.removeItem('ansvisor.suggestions.pageSize');
  });
});

describe("a new brand's first prompts", () => {
  const brand = (daysOld: number) =>
    useBrandStore.setState({
      brands: [
        {
          id: 'b1',
          language: 'en',
          createdAt: new Date(Date.now() - daysOld * 86_400_000).toISOString(),
        } as Brand,
      ],
    });
  const bar = () => container.querySelector('[data-slot="first-prompts"]');
  const add = async () =>
    act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Add to tracked prompts"]')!.click(),
    );
  beforeEach(() => {
    window.localStorage.clear();
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 25, used: 3 });
    actions.acceptSuggestion.mockResolvedValue({ success: true });
    reads.getFirstAnswers.mockReset().mockResolvedValue({ prompts: 25, answered: 0, ready: false });
    brand(1);
  });
  afterEach(() => {
    trial.noCardTrial = false;
    useBrandStore.setState({ brands: [] });
  });

  it('goes on to 50 from the 25 setup started with', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 50, used: 25 });
    await render(30, undefined, {}, undefined, 25);
    expect(bar()!.textContent).toContain('25 of 50 picked');
  });

  it('counts them, one more with each +', async () => {
    await render(30, undefined, {}, undefined, 3);
    expect(bar()!.textContent).toContain('3 of 25 picked');
    await add();
    expect(bar()!.textContent).toContain('4 of 25 picked');
    expect(bar()!.textContent).toContain('Asked every day on');
    // On any day until they are picked, not with the next daily run.
    expect(toast.success).toHaveBeenLastCalledWith('Prompt added to your tracked list', {
      description: expect.stringMatching(
        /^AI is asked in under a minute\. Asked every day on .*ChatGPT/,
      ),
      action: { label: 'Change', onClick: expect.any(Function) },
    });
  });

  it('says only that it was added once they are picked', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 250, used: 50 });
    await render(30, undefined, {}, undefined, 50);
    await add();
    expect(toast.success).toHaveBeenLastCalledWith('Prompt added to your tracked list', {
      description: expect.stringMatching(/^Asked every day on .*ChatGPT/),
      action: { label: 'Change', onClick: expect.any(Function) },
    });
  });

  it('offers to add a list of one’s own until they are picked', async () => {
    const onAddList = vi.fn();
    await render(5, undefined, {}, undefined, 3, onAddList);
    const strip = container.querySelector('[data-slot="own-list"]')!;
    expect(strip.textContent).toContain('Your prompts count toward the 25.');
    await act(async () => strip.querySelector('button')!.click());
    expect(onAddList).toHaveBeenCalledOnce();
    await render(5, undefined, {}, undefined, 25, onAddList);
    expect(container.querySelector('[data-slot="own-list"]')).toBeNull();
  });

  it('is for a new brand only', async () => {
    brand(40);
    await render(30, undefined, {}, undefined, 3);
    expect(bar()).toBeNull();
  });

  it('picks the rest up to a smaller plan’s number', async () => {
    actions.trackAllSuggestions.mockResolvedValue({ trackedIds: ids(1, 22), skippedIds: [] });
    await render(30, undefined, {}, undefined, 3);
    await act(async () =>
      [...bar()!.querySelectorAll('button')]
        .find((b) => b.textContent === 'Pick the rest for me')!
        .click(),
    );
    expect(actions.trackAllSuggestions.mock.lastCall![0]).toHaveLength(22);
    expect(actions.trackAllSuggestions.mock.lastCall![1]).toMatchObject({ untilGoal: true });
    expect(toast.success).toHaveBeenLastCalledWith(expect.any(String), {
      description: 'Analyzing them now.',
    });
    expect(bar()!.textContent).toContain('All 25 prompts picked');
  });

  it('leads to Tracked only once their results are in', async () => {
    vi.useFakeTimers();
    try {
      reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 18, ready: false });
      await render(30, undefined, {}, undefined, 25);
      expect(bar()!.textContent).toContain('18 of 25 answered');
      expect(bar()!.querySelector('a')).toBeNull();
      reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 25, ready: true });
      await act(async () => vi.advanceTimersByTimeAsync(15_000));
      expect(bar()!.textContent).toContain('Your first results are ready');
      expect(bar()!.querySelector('a')!.textContent).toContain('See results');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing on a visit after the results were in', async () => {
    reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 25, ready: true });
    await render(30, undefined, {}, undefined, 25);
    expect(bar()).toBeNull();
  });

  it("opens the plans on + past the trial's limit, and adds nothing", async () => {
    trial.noCardTrial = true;
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 25, used: 25 });
    reads.getFirstAnswers.mockResolvedValue({ prompts: 25, answered: 25, ready: true });
    actions.acceptSuggestion.mockClear();
    await render(5, undefined, {}, undefined, 25);
    expect(bar()).toBeNull();
    await add();
    const plans = document.body.querySelector('[data-slot="trial-plans"]')!;
    expect(plans.textContent).toContain('all 25 prompts of your trial');
    expect(actions.acceptSuggestion).not.toHaveBeenCalled();
    const asked = vi.fn();
    window.addEventListener('aeo:no-card-start-plan', asked, { once: true });
    await act(async () =>
      [...plans.querySelectorAll('button')].find((b) => b.textContent === 'Start Growth')!.click(),
    );
    expect((asked.mock.calls[0][0] as CustomEvent).detail).toEqual({ way: 'now', plan: 'growth' });
  });
});
