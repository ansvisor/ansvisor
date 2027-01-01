import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Brand } from '@/types';
import type { ActionItem } from '@/lib/actions/action-center';
import { resetViewFacts } from '@/lib/action-center/view-facts';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * The actions list's Export CSV (AC-005): it reads what each listed action's
 * Affected tab names, then downloads the list with it, as UTF-8 Excel reads.
 * Actions lists actions only: the set-up steps are Today's.
 */

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const brand: Brand = {
  id: 'brand-id',
  organizationId: 'organization-id',
  name: 'Acme',
  slug: 'acme',
  industry: 'Technology',
  region: 'US',
  shoppingModeEnabled: false,
  isActive: true,
  domains: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const action: ActionItem = {
  id: 'a1',
  actionNo: 35,
  category: 'recover',
  kind: 'recover_lost_citations',
  impact: 'high',
  status: 'new',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-10-16T09:05:31Z',
  updatedAt: '2026-10-16T09:05:31Z',
  taskTotal: 8,
  taskCompleted: 0,
  signalCount: 3,
  priorityScore: 90,
  priorityLevel: 'critical',
  priorityReason: null,
};

const {
  getActions,
  getActionProofTags,
  getActionsAffected,
  updateActionStatus,
  role,
  saveBlob,
  toast,
  firstRun,
  closedCount,
} = vi.hoisted(() => ({
  getActions: vi.fn(),
  getActionProofTags: vi.fn(),
  updateActionStatus: vi.fn(async () => undefined),
  closedCount: vi.fn(),
  getActionsAffected: vi.fn(),
  role: { canManage: true },
  saveBlob: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
  // Who listens for the end of the brand's first run.
  firstRun: { finished: new Set<(brandId: string) => void>() },
}));

// No white label kit: downloads keep Ansvisor's names (export-name.test.ts has a kit's).
vi.mock('@/lib/actions/white-label', () => ({
  getExportBranding: async () => ({ ok: true, branding: null }),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useFormatter: () => ({ number: (n: number) => String(n), dateTime: (d: Date) => String(d) }),
  // Chat's "How do I finish …" names its action: the test reads which one.
  // The summary's counts are read too: "summary.open:3".
  useTranslations: () => (key: string, values?: { title?: string; count?: number }) =>
    key === 'actionHow'
      ? `${key}: ${values?.title}`
      : key.startsWith('summary.') && values?.count !== undefined
        ? `${key}:${values.count}`
        : key,
}));
const setActiveBrand = vi.hoisted(() => vi.fn());
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (
    selector: (state: {
      getActiveBrand: () => Brand;
      brands: Brand[];
      setActiveBrand: (id: string) => void;
    }) => unknown,
  ) =>
    selector({
      getActiveBrand: () => brand,
      brands: [brand, { ...brand, id: 'other-brand' }],
      setActiveBrand,
    }),
}));
vi.mock('@/lib/action-center-reads', () => ({
  getActions,
  getActionProofTags,
  // The facts row's reads, best-effort.
  getTodayOverview: async () => Promise.reject(new Error('unread')),
  getTodayStanding: async () => Promise.reject(new Error('unread')),
  getPlaybook: async () => Promise.reject(new Error('unread')),
  listBrandMembers: vi.fn(async () => []),
  getClosedThisWeekCount: closedCount,
  getRefreshedThisWeekCount: refreshedCount,
  getAuditInboxPages: async () => Promise.reject(new Error('unread')),
  getContentAreaCard: async () => Promise.reject(new Error('unread')),
  getPromptsAreaCard: async () => Promise.reject(new Error('unread')),
}));
vi.mock('@/lib/actions/action-center', () => ({
  getActions,
  getActionsAffected,
  getActionProofTags,
  updateActionStatus,
}));
const refreshedCount = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('@/stores/use-auth-store', () => ({
  useAuthStore: (selector: (state: { user: { id: string } }) => unknown) =>
    selector({ user: { id: 'user-id' } }),
}));
// The last visit is kept in the browser: an in-memory one here.
const visits = vi.hoisted(() => new Map<string, string>());
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => visits.get(key) ?? null,
    setItem: (key: string, value: string) => void visits.set(key, value),
    removeItem: (key: string) => void visits.delete(key),
    clear: () => visits.clear(),
  },
});
// A row's Start now (AC plan P-3) reads its work through content-drafts, which needs the
// server's Supabase client; the list's rows are stubbed here.
vi.mock('@/components/action-center/start-now', () => ({
  useStartNow: () => ({ busy: false, start: vi.fn() }),
}));
vi.mock('@/lib/actions/content-drafts', () => ({ getStartNowWork: vi.fn() }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
vi.mock('@/hooks/use-first-run', () => ({
  useFirstRun: () => null,
  onFirstRunFinished: (listener: (brandId: string) => void) => {
    firstRun.finished.add(listener);
    return () => firstRun.finished.delete(listener);
  },
}));
vi.mock('@/lib/download', () => ({ saveBlob, downloadsClosed: () => false }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => children,
}));
// The tabs as a row: their right holds the page's range and header actions.
vi.mock('@/components/action-center/action-center-tabs', () => ({
  ActionCenterTabs: ({ actions }: { actions?: React.ReactNode }) => (
    <div data-testid="tabs-row">{actions}</div>
  ),
}));
// The table as the page renders it: its rows in order, its sort, and where a header click goes.
const table = vi.hoisted(() => ({
  props: null as {
    actions: ActionItem[];
    newIds?: Set<string>;
    sort?: string;
    onSortChange?: (sort: string) => void;
    proofs?: Record<string, unknown>;
    showResult?: boolean;
  } | null,
}));
vi.mock('@/components/action-center/action-table', () => ({
  ActionTable: (props: NonNullable<typeof table.props>) => {
    table.props = props;
    return null;
  },
}));
// The Board as the page renders it (development plan, item 02): its actions and where a move goes.
const board = vi.hoisted(() => ({
  props: null as {
    actions: ActionItem[];
    onMove: (action: ActionItem, status: string) => void;
  } | null,
}));
vi.mock('@/components/action-center/action-board', () => ({
  ActionBoard: (props: NonNullable<typeof board.props>) => {
    board.props = props;
    return <div data-testid="board" />;
  },
}));
// The drawer as the page opens it: its action, and where it reports a change.
const drawer = vi.hoisted(() => ({
  props: null as {
    action: ActionItem | null;
    onPatched: (id: string, patch: Partial<ActionItem>) => void;
  } | null,
}));
vi.mock('@/components/action-center/action-drawer', () => ({
  ActionDrawer: (props: NonNullable<typeof drawer.props>) => {
    drawer.props = props;
    return null;
  },
}));
// New action's side panel as the page opens it: whether it is open, and where it says it made one.
const sheet = vi.hoisted(() => ({
  props: null as {
    open: boolean;
    onCreated: (made: { actionId: string; actionNo: number }) => void;
  } | null,
}));
vi.mock('@/components/action-center/new-action-sheet', () => ({
  NewActionSheet: (props: NonNullable<typeof sheet.props>) => {
    sheet.props = props;
    return null;
  },
}));
const { default: ActionCenterActionsPage } = await import('./page');
const { ChatPageSetterContext } = await import('@/components/chat/panel/chat-panel-context');

let container: HTMLDivElement;
let root: Root;

// Export CSV is an icon at the tabs' right (the redesign's header), named by its aria-label.
const exportButton = () =>
  container.querySelector<HTMLButtonElement>(
    '[data-testid="tabs-row"] button[aria-label="exportCsv"]',
  )!;

/** The key figures are on Summary, beside List and Board. */
const showSummary = () =>
  act(async () =>
    container.querySelector<HTMLButtonElement>('[data-action="actions.view.summary"]')!.click(),
  );
/** What a figure on Summary narrowed the list to: a chip with its × on the List. */
const focusChip = () => container.querySelector('[data-slot="actions-focus-filter"]');

const openUpgrade = vi.fn();
async function render(isLocked = false) {
  await act(async () =>
    root.render(
      <UpgradeDialogContext.Provider
        value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
      >
        <ActionCenterActionsPage />
      </UpgradeDialogContext.Provider>,
    ),
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  getActions.mockReset().mockResolvedValue([action]);
  getActionProofTags.mockReset().mockResolvedValue({});
  closedCount.mockReset().mockResolvedValue(0);
  refreshedCount.mockReset().mockResolvedValue(0);
  resetViewFacts();
  visits.clear();
  role.canManage = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  getActionsAffected.mockReset();
  saveBlob.mockReset();
  toast.mockReset();
  toast.error.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the Stale filter (00432)', () => {
  it('lists only New actions no one has worked on for a month, from the URL', async () => {
    window.history.replaceState(null, '', '/?status=stale');
    const stale: ActionItem = { ...action, id: 'a2', staleAt: '2026-10-31T03:00:00Z' };
    const leftNew: ActionItem = {
      ...action,
      id: 'a3',
      status: 'on_hold',
      staleAt: '2026-10-31T03:00:00Z',
    };
    getActions.mockResolvedValue([action, stale, leftNew]);
    getActionsAffected.mockResolvedValue({});
    await render();
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a2']);
  });
});

describe('closed actions (History moved into Actions, PR 6b)', () => {
  it('lists the completed ones closed in the range picked, with the Result column', async () => {
    const day = 86_400_000;
    const recent = new Date(Date.now() - 3 * day).toISOString();
    const old = new Date(Date.now() - 60 * day).toISOString();
    window.history.replaceState(null, '', '/?status=completed&closed=7d');
    getActions.mockResolvedValue([
      action,
      { ...action, id: 'c1', status: 'completed', completedAt: recent },
      { ...action, id: 'c2', status: 'completed', completedAt: old },
    ]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(table.props!.actions.map((a) => a.id)).toEqual(['c1']);
    expect(table.props!.showResult).toBe(true);
    expect(container.textContent).toContain('filters.closed');
  });

  it('shows no Closed filter and no Result column on the open ones', async () => {
    window.history.replaceState(null, '', '/');
    getActions.mockResolvedValue([action]);
    await render();
    expect(table.props!.showResult).toBe(false);
    expect(container.textContent).not.toContain('filters.closed');
  });
});

describe('the Open status (AC-01)', () => {
  const allPill = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('allActions'));
  const actions: ActionItem[] = [
    action,
    { ...action, id: 'a2', status: 'in_progress' },
    { ...action, id: 'a3', status: 'on_hold' },
    { ...action, id: 'a4', status: 'completed' },
    { ...action, id: 'a5', status: 'dismissed' },
  ];

  it('opens on new, in progress and on hold actions, and All counts them as Today does', async () => {
    window.history.replaceState(null, '', '/');
    getActions.mockResolvedValue(actions);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(allPill()?.textContent).toBe('allActions3');
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a1', 'a2', 'a3']);
  });

  it('lists every status on All, from the URL', async () => {
    window.history.replaceState(null, '', '/?status=all');
    getActions.mockResolvedValue(actions);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(allPill()?.textContent).toBe('allActions5');
  });

  it('says there are no open actions when every action is closed', async () => {
    window.history.replaceState(null, '', '/');
    getActions.mockResolvedValue([{ ...action, status: 'completed' }]);
    await render();
    expect(container.textContent).toContain('noOpen');
    const showAll = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'showAllStatuses',
    );
    await act(async () => showAll!.click());
    expect(container.textContent).not.toContain('noOpen');
  });
});

