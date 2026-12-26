import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { DashboardWidget } from '@/lib/dashboards/schema';
import type { GridEditing } from './dashboard-grid';

/**
 * Dragging a widget over the others draws their frames, never their cards:
 * a dashboard's charts are heavy, and each drag step drew every one again.
 */

let drawn = 0;
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_kpi-cards', () => ({
  KpiRows: () => {
    drawn += 1;
    return <div data-slot="card" />;
  },
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_trend-card', () => ({
  TrendCard: () => null,
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_leaderboard', () => ({
  Leaderboard: () => null,
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_platform-table', () => ({
  PlatformTable: () => null,
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/mentions/_trend-card', () => ({
  TrendCard: () => null,
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/citations/_domains-table', () => ({
  DomainsTable: () => null,
}));
vi.mock('@/app/[locale]/(dashboard)/dashboard/traffic/_charts', () => ({
  ReferralTrendChart: () => null,
}));
const router = { push: vi.fn() };
vi.mock('@/i18n/navigation', () => ({ useRouter: () => router }));

const { DashboardGrid } = await import('./dashboard-grid');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const widgets = Array.from({ length: 12 }, (_, i) => ({
  id: `w${i}`,
  type: 'kpi',
  x: (i % 3) * 4,
  y: Math.floor(i / 3) * 2,
  w: 4,
  h: 2,
  settings: { metric: 'visibility' },
})) as unknown as DashboardWidget[];
const data = { trend: null, competitors: { brands: [] }, sov: { byPlatform: [] } };
const reads = Object.fromEntries(widgets.map((w) => [w.id, { status: 'ok' as const, data }]));
const editing: GridEditing = {
  onMove: vi.fn(),
  onDrop: vi.fn(),
  onResize: vi.fn(),
  onSettings: vi.fn(),
  onRemove: vi.fn(),
  onChange: vi.fn(),
};
const bar = {};
const onRetry = vi.fn();

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  drawn = 0;
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('draws no card again while a widget is dragged across the others', async () => {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DashboardGrid
          brandId="b1"
          dashboardName="Weekly"
          widgets={widgets}
          bar={bar}
          reads={reads}
          onRetry={onRetry}
          editing={editing}
        />
      </NextIntlClientProvider>,
    ),
  );
  expect(drawn).toBe(12);

  const cell = (id: string) => container.querySelector(`[data-widget-id="${id}"]`)!;
  const drag = (type: string, id: string) =>
    act(async () => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { dataTransfer: { setData: () => {}, effectAllowed: '' } });
      cell(id).dispatchEvent(event);
    });
  await drag('dragstart', 'w0');
  for (const id of ['w1', 'w2', 'w3', 'w4']) await drag('dragover', id);
  expect(cell('w4').className).toContain('outline-primary');
  await drag('drop', 'w4');

  expect(editing.onDrop).toHaveBeenCalledWith('w0', 'w4');
  expect(drawn).toBe(12);
});
