import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Brand } from '@/types';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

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

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (selector: (state: { getActiveBrand: () => Brand }) => unknown) =>
    selector({ getActiveBrand: () => brand }),
}));

const { getKpiSnapshots, seedKpiPresets, getKpiPresetPreview, removeKpi } = vi.hoisted(() => ({
  getKpiSnapshots: vi.fn(),
  seedKpiPresets: vi.fn(),
  getKpiPresetPreview: vi.fn(),
  removeKpi: vi.fn(),
}));
vi.mock('@/lib/actions/kpis', () => ({
  getKpiSnapshots,
  seedKpiPresets,
  getKpiPresetPreview,
  removeKpi,
}));

let canManage = true;
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ role: canManage ? 'admin' : 'analyst', canManage, canAdmin: canManage }),
}));

vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => children,
}));
// The tabs as a row: their right holds the page's range and header actions.
vi.mock('@/components/action-center/action-center-tabs', () => ({
  ActionCenterTabs: ({ actions }: { actions?: React.ReactNode }) => (
    <div data-testid="tabs-row">{actions}</div>
  ),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// The KPI drawer as the page opens it.
const { KpiFrameworkDrawer } = vi.hoisted(() => ({
  KpiFrameworkDrawer: vi.fn<(props: { open: boolean }) => null>(() => null),
}));
vi.mock('@/components/action-center/kpi-framework-drawer', () => ({ KpiFrameworkDrawer }));

const { KpiTable } = vi.hoisted(() => ({ KpiTable: vi.fn<(props: unknown) => null>(() => null) }));
vi.mock('@/components/action-center/kpi-table', () => ({ KpiTable }));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
  },
}));

const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));
import ActionCenterKpisPage from './page';

beforeEach(() => {
  getKpiSnapshots.mockResolvedValue({ configured: true, kpis: [] });
});

afterEach(() => {
  document.body.replaceChildren();
  getKpiSnapshots.mockReset();
  seedKpiPresets.mockReset();
  getKpiPresetPreview.mockReset();
  KpiTable.mockClear();
  canManage = true;
});

const snapshot = (key: string) => ({
  key,
  category: 'mentions',
  unit: 'percent',
  direction: 'higher_is_better',
  timeframe: 'monthly',
  value: 40,
  change: null,
  changeKind: 'points',
  trend: [],
  target: 48,
  progress: 83,
  status: 'on_track',
});

const openUpgrade = vi.fn();
async function renderPage(isLocked = false) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <UpgradeDialogContext.Provider
        value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
      >
        <ActionCenterKpisPage />
      </UpgradeDialogContext.Provider>,
    );
  });
  return { container, root };
}