describe('the KPI chip (?kpi=, from a Visibility card’s "N open actions")', () => {
  const chip = () => container.querySelector<HTMLElement>('[data-slot="actions-kpi-filter"]');
  const visibilityWork: ActionItem = { ...action, id: 'a2', kpiKeys: ['ai_visibility'] };
  const citationsWork: ActionItem = { ...action, id: 'a3', kpiKeys: ['citations'] };

  it('lists only the KPI’s actions, and its × lets it go', async () => {
    window.history.replaceState(null, '', '/?kpi=ai_visibility');
    getActions.mockResolvedValue([action, visibilityWork, citationsWork]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(chip()!.textContent).toBe('kpiFilter1');
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a2']);

    await act(async () =>
      chip()!.querySelector<HTMLButtonElement>('button[aria-label="kpiFilterClear"]')!.click(),
    );
    expect(chip()).toBeNull();
    await act(async () => exportButton().click());
    expect(getActionsAffected.mock.lastCall![1]).toHaveLength(3);
  });

  it('ignores a KPI it does not know', async () => {
    window.history.replaceState(null, '', '/?kpi=not_a_kpi');
    getActions.mockResolvedValue([action, visibilityWork]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(chip()).toBeNull();
    await act(async () => exportButton().click());
    expect(getActionsAffected.mock.lastCall![1]).toHaveLength(2);
  });
});

describe('the From Products chip (ECOM-013)', () => {
  const chip = () =>
    [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('fromProducts'),
    );
  const product: ActionItem = { ...action, id: 'a2', category: 'growth', kind: 'shopping_product' };
  const category: ActionItem = {
    ...action,
    id: 'a3',
    category: 'compete',
    kind: 'shopping_category',
  };

  it('lists only what Product Visibility sent, and lets it go on a second click', async () => {
    getActions.mockResolvedValue([action, product, category]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(chip()!.textContent).toBe('fromProducts2');
    expect(chip()!.getAttribute('aria-pressed')).toBe('false');

    await act(async () => chip()!.click());
    expect(chip()!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a2', 'a3']);

    await act(async () => chip()!.click());
    await act(async () => exportButton().click());
    expect(getActionsAffected.mock.lastCall![1]).toHaveLength(3);
  });

  it('opens on it from the URL, and shows no chip without such an action', async () => {
    window.history.replaceState(null, '', '/?from=products');
    getActions.mockResolvedValue([action, product]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(chip()!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a2']);

    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/');
    getActions.mockResolvedValue([action]);
    await render();
    expect(chip()).toBeUndefined();
  });

  it('shows the chip on from the URL with no such action left, to turn it off', async () => {
    window.history.replaceState(null, '', '/?from=products');
    getActions.mockResolvedValue([action]);
    getActionsAffected.mockResolvedValue({});
    await render();
    expect(chip()!.textContent).toBe('fromProducts0');
    expect(chip()!.getAttribute('aria-pressed')).toBe('true');

    await act(async () => chip()!.click());
    expect(chip()).toBeUndefined();
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['a1']);
  });
});

describe('New action', () => {
  const newAction = () =>
    container.querySelector<HTMLButtonElement>(
      '[data-slot="actions-list"] [data-action="actions.newAction"]',
    );

  it('opens its panel from the card’s head for an admin or a manager, and reads the list again once one is made', async () => {
    await render();
    expect(newAction()?.textContent).toBe('newAction.button');
    expect(sheet.props?.open).toBe(false);
    await act(async () => newAction()!.click());
    expect(sheet.props?.open).toBe(true);
    const reads = getActions.mock.calls.length;
    await act(async () => sheet.props!.onCreated({ actionId: 'a1', actionNo: 97 }));
    expect(getActions.mock.calls.length).toBeGreaterThan(reads);
  });

  it('opens its panel once from Today’s and the Playbook’s link', async () => {
    window.history.replaceState(null, '', '/?new=1');
    await render();
    expect(sheet.props?.open).toBe(true);
    expect(new URLSearchParams(window.location.search).get('new')).toBeNull();
  });

  it('is not there for a member', async () => {
    role.canManage = false;
    await render();
    expect(newAction()).toBeNull();
  });

  it('opens the upgrade dialog on a read-only workspace', async () => {
    await render(true);
    await act(async () => newAction()!.click());
    expect(openUpgrade).toHaveBeenCalled();
    expect(sheet.props?.open).toBe(false);
  });
});

describe('the actions list Export CSV', () => {
  it("adds each action's affected count and names, in a file Excel reads as UTF-8", async () => {
    getActionsAffected.mockResolvedValue({
      a1: { count: 3, items: ['Best coffee subscription?', 'Coffee delivery'] },
    });
    await render();
    await act(async () => exportButton().click());

    expect(getActionsAffected).toHaveBeenCalledWith('brand-id', ['a1']);
    const [blob, fileName] = saveBlob.mock.calls[0] as [Blob, string];
    expect(fileName).toMatch(/^ansvisor_acme_actions_\d{4}-\d{2}-\d{2}\.csv$/);
    const bytes = await new Promise<Uint8Array>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.readAsArrayBuffer(blob);
    });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [header, row] = new TextDecoder().decode(bytes.slice(3)).split('\n');
    expect(header).toContain(',signal_count,affected_count,affected_items,created');
    expect(row).toContain(',3,3,Best coffee subscription?; Coffee delivery,');
    // Each row starts with the code the list shows and Chat names it by.
    expect(header.startsWith('number,')).toBe(true);
    expect(row.startsWith('AC-35,')).toBe(true);
    expect(exportButton().disabled).toBe(false);
  });

  it('says so when the affected items cannot be read, and downloads nothing', async () => {
    getActionsAffected.mockRejectedValue(new Error('offline'));
    await render();
    await act(async () => exportButton().click());

    expect(toast.error).toHaveBeenCalledWith('export.exportFailed');
    expect(saveBlob).not.toHaveBeenCalled();
    expect(exportButton().disabled).toBe(false);
  });

  it("holds the button while it reads, and drops the file once the brand's view is gone", async () => {
    let answer: (value: unknown) => void = () => {};
    getActionsAffected.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render();
    await act(async () => exportButton().click());
    expect(exportButton().disabled).toBe(true);

    act(() => root.unmount());
    await act(async () => answer({}));
    expect(saveBlob).not.toHaveBeenCalled();
    // Mounted again for afterEach's unmount.
    root = createRoot(container);
  });
});

const text = () => container.textContent ?? '';

describe('the actions list', () => {
  it('tags an action whose change is proven or still being measured (Proof Engine PR 3)', async () => {
    const measured = { ...action, id: 'a2', actionNo: 36, status: 'completed' as const };
    getActions.mockResolvedValue([action, measured]);
    getActionProofTags.mockResolvedValue({
      a1: { kind: 'measuring' },
      a2: { kind: 'proven', effect: 6.2 },
    });
    window.history.replaceState(null, '', '/?status=all');
    await render();
    expect(getActionProofTags).toHaveBeenCalledWith('brand-id', ['a1', 'a2']);
    // The table, mocked here, gets each one by its action's id (action-table.test.tsx draws them).
    expect(table.props?.proofs).toEqual({
      a1: { kind: 'measuring' },
      a2: { kind: 'proven', effect: 6.2 },
    });
  });

  it('lists the actions only, with the filters, and keeps the key figures on Summary', async () => {
    await render();
    expect(container.querySelector('[data-actions-summary]')).toBeNull();
    expect(text()).not.toContain('card.title');
    expect(exportButton()).not.toBeNull();
    await showSummary();
    expect(container.querySelector('[data-actions-summary]')).not.toBeNull();
    expect(
      [...container.querySelectorAll('[data-summary-card]')].map((card) =>
        card.getAttribute('data-summary-card'),
      ),
    ).toEqual(['top', 'atRisk', 'opportunities']);
    // The list's filters don't narrow it.
    expect(container.querySelector('[data-slot="actions-toolbar"]')!.className).toContain('hidden');
  });

  it('is the All view of the card Today and the Playbook share, its count the open actions', async () => {
    getActions.mockResolvedValue([action, { ...action, id: 'c', status: 'completed' }]);
    await render();
    const card = container.querySelector('[data-slot="actions-list"]')!;
    const views = [...card.querySelectorAll('[data-action-view]')];
    expect(views.map((view) => view.getAttribute('data-action-view'))).toEqual([
      'today',
      'playbook',
      'all',
    ]);
    expect(views[2].getAttribute('aria-current')).toBe('page');
    expect(card.querySelector('[data-count="all"]')?.textContent).toBe('1');
    // Today and the Playbook weren't open this visit: no number made up for them.
    expect(card.querySelector('[data-count="today"]')).toBeNull();
    expect(card.querySelector('[data-count="playbook"]')).toBeNull();
  });

  it("holds its categories, view, sort, filters and search on the list's card, above the rows (owner, 11 Dec 2026)", async () => {
    await render();
    const card = container.querySelector('[data-slot="actions-list"]')!;
    expect(card).not.toBeNull();
    const toolbar = card.querySelector('[data-slot="actions-toolbar"]')!;
    expect(toolbar).not.toBeNull();
    // The category chips; ＋ New action is in the card's head.
    expect(toolbar.querySelectorAll('button[aria-pressed]').length).toBeGreaterThanOrEqual(2);
    expect(toolbar.querySelector('[data-action="actions.newAction"]')).toBeNull();
    expect(card.querySelector('[data-action="actions.newAction"]')).not.toBeNull();
    // List / Board at the tabs' right, as on Today and the Playbook.
    expect(toolbar.querySelector('[data-action="actions.view.board"]')).toBeNull();
    expect(
      container.querySelector('[data-testid="tabs-row"] [data-action="actions.view.board"]'),
    ).not.toBeNull();
    // The search, on the card too.
    expect(toolbar.querySelector('input')).not.toBeNull();
    // The views' switch comes first, then the toolbar, the rows after it, in the same card.
    expect(card.children[1]).toBe(toolbar);
    expect(card.firstElementChild!.querySelector('[data-action-view]')).not.toBeNull();
    expect(table.props).not.toBeNull();
  });

  it('reads the list again when the first run finishes, and once more for the first actions', async () => {
    await render();
    expect(getActions).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      // Another brand's run: nothing to read here.
      await act(async () => firstRun.finished.forEach((listener) => listener('other-brand')));
      expect(getActions).toHaveBeenCalledTimes(1);

      await act(async () => firstRun.finished.forEach((listener) => listener('brand-id')));
      expect(getActions).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(90_000);
      });
      expect(getActions).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Chat's Open in Action Center (actions/[id]) names the action's brand, so its drawer opens. */
  it('switches to the brand a link names, once, when it is one of the person’s', async () => {
    setActiveBrand.mockClear();
    window.history.replaceState(null, '', '/?action=a1&brand=other-brand');
    await render();
    expect(setActiveBrand).toHaveBeenCalledWith('other-brand');
    expect(setActiveBrand).toHaveBeenCalledTimes(1);
    act(() => root.unmount());
    root = createRoot(container);
    setActiveBrand.mockClear();
    window.history.replaceState(null, '', '/?action=a1&brand=not-theirs');
    await render();
    expect(setActiveBrand).not.toHaveBeenCalled();
  });

  /** Where actions/[id] sends a Chat answer's "AC-1497": its drawer, or none for an action not here. */
  it('opens the drawer of the action a link names, and none for one it doesn’t hold', async () => {
    const opened = () => drawer.props?.action?.id ?? null;
    window.history.replaceState(null, '', '/?action=a1&brand=brand-id');
    await render();
    expect(opened()).toBe('a1');
    act(() => root.unmount());
    root = createRoot(container);
    drawer.props = null;
    window.history.replaceState(null, '', '/?action=not-here&brand=brand-id');
    await render();
    expect(opened()).toBeNull();
  });

  it('keeps a category the URL names', async () => {
    window.history.replaceState(null, '', '/?category=growth');
    table.props = null;
    getActions.mockResolvedValue([action, { ...action, id: 'g', category: 'growth' }]);
    await render();
    expect(table.props!.actions.map((row) => row.id)).toEqual(['g']);
    expect(exportButton()).not.toBeNull();
  });
});

describe('what Chat’s side panel sees (W1-08)', () => {
  it('tells the panel its filters, questions and the actions in view', async () => {
    const setPage = vi.fn();
    await act(async () =>
      root.render(
        <ChatPageSetterContext.Provider value={setPage}>
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <ActionCenterActionsPage />
          </UpgradeDialogContext.Provider>
        </ChatPageSetterContext.Provider>,
      ),
    );
    const page = setPage.mock.lastCall![0];
    expect(page).toMatchObject({
      pageName: 'title',
      // The list opens on Open (AC-01), and Chat is told so.
      filters: [{ key: 'status', label: 'status.open', value: 'open' }],
      referenceables: [{ type: 'task', id: action.id }],
    });
    expect(page.suggestions).toEqual(expect.arrayContaining(['actionsImpact', 'actionsWeek']));
    // And its view (the owner's plan, item 8): the default sort and the actions in view by code.
    expect(page.view).toEqual({
      sort: { key: 'priority', dir: 'desc' },
      rows: [{ ref: 'AC-35', label: expect.any(String) }],
      total: 1,
    });
    // Leaving the page takes it back.
    act(() => root.unmount());
    expect(setPage).toHaveBeenLastCalledWith(null);
    root = createRoot(container);
  });

  it('tells the panel the sort and search picked, and the rows on screen in that order (item 8)', async () => {
    const numbered = (n: number, priorityScore: number): ActionItem => ({
      ...action,
      id: `a${n}`,
      actionNo: n,
      brandNo: n,
      priorityScore,
    });
    getActions.mockResolvedValue([numbered(3, 40), numbered(7, 95), numbered(12, 60)]);
    const setPage = vi.fn();
    const renderWithPanel = async () => {
      act(() => root.unmount());
      root = createRoot(container);
      await act(async () =>
        root.render(
          <ChatPageSetterContext.Provider value={setPage}>
            <UpgradeDialogContext.Provider
              value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
            >
              <ActionCenterActionsPage />
            </UpgradeDialogContext.Provider>
          </ChatPageSetterContext.Provider>,
        ),
      );
      return setPage.mock.lastCall![0].view;
    };
    window.history.replaceState(null, '', '/?sort=priority');
    const sorted = await renderWithPanel();
    expect(sorted).toMatchObject({ sort: { key: 'priority', dir: 'desc' }, total: 3 });
    // By the code the list shows (the brand's number), in the list's order.
    expect(sorted.rows.map((row: { ref: string }) => row.ref)).toEqual(['AC-07', 'AC-12', 'AC-03']);
    // A search that finds none: its words, no rows, and how many match.
    window.history.replaceState(null, '', '/?sort=priority_asc&q=nothing-like-this');
    expect(await renderWithPanel()).toEqual({
      sort: { key: 'priority', dir: 'asc' },
      search: 'nothing-like-this',
      rows: [],
      total: 0,
    });
    // Before the list is read: no rows and no count yet.
    getActions.mockReturnValue(new Promise(() => {}));
    window.history.replaceState(null, '', '/?sort=due_date');
    expect(await renderWithPanel()).toEqual({ sort: { key: 'due_date', dir: 'asc' } });
  });

  it('asks how to finish the first of the Top actions, whatever order the list came in', async () => {
    const opportunity = (id: string, title: string, priorityScore: number): ActionItem => ({
      ...action,
      id,
      kind: 'content_opportunity',
      payload: { title },
      priorityScore,
    });
    getActions.mockResolvedValue([
      opportunity('low', 'Low one', 20),
      opportunity('high', 'High one', 95),
      opportunity('mid', 'Mid one', 60),
    ]);
    const setPage = vi.fn();
    await act(async () =>
      root.render(
        <ChatPageSetterContext.Provider value={setPage}>
          <UpgradeDialogContext.Provider
            value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade }}
          >
            <ActionCenterActionsPage />
          </UpgradeDialogContext.Provider>
        </ChatPageSetterContext.Provider>,
      ),
    );
    expect(setPage.mock.lastCall![0].suggestions[0]).toBe('actionHow: High one');
  });
});

/**
 * The list opens on the highest Priority Score, as Today picks from it (owner,
 * 27 Dec 2026). Newest (by creation, shown nowhere) is gone, its old links
 * landing on the one date sort, Updated; the Updated header flips it.
 */
describe('the list’s order', () => {
  const at = (id: string, actionNo: number, updatedAt: string, createdAt: string): ActionItem => ({
    ...action,
    id,
    actionNo,
    updatedAt,
    createdAt,
  });
  // Created newest first, but updated in another order: Newest used to list a, b, c.
  const rows = [
    {
      ...at('a', 3, '2026-10-29T00:00:00+00:00', '2026-11-01T00:00:00+00:00'),
      priorityScore: 40,
    },
    {
      ...at('b', 2, '2026-11-09T00:00:00+00:00', '2026-10-20T00:00:00+00:00'),
      priorityScore: 10,
    },
    {
      ...at('c', 1, '2026-11-08T00:00:00+00:00', '2026-10-10T00:00:00+00:00'),
      priorityScore: 70,
    },
  ];
  const ids = () => table.props!.actions.map((row) => row.id);
  const sortParam = () => new URLSearchParams(window.location.search).get('sort');
  /** The URL is written 300ms after a change. */
  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    table.props = null;
    getActions.mockResolvedValue(rows);
  });
  afterEach(() => vi.useRealTimers());

  it('opens on the highest Priority Score first, with no sort in the URL', async () => {
    await render();
    expect(table.props!.sort).toBe('priority');
    expect(ids()).toEqual(['c', 'a', 'b']);
    expect(text()).toContain('sort.priority');
    await settle();
    expect(sortParam()).toBeNull();
  });

  it('takes an old link’s ?sort=newest to the same date sort', async () => {
    window.history.replaceState(null, '', '/?sort=newest&status=new');
    await render();
    expect(table.props!.sort).toBe('updated');
    expect(ids()).toEqual(['b', 'c', 'a']);
    await settle();
    expect(sortParam()).toBe('updated');
    expect(new URLSearchParams(window.location.search).get('status')).toBe('new');
  });

  it('turns the other way round on a header click, and back, in the URL', async () => {
    await render();
    await act(async () => table.props!.onSortChange!('updated_asc'));
    expect(ids()).toEqual(['a', 'c', 'b']);
    expect(table.props!.sort).toBe('updated_asc');
    expect(text()).toContain('sort.updated_asc');
    await settle();
    expect(sortParam()).toBe('updated_asc');

    await act(async () => table.props!.onSortChange!('updated'));
    expect(ids()).toEqual(['b', 'c', 'a']);
    await settle();
    expect(sortParam()).toBe('updated');
  });

  it('keeps a sort the URL names, and takes the default out of it', async () => {
    window.history.replaceState(null, '', '/?sort=updated_asc');
    await render();
    expect(ids()).toEqual(['a', 'c', 'b']);

    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/?sort=priority');
    await render();
    expect(table.props!.sort).toBe('priority');
    expect(ids()).toEqual(['c', 'a', 'b']);
    await settle();
    expect(sortParam()).toBeNull();
  });
});

