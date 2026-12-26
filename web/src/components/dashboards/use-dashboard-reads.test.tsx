import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardFilters, DashboardWidget } from '@/lib/dashboards/schema';
import type { ReadState } from './use-dashboard-reads';

/**
 * A dashboard's reads: side by side, each sent once, kept while the brand is
 * open; one that fails or is slow leaves the others alone.
 */

type Pending = { brandId: string; resolve: (v: unknown) => void; reject: (e: Error) => void };
const sent: Record<'insights' | 'citations', Pending[]> = { insights: [], citations: [] };
const send = (kind: 'insights' | 'citations') => (brandId: string) =>
  new Promise((resolve, reject) => sent[kind].push({ brandId, resolve, reject }));
vi.mock('@/lib/visibility-reads', () => ({
  getInsightsData: send('insights'),
  getCitationsOverview: send('citations'),
  getMentionsOverview: vi.fn(),
}));
vi.mock('@/lib/traffic-reads', () => ({ getTrafficTrend: vi.fn() }));

const { useDashboardReads } = await import('./use-dashboard-reads');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const at = { x: 0, y: 0, w: 4, h: 2 } as const;
const widgets = [
  { ...at, id: 'kpi', type: 'kpi', settings: { metric: 'visibility' } },
  { ...at, id: 'trend', type: 'visibility-trend', settings: {} },
  { ...at, id: 'sites', type: 'cited-domains', settings: {} },
] as unknown as DashboardWidget[];
const WEEK: DashboardFilters = { range: '7d' };
const MONTH: DashboardFilters = { range: '30d' };

let root: Root;
let states: Record<string, ReadState>;

function Probe(props: { brandId: string; bar: DashboardFilters; attempt?: number }) {
  const read = useDashboardReads(props.brandId, widgets, props.bar, props.attempt);
  useEffect(() => {
    states = read;
  });
  return null;
}
const show = (bar: DashboardFilters, attempt = 0, brandId = 'b1') =>
  act(async () => root.render(<Probe brandId={brandId} bar={bar} attempt={attempt} />));
const statuses = () => Object.fromEntries(Object.entries(states).map(([id, s]) => [id, s.status]));

beforeEach(() => {
  sent.insights = [];
  sent.citations = [];
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

describe('useDashboardReads', () => {
  it('sends a shared read once, and shows each card as its own read lands', async () => {
    await show(MONTH);
    expect([sent.insights.length, sent.citations.length]).toEqual([1, 1]);
    await act(async () => sent.citations[0].resolve('sites'));
    expect(statuses()).toEqual({ kpi: 'loading', trend: 'loading', sites: 'ok' });
    await act(async () => sent.insights[0].resolve('figures'));
    expect(statuses()).toEqual({ kpi: 'ok', trend: 'ok', sites: 'ok' });
  });

  it("doesn't send a read on its way again when its range is picked again", async () => {
    await show(MONTH);
    await show(WEEK);
    await show(MONTH);
    expect(sent.insights).toHaveLength(2);
    await act(async () => sent.insights[0].resolve('month'));
    expect(states.kpi).toEqual({ status: 'ok', data: 'month' });
    // The week's landed late: kept, and shown at once when it is picked.
    await act(async () => sent.insights[1].resolve('week'));
    expect(states.kpi).toEqual({ status: 'ok', data: 'month' });
    await show(WEEK);
    expect(states.kpi).toEqual({ status: 'ok', data: 'week' });
    expect(sent.insights).toHaveLength(2);
  });

  it('reads again only what failed on Retry', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await show(MONTH);
    await act(async () => {
      sent.insights[0].resolve('figures');
      sent.citations[0].reject(new Error('down'));
    });
    expect(statuses()).toEqual({ kpi: 'ok', trend: 'ok', sites: 'error' });
    await show(MONTH, 1);
    expect(statuses()).toEqual({ kpi: 'ok', trend: 'ok', sites: 'loading' });
    expect([sent.insights.length, sent.citations.length]).toEqual([1, 2]);
    await act(async () => sent.citations[1].resolve('sites'));
    expect(statuses().sites).toBe('ok');
  });

  it("never shows another brand's figures", async () => {
    await show(MONTH);
    await show(MONTH, 0, 'b2');
    await act(async () => sent.insights[0].resolve('b1'));
    expect(states.kpi.status).toBe('loading');
    await act(async () => sent.insights[1].resolve('b2'));
    expect(states.kpi).toEqual({ status: 'ok', data: 'b2' });
  });
});