describe('the ready-made KPIs', () => {
  it('sets them up once for an admin or manager, and says so', async () => {
    getKpiSnapshots
      .mockResolvedValueOnce({ configured: false, kpis: [], everSetUp: false })
      .mockResolvedValueOnce({ configured: true, kpis: [snapshot('positive_sentiment')] });
    seedKpiPresets.mockResolvedValue(true);
    const { container, root } = await renderPage();

    expect(seedKpiPresets).toHaveBeenCalledWith('brand-id');
    expect(getKpiSnapshots).toHaveBeenCalledTimes(2);
    expect(getKpiPresetPreview).not.toHaveBeenCalled();
    expect(container.textContent).toContain('presets.setUp');
    const props = KpiTable.mock.calls.at(-1)?.[0] as { onEdit?: unknown; kpis: unknown[] };
    expect(props.kpis).toHaveLength(1);
    expect(props.onEdit).toBeTypeOf('function');

    const dismiss = container.querySelector('button[aria-label="presets.dismiss"]') as HTMLElement;
    await act(async () => dismiss.click());
    expect(container.textContent).not.toContain('presets.setUp');
    await act(async () => root.unmount());
  });

  it('lists no Positive sentiment when staff turned the brand’s sentiment off (00622)', async () => {
    brand.sentimentEnabled = false;
    try {
      getKpiSnapshots.mockResolvedValue({
        configured: true,
        kpis: [snapshot('mentions'), snapshot('positive_sentiment')],
      });
      const { root } = await renderPage();
      const props = KpiTable.mock.calls.at(-1)?.[0] as { kpis: { key: string }[] };
      expect(props.kpis.map((k) => k.key)).toEqual(['mentions']);
      await act(async () => root.unmount());
    } finally {
      delete brand.sentimentEnabled;
    }
  });

  it('shows them unsaved, without editing, to a member who cannot set KPIs', async () => {
    canManage = false;
    getKpiSnapshots.mockResolvedValue({ configured: false, kpis: [], everSetUp: false });
    getKpiPresetPreview.mockResolvedValue([snapshot('mentions'), snapshot('positive_sentiment')]);
    const { container, root } = await renderPage();

    expect(seedKpiPresets).not.toHaveBeenCalled();
    expect(container.textContent).toContain('presets.preview');
    expect(container.textContent).not.toContain('presets.previewReadOnly');
    expect(container.textContent).not.toContain('editKpis');
    expect(container.textContent).not.toContain('addKpi');
    const props = KpiTable.mock.calls.at(-1)?.[0] as { onEdit?: unknown; kpis: unknown[] };
    expect(props.kpis).toHaveLength(2);
    expect(props.onEdit).toBeUndefined();
    await act(async () => root.unmount());
  });

  // next-intl is mocked: the upgrade dialog's label is its key.
  it('saves nothing on a read-only workspace: the set shows unsaved, as to a member', async () => {
    getKpiSnapshots.mockResolvedValue({ configured: false, kpis: [], everSetUp: false });
    getKpiPresetPreview.mockResolvedValue([snapshot('mentions')]);
    const { container, root } = await renderPage(true);
    expect(seedKpiPresets).not.toHaveBeenCalled();
    // Not "saved the first time an admin opens this tab": an admin just did.
    expect(container.textContent).toContain('presets.previewReadOnly');
    await act(async () => root.unmount());
  });

  it('edits and removes nothing on a read-only workspace: the upgrade dialog instead', async () => {
    openUpgrade.mockReset();
    getKpiSnapshots.mockResolvedValue({ configured: true, kpis: [snapshot('mentions')] });
    const { container, root } = await renderPage(true);
    const edit = container.querySelector<HTMLButtonElement>('button[aria-label="editKpis"]')!;
    await act(async () => edit.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('editKpis');
    const props = KpiTable.mock.calls.at(-1)?.[0] as { onRemove: (key: string) => void };
    await act(async () => props.onRemove('mentions'));
    expect(openUpgrade).toHaveBeenLastCalledWith('removeKpis');
    expect(removeKpi).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it('leaves the empty state to a brand whose KPIs were all removed', async () => {
    getKpiSnapshots.mockResolvedValue({ configured: false, kpis: [], everSetUp: true });
    const { container, root } = await renderPage();

    expect(seedKpiPresets).not.toHaveBeenCalled();
    expect(container.textContent).toContain('empty.title');
    await act(async () => root.unmount());
  });

  it("sets up once and keeps the note when React's development double run loads twice", async () => {
    getKpiSnapshots
      .mockResolvedValueOnce({ configured: false, kpis: [], everSetUp: false })
      .mockResolvedValueOnce({ configured: false, kpis: [], everSetUp: false })
      .mockResolvedValue({ configured: true, kpis: [snapshot('mentions')] });
    seedKpiPresets.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <StrictMode>
          <ActionCenterKpisPage />
        </StrictMode>,
      );
    });

    // The first run's load is stale once the second starts: it sets up nothing.
    expect(seedKpiPresets).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('presets.setUp');
    await act(async () => root.unmount());
  });

  it('shows the KPIs a colleague set up meanwhile', async () => {
    getKpiSnapshots
      .mockResolvedValueOnce({ configured: false, kpis: [], everSetUp: false })
      .mockResolvedValueOnce({ configured: true, kpis: [snapshot('mentions')] });
    seedKpiPresets.mockResolvedValue(false);
    const { container, root } = await renderPage();

    expect(getKpiSnapshots).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain('presets.setUp');
    expect((KpiTable.mock.calls.at(-1)?.[0] as { kpis: unknown[] }).kpis).toHaveLength(1);
    await act(async () => root.unmount());
  });

  it('keeps the empty state when the setup is refused', async () => {
    getKpiSnapshots.mockResolvedValue({ configured: false, kpis: [], everSetUp: false });
    seedKpiPresets.mockRejectedValue(new Error('Only admins and managers can set up KPIs'));
    // Read again after the attempt: still nothing.
    const { container, root } = await renderPage();

    expect(container.textContent).toContain('empty.title');
    expect(container.textContent).not.toContain('error.title');
    await act(async () => root.unmount());
  });
});

describe('KPIs status filter', () => {
  it('opens the menu with its status label and options', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<ActionCenterKpisPage />);
    });

    const trigger = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'filters',
    );
    expect(trigger).toBeDefined();

    await act(async () => trigger?.click());

    // The menu is portaled to <body>; a label outside a group would throw here.
    const menu = document.body.querySelector('[role="menu"]');
    expect(menu?.textContent).toContain('table.status');
    expect(menu?.querySelectorAll('[role="menuitemcheckbox"]')).toHaveLength(4);

    await act(async () => root.unmount());
  });
});