/** Owner's feedback (14 Nov): Chat says "AC-251"; the list's search finds it. */
describe('finding an action by its code', () => {
  const numbered = (id: string, actionNo: number): ActionItem => ({ ...action, id, actionNo });
  const ids = () => table.props?.actions.map((row) => row.id) ?? [];

  beforeEach(() => {
    getActions.mockResolvedValue([
      numbered('n251', 251),
      numbered('n2510', 2510),
      numbered('n1251', 1251),
      numbered('n25', 25),
    ]);
  });

  for (const query of ['AC-251', 'ac-251', '251']) {
    it(`lists only AC-251 for “${query}”`, async () => {
      table.props = null;
      window.history.replaceState(null, '', `/?q=${encodeURIComponent(query)}`);
      await render();
      expect(ids()).toEqual(['n251']);
    });
  }

  it('lists nothing for a number no action has, and every action without a search', async () => {
    table.props = null;
    window.history.replaceState(null, '', '/?q=AC-999');
    await render();
    expect(table.props).toBeNull();
    expect(text()).toContain('noResults');

    act(() => root.unmount());
    root = createRoot(container);
    window.history.replaceState(null, '', '/');
    await render();
    expect(ids()).toHaveLength(4);
  });
});

/**
 * The count stayed level while new actions came, so people thought older
 * ones were deleted: the summary says what is open, what closed this week
 * and what is new since the last visit, and the rows say New.
 */
