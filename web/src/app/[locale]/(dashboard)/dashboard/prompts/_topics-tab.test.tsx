import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { emptyHeaders, unnamedControls } from '@/lib/a11y-checks';

/**
 * The Topics tab's buttons sit where Tracked's do, after the date range (the
 * owner's mockup, 2026-11-30): Export CSV and Manage topics as icons named on
 * hover, then Add Topic. Manage topics opens a side sheet on the tab; Add
 * Topic opens the same sheet with its add field focused.
 */

let canManage = true;
// The workspace's plan: active unless a test says it's read-only.
let isLocked = false;
const openUpgrade = vi.fn();
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage }) }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) =>
    select({
      activeBrandId: 'b1',
      brands: [{ id: 'b1', slug: 'acme' }],
      getActiveBrand: () => null,
    }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
  useRouter: () => ({ push: vi.fn() }),
}));
// The Map's read (#3476): only once Map is picked.
const getTopicMap = vi.fn(async () => ({
  topics: [{ id: 't1', name: 'CRM', mentions: 4, citations: 6, visibility: 40, promptCount: 2 }],
  totalTopics: 1,
  prompts: [],
  links: [{ topicId: 't1', domain: 'acme.example', citations: 6 }],
  siteKinds: { 'acme.example': 'you' },
  siteTotals: {},
}));
// The leaderboard's rows: none unless a test gives some.
let topicRows: Record<string, unknown>[] = [];
const getTopicsOverview = vi.fn(async () => ({ topics: topicRows, unassignedPromptCount: 0 }));
const getPromptCountByTopic = vi.fn(async () => 3);
const deleteTopic = vi.fn(async () => undefined);
// The brand's topics as Manage topics reads them (the brand page's read).
let brandTopics: { id: string; name: string }[] = [];
const getTopics = vi.fn(async () =>
  brandTopics.map((topic) => ({ ...topic, brandId: 'b1', isActive: true, createdAt: '' })),
);
const createTopic = vi.fn(async (_brandId: string, name: string) => ({
  id: 't-new',
  brandId: 'b1',
  name,
  isActive: true,
  createdAt: '',
}));
const updateTopic = vi.fn(async (id: string, name: string) => ({
  id,
  brandId: 'b1',
  name,
  isActive: true,
  createdAt: '',
}));
vi.mock('@/lib/prompt-tab-reads', () => ({ getTopicMap, getTopicsOverview }));
vi.mock('@/lib/actions/topic', () => ({
  getPromptCountByTopic,
  deleteTopic,
  getTopics,
  createTopic,
  updateTopic,
}));
// A delete cut short by leaving goes through the API, with keepalive.
const fetchMock = vi.fn<
  (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number }>