describe('KPIs, one of History’s views', () => {
  it('shows KPIs current, the others linking back to History', async () => {
    const { container, root } = await renderPage();
    const group = container.querySelector('[role="group"][aria-label="view.label"]')!;
    const views = [...group.children].map((v) => [
      v.textContent,
      v.getAttribute('href'),
      v.getAttribute('aria-current'),
    ]);
    expect(views).toEqual([
      ['view.kpis', null, 'page'],
      ['view.actions', '/dashboard/action-center/history', null],
      ['view.scorecard', '/dashboard/action-center/history?view=scorecard', null],
    ]);
    await act(async () => root.unmount());
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  it('sends its range, its filters and once read the KPIs listed by key, with how many', async () => {
    getKpiSnapshots.mockResolvedValue({
      configured: true,
      kpis: [snapshot('ai_visibility'), snapshot('citations')],
    });
    await renderPage();
    expect(chatPage.mock.lastCall![0]).toEqual({
      pageName: 'title',
      dateRange: { from: '30d', to: null, label: 'days' },
      filters: [],
      view: {
        rows: [
          { ref: 'ai_visibility', label: 'ai_visibility.name' },
          { ref: 'citations', label: 'citations.name' },
        ],
        total: 2,
      },
    });
  });

  it('sends no rows while it reads', async () => {
    getKpiSnapshots.mockReturnValue(new Promise(() => {}));
    await renderPage();
    expect(chatPage.mock.lastCall![0].view).toEqual({});
  });
});

describe('a KPI whose source could not be read', () => {
  it('shows the rest and says which could not be read, with Try again', async () => {
    getKpiSnapshots.mockResolvedValue({
      configured: true,
      kpis: [snapshot('mentions')],
      unread: ['ai_visibility'],
    });
    const { container, root } = await renderPage();
    const note = container.querySelector('[role="status"]');
    expect(note?.textContent).toContain('unread');
    const props = KpiTable.mock.calls.at(-1)?.[0] as { kpis: unknown[] };
    expect(props.kpis).toHaveLength(1);

    getKpiSnapshots.mockResolvedValue({ configured: true, kpis: [snapshot('mentions')] });
    const retry = [...(note?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === 'error.retry',
    ) as HTMLElement;
    await act(async () => retry.click());
    expect(container.querySelector('[role="status"]')).toBeNull();
    await act(async () => root.unmount());
  });
});

describe('a KPI read that fails or comes back late', () => {
  it('reads once more before saying it could not load', async () => {
    getKpiSnapshots
      .mockRejectedValueOnce(new Error('canceling statement due to statement timeout'))
      .mockResolvedValue({ configured: true, kpis: [snapshot('mentions')] });
    const { container, root } = await renderPage();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(getKpiSnapshots).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain('error.title');
    await act(async () => root.unmount());
  });

  it('says it could not load when the second read fails too', async () => {
    getKpiSnapshots.mockRejectedValue(new Error('down'));
    const { container, root } = await renderPage();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(container.textContent).toContain('error.title');
    await act(async () => root.unmount());
  });
});

/**
 * The redesign's header: the range at the tabs' right, then Edit KPIs as an
 * icon named on hover and Add KPI the one word button; both open the drawer.
 */
describe('KPIs header actions', () => {
  const row = (container: HTMLElement) => container.querySelector('[data-testid="tabs-row"]')!;
  const drawerOpen = () => KpiFrameworkDrawer.mock.calls.at(-1)?.[0].open;

  it('puts the range, Edit KPIs as an icon and Add KPI at the tabs’ right, both opening the drawer', async () => {
    getKpiSnapshots.mockResolvedValue({ configured: true, kpis: [snapshot('mentions')] });
    const { container, root } = await renderPage();
    const range = row(container).querySelector('[role="group"][aria-label="dateRangeAria"]')!;
    // next-intl is mocked: each preset reads as its message's key (7d, 30d, 90d).
    expect([...range.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'rangePreset.days',
      'rangePreset.days',
      'rangePreset.days',
    ]);

    const edit = row(container).querySelector<HTMLButtonElement>('button[aria-label="editKpis"]')!;
    expect(edit.textContent).toBe('');
    expect(edit.closest('[data-slot="header-icon-action"]')).not.toBeNull();
    const add = row(container).querySelector<HTMLButtonElement>('[data-action="kpis.add"]')!;
    expect(add.textContent).toBe('addKpi');

    expect(drawerOpen()).toBe(false);
    await act(async () => edit.click());
    expect(drawerOpen()).toBe(true);
    await act(async () => root.unmount());

    KpiFrameworkDrawer.mockClear();
    const again = await renderPage();
    await act(async () =>
      row(again.container).querySelector<HTMLButtonElement>('[data-action="kpis.add"]')!.click(),
    );
    expect(drawerOpen()).toBe(true);
    await act(async () => again.root.unmount());
  });

  it('keeps the range while the KPIs read, and offers Edit and Add only once they are set up', async () => {
    getKpiSnapshots.mockReturnValue(new Promise(() => {}));
    const { container, root } = await renderPage();
    expect(row(container).querySelector('[role="group"]')).not.toBeNull();
    expect(row(container).querySelector('button[aria-label="editKpis"]')).toBeNull();
    expect(row(container).querySelector('[data-action="kpis.add"]')).toBeNull();
    await act(async () => root.unmount());
  });
});