describe('the summary and the New marks', () => {
  const visitKey = 'aeo:actions-visit:user-id:brand-id';
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const summary = () => container.querySelector('[data-actions-summary]')?.textContent ?? '';
  const closedButton = () =>
    [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('summary.closed'),
    )!;

  it('counts the open actions and those closed this week, and marks nothing on a first visit', async () => {
    closedCount.mockResolvedValue(12);
    table.props = null;
    await render();
    await showSummary();
    expect(closedCount).toHaveBeenCalledWith('brand-id');
    expect(summary()).toContain('summary.openLabel:1');
    expect(summary()).toContain('summary.closed:12');
    expect(summary()).not.toContain('summary.new');
    expect(table.props!.newIds!.size).toBe(0);
    // This visit is kept for the next one.
    expect(Date.parse(visits.get(visitKey)!)).toBeGreaterThan(Date.now() - 60_000);
  });

  it('marks the actions created since the last visit, not those only updated since', async () => {
    visits.set(visitKey, daysAgo(2));
    getActions.mockResolvedValue([
      { ...action, id: 'fresh', createdAt: daysAgo(1), updatedAt: daysAgo(1) },
      { ...action, id: 'touched', createdAt: daysAgo(10), updatedAt: daysAgo(1) },
    ]);
    table.props = null;
    await render();
    await showSummary();
    expect([...table.props!.newIds!]).toEqual(['fresh']);
    expect(summary()).toContain('summary.new:1');
  });

  it('says how many actions were refreshed this week, apart from those closed', async () => {
    refreshedCount.mockResolvedValue(5);
    await render();
    await showSummary();
    expect(refreshedCount).toHaveBeenCalledWith('brand-id');
    expect(summary()).toContain('summary.refreshed:5');
  });

  it('says nothing about refreshing when none was', async () => {
    await render();
    await showSummary();
    expect(summary()).not.toContain('summary.refreshed');
  });

  it('lists a replaced action as refreshed, not closed this week', async () => {
    const { isClosedThisWeek, isRefreshedThisWeek } =
      await import('@/lib/action-center/actions-visit');
    const replaced = { status: 'dismissed' as const, updatedAt: daysAgo(1), replaced: true };
    expect(isClosedThisWeek(replaced, new Date())).toBe(false);
    expect(isRefreshedThisWeek(replaced, new Date())).toBe(true);
    expect(isClosedThisWeek({ ...replaced, replaced: false }, new Date())).toBe(true);
    // Nor one that closed on its own once its signals resolved.
    const resolved = { ...replaced, replaced: false, signalsResolved: true };
    expect(isClosedThisWeek(resolved, new Date())).toBe(false);
    expect(isRefreshedThisWeek(resolved, new Date())).toBe(false);
  });

  it('leaves the closed count out when it cannot be read', async () => {
    closedCount.mockRejectedValue(new Error('offline'));
    await render();
    await showSummary();
    expect(summary()).toContain('summary.openLabel:1');
    expect(summary()).not.toContain('summary.closed');
  });

  it('lists the actions closed this week on a click, and lets them go on a second', async () => {
    closedCount.mockResolvedValue(2);
    getActions.mockResolvedValue([
      action,
      { ...action, id: 'done', status: 'completed', updatedAt: daysAgo(1) },
      { ...action, id: 'dropped', status: 'dismissed', updatedAt: daysAgo(3) },
      { ...action, id: 'old', status: 'completed', updatedAt: daysAgo(30) },
    ]);
    getActionsAffected.mockResolvedValue({});
    await render();
    await showSummary();
    await act(async () => closedButton().click());
    // Back on the List, on what it counted.
    expect(container.querySelector('[data-actions-summary]')).toBeNull();
    expect(focusChip()).not.toBeNull();
    await act(async () => exportButton().click());
    expect(getActionsAffected).toHaveBeenLastCalledWith('brand-id', ['done', 'dropped']);

    // Again: every status, as the click left the Status filter.
    await showSummary();
    expect(closedButton().getAttribute('aria-pressed')).toBe('true');
    await act(async () => closedButton().click());
    expect(focusChip()).toBeNull();
    await act(async () => exportButton().click());
    expect(getActionsAffected.mock.lastCall![1]).toHaveLength(4);
  });
});

