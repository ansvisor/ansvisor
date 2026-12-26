import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { DailyTrendPoint } from '@/lib/insights-trend-daily';
import type { TrafficSources } from '@/lib/actions/traffic';
import { EarnedCard, type EarnedReads } from './_earned-card';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/visibility-reads', () => ({ getInsightsSections: vi.fn() }));
vi.mock('@/lib/traffic-reads', () => ({ getTrafficSources: vi.fn(), getTrafficTrend: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./_traffic-setup-dialog', () => ({
  TrafficSetupDialog: ({ open }: { open: boolean }) => (open ? <div>SETUP DIALOG</div> : null),
}));

const NOW = new Date('2026-12-18T12:00:00Z');
const CREATED = '2026-11-19T09:00:00Z';

const day = (offset: number) =>
  new Date(Date.parse('2026-11-19T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);

/** 30 days of scores rising from 14 to about 19. */
const daily: DailyTrendPoint[] = Array.from({ length: 30 }, (_, i) => ({
  date: day(i),
  day: day(i),
  answers: 20,
  lowSample: false,
  values: { you: i < 7 ? 14.1 : i >= 23 ? 19.2 : 16 },
}));

const board = (own: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `b${i}`,
    score: count - i,
    isOwnBrand: i === own - 1,
  }));

const ga = {
  configured: true,
  connected: false,
  mapped: false,
  firstDataAt: null,
  lastDataAt: null,
  property: null,
};
const sources = (connected: boolean): TrafficSources => ({
  snippetLastVisitAt: connected ? '2026-12-17T10:00:00Z' : null,
  snippetFoundAt: null,
  snippetCheckedAt: null,
  ga,
  gsc: ga,
});

function reads({
  connected = true,
  trendFails = false,
}: { connected?: boolean; trendFails?: boolean } = {}) {
  const sections = vi.fn(
    async (_brand: string, opts: { days?: { dayFrom?: string } }, asked: string[]) => {
      if (asked.includes('trend')) {
        return {
          sections: trendFails
            ? {}
            : {
                trend: { daily },
                trendMarkers: {
                  promptsAdded: [],
                  actionsCompleted: [
                    { id: 'x', actionNo: 9, kind: 'prompt_improve', payload: {}, day: day(12) },
                  ],
                  goal: null,
                },
              },
          failedSections: trendFails ? ['trend'] : [],
          samePromptComparison: null,
          trackingWindow: null,
        };
      }
      const from = opts.days?.dayFrom;
      const own = from === day(0) ? 11 : from === '2026-12-12' ? 7 : 9;
      return {
        sections: { competitors: { brands: board(own, 22), providerRows: [] } },
        failedSections: [],
        samePromptComparison: null,
        trackingWindow: null,
      };
    },
  );
  return {
    sections,
    trafficSources: vi.fn(async () => sources(connected)),
    trafficTrend: vi.fn(async () => [
      { date: day(1), 'chatgpt.com': 30, 'perplexity.ai': 10 },
      { date: day(25), 'chatgpt.com': 40, 'perplexity.ai': 12, 'gemini.google.com': 8 },
    ]),
  } as unknown as EarnedReads & { sections: typeof sections };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(r: EarnedReads, onHide?: () => void) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <EarnedCard
          brandId="b1"
          brandName="Acme"
          createdAt={CREATED}
          now={NOW}
          reads={r}
          onHide={onHide}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('EarnedCard', () => {
  it('holds its space with a skeleton while it reads', async () => {
    const r = reads();
    (r.sections as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));
    await render(r);
    const card = container.querySelector('[data-testid="earned-card"]');
    expect(card!.className).toContain('min-h-');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.textContent).toContain('Since you started · 30 days');
  });

  it('shows start to today, the chart, the ladder and the AI visits', async () => {
    const r = reads();
    await render(r);
    const text = container.textContent ?? '';
    expect(text).toContain('What we earned you');
    const struck = container.querySelector('.line-through');
    expect(struck?.textContent).toBe('14.1');
    expect(text).toContain('19.2');
    expect(text).toContain('▲ up from 14.1');
    expect(text).toContain('Visibility score');
    expect(text).not.toContain('pts');
    // The chart says what it draws, with its axis, its days and its ends.
    const chart = container.querySelector('[data-testid="earned-chart"]')!;
    expect(chart.textContent).toContain('Daily visibility score (0–100)');
    expect(chart.querySelectorAll('[data-tick]').length).toBeGreaterThanOrEqual(2);
    expect(chart.querySelector('[data-point="first"]')?.textContent).toBe('14.1');
    expect(chart.querySelector('[data-point="last"]')?.textContent).toBe('19.2');
    const days = container.querySelector('[data-testid="earned-chart-days"]')!.textContent;
    expect(days).toContain('Nov 19');
    expect(days).toContain('Today');
    // The completed action is marked on the line.
    expect(container.querySelector(`[data-marker="${day(12)}"]`)).not.toBeNull();
    // The ladder: first week, middle week, last 7 days.
    expect(text).toContain('Among competitors');
    expect(text).toMatch(/#11.*#9.*#7/);
    expect(text).toContain('22 brands');
    // Visits: last 15 days against the first 15.
    expect(text).toContain('AI visits to your site');
    expect(text).toContain('60');
    expect(text).toContain('first 15 days: 40');
    expect(text).toContain('50%');
    expect(text).toContain('ChatGPT');
    expect(text).toContain('Send this summary to your manager');
    expect(text).toContain('Share summary');
    // Every read covers the brand's period, from the day it started.
    expect(r.sections).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ days: { dayFrom: '2026-11-19', dayTo: '2026-12-18' } }),
      ['trend', 'trendMarkers'],
    );
  });

  it('keeps the visibility part and asks to connect AI traffic when it is not connected', async () => {
    const r = reads({ connected: false });
    await render(r);
    const text = container.textContent ?? '';
    expect(text).toContain('▲ up from 14.1');
    expect(text).toContain(
      'How many visits did this visibility bring? Connect AI traffic, see the proof.',
    );
    expect(r.trafficTrend).not.toHaveBeenCalled();
    // Set up opens how to turn tracking on, in place.
    expect(text).not.toContain('SETUP DIALOG');
    const setUp = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Set up');
    await act(async () => setUp!.click());
    expect(container.textContent).toContain('SETUP DIALOG');
  });

  it('shows a retry in place when the visibility read fails', async () => {
    await render(reads({ trendFails: true }));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn't load what we earned you",
    );
  });

  it('hides from the icon at its corner when the page lets it', async () => {
    const onHide = vi.fn();
    await render(reads(), onHide);
    const hide = container.querySelector<HTMLButtonElement>('button[aria-label="Hide card"]');
    await act(async () => hide!.click());
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});