>(async () => ({ ok: true, status: 200 }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('./_topic-suggestions-card', () => ({ TopicSuggestionsCard: () => null }));

const { TopicsTab } = await import('./_topics-tab');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let slot: HTMLDivElement;
let root: Root;

beforeEach(() => {
  canManage = true;
  isLocked = false;
  topicRows = [];
  brandTopics = [];
  openUpgrade.mockClear();
  getTopicsOverview.mockClear();
  getTopicMap.mockClear();
  window.history.replaceState(null, '', '/');
  getPromptCountByTopic.mockClear();
  deleteTopic.mockClear();
  getTopics.mockClear();
  createTopic.mockClear();
  updateTopic.mockClear();
  toast.mockClear();
  toast.error.mockClear();
  toast.success.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  slot = document.createElement('div');
  document.body.append(slot, container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  container.remove();
  slot.remove();
  document.body.replaceChildren();
});

async function render(
  addTopic: {
    openAddTopic?: boolean;
    onAddTopicOpened?: () => void;
    onCountChange?: (count: number) => void;
    range?: { from: string; days: number };
    rangePreset?: '7d' | '30d';
  } = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <TopicsTab
            actionsSlot={slot}
            range={{ from: '2026-10-11T00:00:00.000Z', days: 7 }}
            rangePreset="7d"
            customFrom=""
            customTo=""
            {...addTopic}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

/** Each of the slot's buttons by its name: an icon's aria-label, else its words. */
const names = (el: Element) =>
  [...el.querySelectorAll('a, button')].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
  );
const slotButton = (name: string) =>
  [...slot.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
  )!;
const sheet = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const addInput = () => sheet()?.querySelector<HTMLInputElement>('input[aria-label="Add Topic"]');
const tip = () => document.querySelector('[data-slot="tooltip-content"]');

async function hover(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
}

/** Lets the sheet read its list and move the focus. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

const typeInto = async (input: HTMLInputElement, value: string) => {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const press = (el: HTMLElement, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
const sheetButton = (name: string) =>
  [...(sheet()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
  );

describe('TopicsTab buttons', () => {
  it('go after the date range as Export CSV, Manage topics, then Add Topic', async () => {
    await render();
    expect(names(slot)).toEqual(['Export CSV', 'Manage topics', 'Add Topic']);
    // Not a second copy in the tab's own content.
    expect(names(container)).not.toContain('Manage topics');
  });

  it('show Export CSV and Manage topics as icons, named only on hover, with their aria-labels', async () => {
    await render();
    const icons = [...slot.querySelectorAll<HTMLElement>('[data-slot="header-icon-action"]')];
    expect(icons.map((icon) => icon.querySelector('button')!.getAttribute('aria-label'))).toEqual([
      'Export CSV',
      'Manage topics',
    ]);
    // No words on the buttons themselves, and no tooltip until hovered.
    for (const icon of icons) expect(icon.querySelector('button')!.textContent).toBe('');
    expect(tip()).toBeNull();
    await hover(icons[1]);
    expect(tip()?.textContent).toBe('Manage topics');
  });

  it('say why Export CSV is off while there are no topics to export', async () => {
    await render();
    expect(slotButton('Export CSV').disabled).toBe(true);
    await hover(slot.querySelector<HTMLElement>('[data-slot="header-icon-action"]')!);
    expect(tip()?.textContent).toContain('No topics yet');
  });

  it("leave Add Topic out for members who can't manage", async () => {
    canManage = false;
    await render();
    expect(names(slot)).toEqual(['Export CSV', 'Manage topics']);
  });

  it("link nowhere: topics are managed on this page, not the brand's Topics page", async () => {
    await render();
    expect(document.querySelector('a[href*="/dashboard/brands/"]')).toBeNull();
  });
});

/** A topic as the leaderboard reads it. */
const row = (id: string, name: string) => ({
  id,
  name,
  promptCount: 1,
  visibilityRate: 50,
  visiblePrompts: 1,
  activePrompts: 1,
  visibilityChange: null,
  totalMentions: 0,
  totalCitations: 0,
  shareOfVoice: 0,
  topCompetitor: null,
  lastRunAt: null,
  trendSparkline: [],
});

describe('the count beside the Topics tab', () => {
  it("tells the page how many topics the brand has once they're read", async () => {
    topicRows = [row('t1', 'Espresso'), row('t2', 'Cold brew')];
    const onCountChange = vi.fn();
    await render({ onCountChange });
    expect(onCountChange).toHaveBeenLastCalledWith(2);
  });

  it('names every header and control of the table, for screen readers (#3452)', async () => {
    topicRows = [row('t1', 'Espresso'), row('t2', 'Cold brew')];
    await render({});
    expect(container.querySelector('tbody tr')).not.toBeNull();
    expect(emptyHeaders(container)).toEqual([]);
    expect(unnamedControls(container)).toEqual([]);
    expect(container.querySelectorAll('thead th[aria-sort]').length).toBeGreaterThan(0);
  });

  it('says nothing when the read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    getTopicsOverview.mockRejectedValueOnce(new Error('down'));
    const onCountChange = vi.fn();
    await render({ onCountChange });
    expect(onCountChange).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('a period picked again', () => {
  const week = { range: { from: '2026-10-11T00:00:00.000Z', days: 7 }, rangePreset: '7d' as const };
  const month = {
    range: { from: '2026-09-18T00:00:00.000Z', days: 30 },
    rangePreset: '30d' as const,
  };
  const pending = () => getTopicsOverview.mockImplementationOnce(() => new Promise(() => {}));

  it('shows its topics at once while they are read again', async () => {
    topicRows = [row('t1', 'Espresso')];
    await render(week);
    pending();
    await render(month);
    // A period not read yet: skeletons, never the other period's figures.
    expect(container.querySelector('tbody tr')).toBeNull();
    pending();
    await render(week);
    expect(container.querySelector('tbody')?.textContent).toContain('Espresso');
    expect(getTopicsOverview).toHaveBeenCalledTimes(3);
  });

  it('keeps them when the second read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    topicRows = [row('t1', 'Espresso')];
    await render(week);
    await render(month);
    getTopicsOverview.mockRejectedValueOnce(new Error('down'));
    await render(week);
    expect(container.querySelector('tbody')?.textContent).toContain('Espresso');
    expect(toast.error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('Manage topics, a side sheet on the tab', () => {
  beforeEach(() => {
    brandTopics = [
      { id: 't1', name: 'Espresso' },
      { id: 't2', name: 'Cold brew' },
    ];
  });

  it("opens from the Manage topics icon with the brand's topics, Add topic at the top", async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    expect(sheet()).not.toBeNull();
    expect(document.querySelector('[data-slot="sheet-title"]')?.textContent).toBe('Manage topics');
    expect(getTopics).toHaveBeenCalledExactlyOnceWith('b1');
    expect(sheet()!.textContent).toContain('Espresso');
    expect(sheet()!.textContent).toContain('Cold brew');
    // The add field comes before the list.
    const add = addInput()!;
    const firstRow = sheet()!.querySelector('li')!;
    expect(add.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Opened to manage, not to add: the add field doesn't take the focus.
    expect(document.activeElement).not.toBe(add);
  });

  it('opens from Add Topic with the add field focused', async () => {
    await render();
    await act(async () => slotButton('Add Topic').click());
    await settle();
    expect(sheet()).not.toBeNull();
    expect(document.activeElement).toBe(addInput());
  });

  it("adds a topic with Enter through the brand page's action, then reads the tab again", async () => {
    await render();
    await act(async () => slotButton('Add Topic').click());
    await settle();
    expect(getTopicsOverview).toHaveBeenCalledTimes(1);
    await typeInto(addInput()!, '  Decaf ');
    await press(addInput()!, 'Enter');
    await settle();
    expect(createTopic).toHaveBeenCalledExactlyOnceWith('b1', 'Decaf');
    expect(toast.success).toHaveBeenCalledWith(
      '"Decaf" added. Assign prompts to this topic to start tracking it.',
    );
    expect(sheet()!.textContent).toContain('Decaf');
    expect(addInput()!.value).toBe('');
    // The leaderboard, the cards and the Topics count read again.
    expect(getTopicsOverview).toHaveBeenCalledTimes(2);
  });

  it('adds with the Add button too, and refuses a name the brand already has', async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    await typeInto(addInput()!, 'espresso');
    await act(async () => sheetButton('Add')!.click());
    expect(createTopic).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('This topic already exists');
  });

  it("says the server's refusal when the add fails", async () => {
    createTopic.mockRejectedValueOnce(new Error('Topic names are 60 characters at most.'));
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    await typeInto(addInput()!, 'Decaf');
    await act(async () => sheetButton('Add')!.click());
    await settle();
    expect(toast.error).toHaveBeenCalledWith('Topic names are 60 characters at most.');
    expect(getTopicsOverview).toHaveBeenCalledTimes(1);
  });

  it('renames a topic in place: pencil, type, Enter, then the tab reads again', async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    await act(async () => sheetButton('Rename Espresso')!.click());
    const field = sheet()!.querySelector<HTMLInputElement>(
      'input[aria-label="New name for Espresso"]',
    )!;
    expect(field.value).toBe('Espresso');
    await typeInto(field, 'Espresso drinks');
    await press(field, 'Enter');
    await settle();
    expect(updateTopic).toHaveBeenCalledExactlyOnceWith('t1', 'Espresso drinks');
    expect(toast.success).toHaveBeenCalledWith('Renamed to "Espresso drinks"');
    expect(sheet()!.textContent).toContain('Espresso drinks');
    expect(sheet()!.querySelector('input[aria-label^="New name for"]')).toBeNull();
    expect(getTopicsOverview).toHaveBeenCalledTimes(2);
  });

  it('deletes from the trash after asking first, with what happens to its prompts', async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    await act(async () => sheetButton('Delete Espresso')!.click());
    await settle();
    const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) =>
      d.textContent?.includes('Delete the topic "Espresso"?'),
    )!;
    expect(confirm.textContent).toContain(
      "3 prompts are in this topic. They aren't deleted: they keep their tracking and results, and move to prompts without a topic.",
    );
    expect(getPromptCountByTopic).toHaveBeenCalledExactlyOnceWith('b1', 't1');
    expect(deleteTopic).not.toHaveBeenCalled();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const yes = [...confirm.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Delete topic',
    )!;
    await act(async () => yes.click());
    // Gone from the sheet at once, still open; deleted after the Undo window.
    expect(sheet()).not.toBeNull();
    expect(sheetButton('Delete Espresso')).toBeUndefined();
    expect(sheet()!.textContent).toContain('Cold brew');
    expect(deleteTopic).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(deleteTopic).toHaveBeenCalledExactlyOnceWith('t1');
    expect(getTopicsOverview).toHaveBeenCalledTimes(2);
    // The open sheet reads its list again once the delete lands.
    expect(getTopics).toHaveBeenCalledTimes(2);
  });

  it("keeps the topic when the delete isn't confirmed", async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    await act(async () => sheetButton('Delete Espresso')!.click());
    await settle();
    const keep = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === 'Keep it',
    )!;
    await act(async () => keep.click());
    await settle();
    expect(deleteTopic).not.toHaveBeenCalled();
    expect(sheetButton('Delete Espresso')).toBeDefined();
  });

  it('lets other roles read the topics, with no add, rename or delete, and says why', async () => {
    canManage = false;
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    expect(sheet()!.textContent).toContain('Espresso');
    expect(addInput()).toBeFalsy();
    expect(sheetButton('Rename Espresso')).toBeUndefined();
    expect(sheetButton('Delete Espresso')).toBeUndefined();
    expect(sheet()!.textContent).toContain('Read-only access');
  });

  it('says so, with Try again, when the list fails to load', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    getTopics.mockRejectedValueOnce(new Error('down'));
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    expect(sheet()!.textContent).toContain('Failed to load topics');
    await act(async () => sheetButton('Try again')!.click());
    await settle();
    expect(sheet()!.textContent).toContain('Espresso');
    quiet.mockRestore();
  });
});

describe('Manage topics on a read-only workspace (plan not active)', () => {
  beforeEach(() => {
    isLocked = true;
    brandTopics = [{ id: 't1', name: 'Espresso' }];
  });

  it('opens the upgrade dialog from Add Topic instead of the sheet', async () => {
    await render();
    await act(async () => slotButton('Add Topic').click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Adding topics needs a plan');
    expect(sheet()).toBeNull();
  });

  it('still shows the topics, but adding, renaming and deleting open the upgrade dialog', async () => {
    await render();
    await act(async () => slotButton('Manage topics').click());
    await settle();
    expect(sheet()!.textContent).toContain('Espresso');

    await typeInto(addInput()!, 'Decaf');
    await act(async () => sheetButton('Add')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding topics needs a plan');
    await act(async () => sheetButton('Rename Espresso')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Editing topics needs a plan');
    expect(sheet()!.querySelector('input[aria-label^="New name for"]')).toBeNull();
    await act(async () => sheetButton('Delete Espresso')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting topics needs a plan');

    expect(openUpgrade).toHaveBeenCalledTimes(3);
    expect(createTopic).not.toHaveBeenCalled();
    expect(getPromptCountByTopic).not.toHaveBeenCalled();
  });
});

/**
 * "Add a topic" from a prompt flow on a brand without topics links here with
 * ?new=1: Add Topic (the sheet, its add field focused) opens once, and the
 * link's param is cleared so a reload doesn't open it again.
 */
describe('Add Topic opened by a link (?new=1)', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('opens the sheet with the add field focused and clears the param', async () => {
    window.history.replaceState(null, '', '/dashboard/prompts/topics?new=1&range=30d');
    await render();
    await settle();
    expect(sheet()).not.toBeNull();
    expect(document.activeElement).toBe(addInput());
    expect(window.location.search).toBe('?range=30d');
  });

  it('opens nothing without the param', async () => {
    window.history.replaceState(null, '', '/dashboard/prompts/topics');
    await render();
    expect(sheet()).toBeNull();
  });

  it("opens nothing for members who can't add topics", async () => {
    canManage = false;
    window.history.replaceState(null, '', '/dashboard/prompts/topics?new=1');
    await render();
    expect(sheet()).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('opens the upgrade dialog instead on a read-only workspace', async () => {
    isLocked = true;
    window.history.replaceState(null, '', '/dashboard/prompts/topics?new=1');
    await render();
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Adding topics needs a plan');
    expect(sheet()).toBeNull();
  });
});

/**
 * The Prompts page asks for Add Topic from one of its own tabs (Add prompt,
 * Suggestions, Query Fan-out on a brand without topics): it opens once, and
 * the request is handed back.
 */
describe('Add Topic asked for by the Prompts page', () => {
  it('opens the sheet with the add field focused and hands the request back', async () => {
    const onAddTopicOpened = vi.fn();
    await render({ openAddTopic: true, onAddTopicOpened });
    await settle();
    expect(document.activeElement).toBe(addInput());
    expect(onAddTopicOpened).toHaveBeenCalledTimes(1);
  });

  it('opens nothing unless asked', async () => {
    await render({ openAddTopic: false });
    expect(sheet()).toBeNull();
  });

  it("hands the request back without opening it for members who can't add topics", async () => {
    canManage = false;
    const onAddTopicOpened = vi.fn();
    await render({ openAddTopic: true, onAddTopicOpened });
    expect(sheet()).toBeNull();
    expect(onAddTopicOpened).toHaveBeenCalledTimes(1);
  });
});

describe('Delete topic in a row\'s "…" menu', () => {
  // Two active prompts; with a paused one, the topic holds three.
  const ESPRESSO = {
    id: 't1',
    name: 'Espresso',
    promptCount: 2,
    visibilityRate: 50,
    visiblePrompts: 1,
    activePrompts: 2,
    visibilityChange: null,
    totalMentions: 3,
    totalCitations: 1,
    shareOfVoice: 20,
    topCompetitor: null,
    lastRunAt: null,
    trendSparkline: [],
  };
  const trigger = () => container.querySelector<HTMLElement>('[aria-label="Actions for Espresso"]');
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const button = (root: Element | null, text: string) =>
    [...(root?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
      (b) => b.textContent?.trim() === text,
    )!;

  /** Opens the row's menu and picks Delete topic. */
  async function pickDelete() {
    await act(async () => trigger()!.click());
    const item = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === 'Delete topic',
    )!;
    await act(async () => item.click());
  }

  /** Confirms in the dialog, with the Undo window's timer faked. */
  async function confirm() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => button(dialog(), 'Delete topic').click());
  }

  beforeEach(() => {
    topicRows = [ESPRESSO];
  });

  it("isn't shown to members who can't manage topics", async () => {
    canManage = false;
    await render();
    expect(container.textContent).toContain('Espresso');
    expect(trigger()).toBeNull();
  });

  it('asks first, with every prompt in the topic counted, paused ones too', async () => {
    await render();
    await pickDelete();
    expect(getPromptCountByTopic).toHaveBeenCalledExactlyOnceWith('b1', 't1');
    expect(dialog()?.textContent).toContain('Delete the topic "Espresso"?');
    expect(dialog()?.textContent).toContain(
      "3 prompts are in this topic. They aren't deleted: they keep their tracking and results, and move to prompts without a topic. You can restore it from Settings › Trash for 30 days.",
    );
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('hides the topic at once and deletes it after the 10-second Undo window', async () => {
    await render();
    await pickDelete();
    await confirm();
    expect(trigger()).toBeNull();
    expect(toast).toHaveBeenCalledExactlyOnceWith('Topic deleted', {
      description: 'Espresso',
      duration: 10_000,
      action: { label: 'Undo', onClick: expect.any(Function) },
    });
    expect(deleteTopic).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(10_000));
    expect(deleteTopic).toHaveBeenCalledExactlyOnceWith('t1');
    // Read again: its prompts now count as prompts without a topic.
    expect(getTopicsOverview).toHaveBeenCalledTimes(2);
  });

  it('puts the topic back on Undo and deletes nothing', async () => {
    await render();
    await pickDelete();
    await confirm();
    await act(async () => toast.mock.calls[0][1].action.onClick());
    expect(trigger()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('still deletes the topic when the tab closes inside the window', async () => {
    await render();
    await pickDelete();
    await confirm();
    act(() => root.unmount());
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/topics/t1', {
      method: 'DELETE',
      keepalive: true,
    });
    // Sent once: its timer is gone, so the window's end sends nothing more.
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('still deletes the topic when the page is closed, reloaded or left inside the window', async () => {
    await render();
    await pickDelete();
    await confirm();
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/topics/t1', {
      method: 'DELETE',
      keepalive: true,
    });
    await act(async () => vi.advanceTimersByTime(10_000));
    act(() => root.unmount());
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('sends nothing on leaving after Undo', async () => {
    await render();
    await pickDelete();
    await confirm();
    await act(async () => toast.mock.calls[0][1].action.onClick());
    act(() => window.dispatchEvent(new Event('pagehide')));
    act(() => root.unmount());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('brings the topic back with an error when the delete fails', async () => {
    deleteTopic.mockRejectedValueOnce(new Error('Only an admin or a manager can delete topics.'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await render();
    await pickDelete();
    await confirm();
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(trigger()).not.toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      'Couldn\'t delete "Espresso", so it\'s back in the list.',
    );
    quiet.mockRestore();
  });

  it('opens the upgrade dialog instead on a read-only workspace (plan not active)', async () => {
    isLocked = true;
    await render();
    await pickDelete();
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Deleting topics needs a plan');
    expect(dialog()).toBeNull();
    expect(getPromptCountByTopic).not.toHaveBeenCalled();
  });
});

describe("what Chat's side panel sees of the table (the owner's plan, step 9)", () => {
  const topic = (id: string, name: string, visibilityRate: number, promptCount: number) => ({
    id,
    name,
    promptCount,
    visibilityRate,
    visiblePrompts: 1,
    activePrompts: 2,
    visibilityChange: null,
    totalMentions: 3,
    totalCitations: 1,
    shareOfVoice: 20,
    topCompetitor: null,
    lastRunAt: null,
    trendSparkline: [],
  });
  const draw = async (onChatView: (view: unknown) => void) => {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <TopicsTab
              actionsSlot={slot}
              range={{ from: '2026-10-11T00:00:00.000Z', days: 7 }}
              rangePreset="7d"
              customFrom=""
              customTo=""
              onChatView={onChatView}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      );
    });
  };

  it('hands up the topics in the table’s order by id, and the sort once another is picked', async () => {
    topicRows = [topic('t1', 'Espresso', 20, 5), topic('t2', 'Cold brew', 60, 2)];
    const onChatView = vi.fn();
    await draw(onChatView);
    // Visibility, highest first, is the read's own order: no sort is sent.
    expect(onChatView).toHaveBeenLastCalledWith({
      rows: [
        { ref: 't2', label: 'Cold brew' },
        { ref: 't1', label: 'Espresso' },
      ],
      total: 2,
    });
    const byPrompts = container.querySelector<HTMLButtonElement>('button[aria-label^="Sort by"]')!;
    await act(async () => byPrompts.click());
    expect(onChatView).toHaveBeenLastCalledWith({
      sort: { key: 'prompts', dir: 'desc' },
      rows: [
        { ref: 't1', label: 'Espresso' },
        { ref: 't2', label: 'Cold brew' },
      ],
      total: 2,
    });
  });

  it('hands up nothing while it reads, and takes it back when the tab goes', async () => {
    getTopicsOverview.mockReturnValueOnce(new Promise(() => {}));
    const onChatView = vi.fn();
    await draw(onChatView);
    expect(onChatView).toHaveBeenLastCalledWith(null);
    act(() => root.unmount());
    expect(onChatView).toHaveBeenLastCalledWith(null);
    root = createRoot(container);
  });
});

describe('TopicsTab map view (#3476)', () => {
  const row = {
    id: 't1',
    name: 'CRM',
    promptCount: 2,
    visibilityRate: 40,
    visiblePrompts: 1,
    activePrompts: 2,
    visibilityChange: null,
    totalMentions: 4,
    totalCitations: 6,
    shareOfVoice: 0,
    topCompetitor: null,
    lastRunAt: null,
    trendSparkline: [],
  };
  const viewButton = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button')].find(
      (b) => b.textContent?.trim() === name,
    )!;

  it('opens on the table and reads the map only once Map is picked', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    topicRows = [row];
    await render();
    expect(viewButton('Table').getAttribute('aria-pressed')).toBe('true');
    expect(getTopicMap).not.toHaveBeenCalled();
    expect(container.querySelector('table')).not.toBeNull();

    await act(async () => viewButton('Map').click());
    expect(getTopicMap).toHaveBeenCalledWith('b1', {
      from: '2026-10-11T00:00:00.000Z',
      to: undefined,
    });
    expect(viewButton('Map').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('[data-slot="topic-map"]')).not.toBeNull();
    expect(window.location.search).toBe('?topicView=map');

    await act(async () => viewButton('Table').click());
    expect(container.querySelector('table')).not.toBeNull();
    expect(window.location.search).toBe('');
  });

  it('opens on the map when the address asks for it', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    window.history.replaceState(null, '', '/?topicView=map');
    topicRows = [row];
    await render();
    expect(getTopicMap).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-slot="topic-map"]')).not.toBeNull();
  });
});