/**
 * The summary as four cards (the redesign): the open actions with what is new,
 * the split and this week's counts, then Start here, At risk and Opportunities.
 * Each card narrows the list to what it counts, as the cards did before.
 */
describe('the four summary cards', () => {
  const visitKey = 'aeo:actions-visit:user-id:brand-id';
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const card = (name: string) =>
    container.querySelector<HTMLButtonElement>(`[data-summary-card="${name}"]`)!;
  const openCard = () => container.querySelector('[data-actions-summary]')!;
  const value = (el: Element) => el.querySelector('.tabular-nums')?.textContent;
  const lineButton = (prefix: string) =>
    [...openCard().querySelectorAll('button')].find((b) => b.textContent?.startsWith(prefix))!;
  const exported = () => getActionsAffected.mock.lastCall![1] as string[];

  // Two at risk (Recover, Fix), one opportunity (Growth), one other (Compete) open;
  // one in progress, one closed.
  const rows: ActionItem[] = [
    { ...action, id: 'recover', category: 'recover', priorityScore: 90, priorityLevel: 'critical' },
    { ...action, id: 'fix', category: 'fix', priorityScore: 40, priorityLevel: 'medium' },
    {
      ...action,
      id: 'growth',
      category: 'growth',
      status: 'in_progress',
      priorityScore: 70,
      priorityLevel: 'high',
    },
    { ...action, id: 'compete', category: 'compete', priorityScore: 20, priorityLevel: 'low' },
    { ...action, id: 'closed', category: 'growth', status: 'completed', updatedAt: daysAgo(40) },
  ];

  beforeEach(() => {
    getActions.mockResolvedValue(rows);
    getActionsAffected.mockResolvedValue({});
  });

  it('counts the open actions, the top ones, at risk and opportunities with their share', async () => {
    await render();
    await showSummary();
    expect(value(openCard())).toBe('4');
    expect(openCard().textContent).toContain('summary.openLabel:4');
    expect(value(card('top'))).toBe('4');
    expect(value(card('atRisk'))).toBe('2');
    expect(value(card('opportunities'))).toBe('1');
    expect(card('atRisk').textContent).toContain('cards.share');
    expect(card('opportunities').textContent).toContain('cards.opportunitiesSub');
    // The highest level among open actions, in its colour, named for screen readers.
    const highest = card('top').querySelector('[data-summary-highest]')!;
    expect(highest.getAttribute('data-summary-highest')).toBe('critical');
    expect(highest.className).toContain('text-red-600');
    expect(highest.textContent).toContain('cards.highest');
    // In progress and the week's counts on the open card's line.
    expect(lineButton('summary.inProgress').textContent).toBe('summary.inProgress:1');
  });

  it('draws the split as one bar screen readers read as counts', async () => {
    await render();
    await showSummary();
    const bar = openCard().querySelector('[role="img"]')!;
    expect(bar.getAttribute('aria-label')).toBe('summary.bar');
    const [risk, growth, other] = [...bar.children] as HTMLElement[];
    expect(risk.style.width).toBe('50%');
    expect(growth.style.width).toBe('25%');
    expect(other.className).toContain('flex-1');
  });

  it('shows the new-since-your-last-visit pill only when something is new', async () => {
    // A visit with nothing created since: no pill.
    visits.set(visitKey, daysAgo(0));
    await render();
    await showSummary();
    expect(openCard().querySelector('[data-summary-new]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    visits.set(visitKey, daysAgo(2));
    getActions.mockResolvedValue([
      ...rows,
      { ...action, id: 'fresh', createdAt: daysAgo(1), updatedAt: daysAgo(1) },
    ]);
    await render();
    await showSummary();
    expect(openCard().querySelector('[data-summary-new]')?.textContent).toBe('summary.new:1');
  });

  for (const [name, ids] of [
    ['atRisk', ['recover', 'fix']],
    ['opportunities', ['growth']],
    ['top', ['recover', 'fix', 'growth', 'compete']],
  ] as const) {
    it(`narrows the list to what ${name} counts on a click, and lets it go on a second`, async () => {
      await render();
      await showSummary();
      expect(card(name).getAttribute('aria-pressed')).toBe('false');
      await act(async () => card(name).click());
      expect(focusChip()).not.toBeNull();
      await act(async () => exportButton().click());
      expect([...exported()].sort()).toEqual([...ids].sort());

      await showSummary();
      expect(card(name).getAttribute('aria-pressed')).toBe('true');
      await act(async () => card(name).click());
      expect(focusChip()).toBeNull();
      await act(async () => exportButton().click());
      expect(exported()).toHaveLength(4);
    });
  }

  it('lists the actions in progress from the open card’s line, as the In Progress card did', async () => {
    await render();
    await showSummary();
    await act(async () => lineButton('summary.inProgress').click());
    expect(focusChip()).not.toBeNull();
    await act(async () => exportButton().click());
    expect(exported()).toEqual(['growth']);
  });

  it('lets a figure’s rows go with the chip’s ×', async () => {
    await render();
    await showSummary();
    await act(async () => card('atRisk').click());
    await act(async () => focusChip()!.querySelector('button')!.click());
    expect(focusChip()).toBeNull();
    await act(async () => exportButton().click());
    expect(exported()).toHaveLength(4);
  });

  it('keeps Export CSV an icon named on hover at the tabs’ right, held with nothing to export', async () => {
    window.history.replaceState(null, '', '/?q=nothing-like-this');
    await render();
    const button = exportButton();
    expect(button.textContent).toBe('');
    expect(button.closest('[data-slot="header-icon-action"]')).not.toBeNull();
    expect(button.disabled).toBe(true);
  });
});

describe('List or Board (development plan, item 02)', () => {
  const actions: ActionItem[] = [
    action,
    { ...action, id: 'a2', status: 'in_progress', category: 'growth' },
    { ...action, id: 'a3', status: 'completed' },
    { ...action, id: 'a4', status: 'dismissed' },
  ];
  const viewParam = () => new URLSearchParams(window.location.search).get('view');
  const switchTo = (view: string) =>
    container.querySelector<HTMLButtonElement>(`[data-action="actions.view.${view}"]`)!;
  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    table.props = null;
    board.props = null;
    updateActionStatus.mockClear();
    getActions.mockResolvedValue(actions);
  });
  afterEach(() => vi.useRealTimers());

  it('opens on the List, with no view in the URL', async () => {
    await render();
    expect(switchTo('list').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-testid="board"]')).toBeNull();
    expect(table.props!.actions.map((a) => a.id)).toEqual(['a1', 'a2']);
    await settle();
    expect(viewParam()).toBeNull();
  });

  it('shows the Board for every status, with the other filters, and no Status filter or sort', async () => {
    window.history.replaceState(null, '', '/?view=board&status=new&category=recover');
    await render();
    expect(switchTo('board').getAttribute('aria-pressed')).toBe('true');
    // The category still narrows it; the status doesn't: the columns are the statuses.
    expect(board.props!.actions.map((a) => a.id)).toEqual(['a1', 'a3', 'a4']);
    expect(container.textContent).not.toContain('filters.status');
    expect(container.textContent).not.toContain('sort.label');
    expect(container.textContent).toContain('board.hint');
  });

  it('keeps the choice in the URL, and List takes it out again', async () => {
    await render();
    await act(async () => switchTo('board').click());
    await settle();
    expect(viewParam()).toBe('board');
    expect(container.querySelector('[data-testid="board"]')).not.toBeNull();
    await act(async () => switchTo('list').click());
    await settle();
    expect(viewParam()).toBeNull();
    expect(container.querySelector('[data-testid="board"]')).toBeNull();
  });

  it('moves a card as the row menu sets a status, then reads the list again', async () => {
    window.history.replaceState(null, '', '/?view=board');
    await render();
    const reads = getActions.mock.calls.length;
    await act(async () => board.props!.onMove(action, 'in_progress'));
    expect(updateActionStatus).toHaveBeenCalledWith('brand-id', 'a1', 'in_progress', null);
    expect(getActions.mock.calls.length).toBe(reads + 1);
  });
});
