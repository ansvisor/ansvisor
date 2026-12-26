import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

/** Opening Dashboards: the list and the dashboard come in one read. */

const reads = vi.hoisted(() => ({
  openDashboards: vi.fn(),
  getBrandFilterOptions: vi.fn(async () => ({ models: [], regions: [] })),
  getTopics: vi.fn(async () => []),
}));
vi.mock('@/lib/visibility-reads', () => reads);
const actions = vi.hoisted(() => ({
  createDashboard: vi.fn(),
  deleteDashboard: vi.fn(),
  getDashboard: vi.fn(),
  listDashboards: vi.fn(),
  saveDashboard: vi.fn(),
}));
vi.mock('@/lib/actions/dashboards', () => actions);
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => void) => fn }),
}));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: false }) }));
vi.mock('@/hooks/use-server-error', () => ({ useServerErrorText: () => () => '' }));
vi.mock('./dashboard-share-dialog', () => ({ DashboardShareDialog: () => null }));
vi.mock('./widget-settings-dialog', () => ({ WidgetSettingsDialog: () => null }));
const asked = vi.hoisted(() => [] as [string, number][]);
vi.mock('./use-dashboard-reads', () => ({
  useDashboardReads: (brandId: string, widgets: unknown[]) => {
    asked.push([brandId, widgets.length]);
    return {};
  },
}));
vi.mock('./dashboard-grid', () => ({
  DashboardGrid: ({ dashboardName }: { dashboardName: string }) => (
    <div data-slot="grid">{dashboardName}</div>
  ),
  DashboardGridSkeleton: () => <div data-slot="grid-loading" />,
}));

const { DashboardsPage } = await import('./dashboards-page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const opened = (id: string, name: string, brandId = 'b1') => {
  const summary = { id, name, visibility: 'team', mine: true, updatedAt: 'x' };
  const widgets = [{ id: 'n', type: 'note', x: 0, y: 0, w: 4, h: 2, settings: { text: 'Hi' } }];
  return {
    list: [summary],
    dashboard: { ...summary, brandId, filters: {}, widgets, canEdit: true },
  };
};
const openBrand = (id: string) =>
  useBrandStore.setState({ brands: [{ id, name: id } as unknown as Brand], activeBrandId: id });

let container: HTMLDivElement;
let root: Root;
const find = (slot: string) => container.querySelector(`[data-slot="${slot}"]`);
beforeEach(async () => {
  vi.clearAllMocks();
  asked.length = 0;
  window.history.replaceState(null, '', '/dashboard/dashboards?id=d1');
  openBrand('b1');
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = () =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DashboardsPage />
      </NextIntlClientProvider>,
    ),
  );

it('opens on the dashboard that came with the list, with no second read', async () => {
  reads.openDashboards.mockResolvedValue(opened('d1', 'Board'));
  await render();
  expect(reads.openDashboards).toHaveBeenCalledWith('b1', 'd1');
  expect(find('grid')?.textContent).toBe('Board');
  expect(actions.listDashboards).not.toHaveBeenCalled();
  expect(actions.getDashboard).not.toHaveBeenCalled();
});

it("never reads the last brand's widgets for the brand opened next", async () => {
  reads.openDashboards.mockResolvedValue(opened('d1', 'Board'));
  await render();
  let answer!: (value: unknown) => void;
  reads.openDashboards.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await act(async () => openBrand('b2'));
  expect(find('dashboards-loading')).not.toBeNull();
  expect(asked).not.toContainEqual(['b2', 1]);
  await act(async () => answer(opened('d2', 'Other', 'b2')));
  expect(find('grid')?.textContent).toBe('Other');
});

it('says a failed read failed, and Retry reads again', async () => {
  reads.openDashboards.mockRejectedValueOnce(new Error('timeout'));
  await render();
  expect(find('dashboards-empty')).toBeNull();
  reads.openDashboards.mockResolvedValue(opened('d1', 'Board'));
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click(),
  );
  expect(find('grid')).not.toBeNull();
});
