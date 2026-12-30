import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { DateRangePreset } from '@/components/filters/date-range-filter';
import type {
  TrafficDateWindow,
  TrafficGoogleTotals,
  TrafficSources,
  TrafficSummary,
} from '@/lib/actions/traffic';
import type { SourceState } from '@/lib/actions/integrations';

/**
 * AT-017 (spec §3.2): the AI Traffic page's KPI cards — the snippet's visits,
 * and what Google Analytics and Google Search Console add — with each Google
 * card's connection state until its source has data, on Visibility
 * Overview's rail: one row that slides sideways, a stripe per card.
 */

const getTrafficGoogleTotals = vi.fn();
// The summary line above the cards (AT-007) counts the Cited, not clicked pages.
const getTrafficPages = vi.fn(async () => ({
  counts: { noAiTraffic: 0, citedNotClicked: 0, trafficNoPrompt: 0, all: 0 },
  rows: [],
}));
vi.mock('@/lib/actions/traffic', () => ({}));
vi.mock('@/lib/traffic-reads', () => ({
  getTrafficGoogleTotals: (...args: unknown[]) => getTrafficGoogleTotals(...args),
  // The Purchases tab's list: tested with it.
  getTrafficLedger: async () => null,
  getTrafficPageCounts: async (...args: unknown[]) =>
    (await getTrafficPages(...(args as []))).counts,
  // The summary line's untracked Google queries (AT-009): tested with the line.
  getUntrackedQueryCount: async () => ({ count: 0, capped: false }),
}));
const connect = vi.fn();
vi.mock('@/hooks/use-integration-connect', () => ({
  useIntegrationConnect: () => ({ connecting: false, connect }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));

// The section's chart loads on its own (next/dynamic): a stand-in naming its stacks.
vi.mock('next/dynamic', () => ({
  default: () =>
    function Bars({ series }: { series: { platforms: string[] } }) {
      return <div data-slot="ai-value-bars">{series.platforms.join(',')}</div>;
    },
}));

const { TrafficKpis } = await import('./_kpis');
const { gaRevenueValue, shopifyValue } = await import('@/lib/__fixtures__/traffic-ai-value');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const synced = (over: Partial<SourceState> = {}): SourceState => ({
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-09-01T06:00:00.000Z',
  lastDataAt: '2026-10-18T06:00:00.000Z',
  property: '123456789',
  ...over,
});
const notConnected = synced({ connected: false, mapped: false, lastDataAt: null, property: null });

const sources = (ga: SourceState, gsc: SourceState): TrafficSources => ({
  snippetLastVisitAt: '2026-10-18T09:00:00.000Z',
  snippetFoundAt: null,
  snippetCheckedAt: null,
  ga,
  gsc,
});

const summary = (over: Partial<TrafficSummary> = {}): TrafficSummary => ({
  totalVisits: 4,
  totalVisitsPrev: 3,
  totalPageviews: 7,
  analyticsDays: [],
  hasPreviousPeriod: true,
  platformBreakdown: [
    { platform: 'gemini.google.com', visits: 2, visitsPrev: 1, analytics: null, surfaces: [] },
    { platform: 'chatgpt.com', visits: 1, visitsPrev: 1, analytics: null, surfaces: [] },
    { platform: 'perplexity.ai', visits: 1, visitsPrev: 1, analytics: null, surfaces: [] },
  ],
  topPages: [],
  hasAnyData: true,
  ...over,
});

const TOTALS: TrafficGoogleTotals = {
  ga: {
    sessions: 812,
    aiSessions: 4,
    aiEngagedSessions: 3,
    aiKeyEvents: 1,
    aiKeyEventSessions: 1,
    aiRevenue: 0,
    currency: null,
    // Google organic: 58% engaged, as in the mockup.
    organic: { sessions: 1000, engagedSessions: 580, keyEvents: 60, keyEventSessions: 50 },
  },
  gsc: {
    since: '2026-10-16',
    until: '2026-10-16',
    clicks: 412,
    prevClicks: 438,
    provisionalFrom: null,
    hourly: false,
  },
};

const DAY: TrafficDateWindow = { dateFrom: '2026-10-17T12:30:00.000Z' };

let container: HTMLDivElement;
let root: Root;
const onRangeChange = vi.fn();
const onConnected = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  getTrafficGoogleTotals.mockResolvedValue(TOTALS);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render({
  preset = '24h',
  dateWindow = DAY,
  sum = summary(),
  summaryLoading = false,
  src = sources(synced(), synced({ property: 'sc-domain:acme.example' })),
  sourcesFailed = false,
  canConnect = true,
  conversionsOn = false,
  locale = 'en',
}: {
  preset?: DateRangePreset;
  dateWindow?: TrafficDateWindow;
  sum?: TrafficSummary | null;
  summaryLoading?: boolean;
  src?: TrafficSources | null;
  sourcesFailed?: boolean;
  canConnect?: boolean;
  conversionsOn?: boolean;
  locale?: string;
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <TrafficKpis
          brandId="b1"
          dateWindow={dateWindow}
          preset={preset}
          summary={sum}
          summaryLoading={summaryLoading}
          sources={src}
          sourcesFailed={sourcesFailed}
          canConnect={canConnect}
          onConnected={onConnected}
          onRangeChange={onRangeChange}
          rangeLabel="last 7 days"
          conversionsOn={conversionsOn}
        />
      </NextIntlClientProvider>,
    );
  });
}

/** A card's stripe on the rail, by the colour Visibility's Overview gives it. */
const STRIPE = { good: '#2f9e6a', bad: '#e07a2f', neutral: '#d4a72c', none: '#5f7f9a' };
function stripe(label: string): keyof typeof STRIPE | undefined {
  const cards = [...container.querySelectorAll<HTMLElement>('[data-slot="card"]')];
  const found = cards.find((c) => c.textContent?.startsWith(label));
  const tones = Object.keys(STRIPE) as (keyof typeof STRIPE)[];
  return tones.find((tone) => found?.className.includes(`before:bg-[${STRIPE[tone]}]`));
}

/** Each card's text, by its label. */
function card(label: string): string {
  const cards = [...container.querySelectorAll('[data-slot="card"]')];
  const found = cards.find((c) => c.textContent?.startsWith(label));
  if (!found) throw new Error(`No card "${label}" in: ${container.textContent}`);
  return found.textContent ?? '';
}

describe('TrafficKpis', () => {
  it('shows the snippet and Google cards in the spec order, the AI Overviews card hidden', async () => {
    await render();
    const labels = [...container.querySelectorAll('[data-slot="card"]')].map(
      (c) => c.querySelector('[data-slot="kpi-label"]')?.textContent,
    );
    expect(labels).toEqual([
      // What AI visits are worth, first (00570).
      'AI revenue',
      'AI-referred visits',
      'Top platform',
      'Platforms',
      'AI share of traffic',
      'Engaged visits',
      'Key events from AI',
      'Google clicks',
    ]);
  });

  it("puts every card on Visibility Overview's rail, one row that slides sideways", async () => {
    await render();
    const items = container.querySelectorAll(
      '[data-slot="kpi-rail"] [data-slot="kpi-row-main"] > [data-slot="kpi-rail-item"] > [data-slot="card"]',
    );
    expect(items).toHaveLength(8);
    const row = container.querySelector<HTMLElement>('[data-slot="kpi-row-main"]')!;
    expect(row.className).toContain('overflow-x-auto');
    expect(row.className).toContain('snap-x');
    // No grid of two rows any more.
    expect(container.querySelector('.grid-cols-4, [class*="grid-cols-4"]')).toBeNull();
  });

  it('colours each stripe by the change its card shows; no comparison or Low sample is plain', async () => {
    await render();
    // 4 visits against 3: Low sample, no comparison.
    expect(stripe('AI-referred visits')).toBe('none');
    expect(stripe('Top platform')).toBe('none');
    expect(stripe('Platforms')).toBe('none');
    expect(stripe('AI share of traffic')).toBe('none');
    expect(stripe('Engaged visits')).toBe('none');
    expect(stripe('Key events from AI')).toBe('none');
    // 412 clicks against 438: down.
    expect(stripe('Google clicks')).toBe('bad');
  });

  it('turns the stripe green when a change is up, and follows the key event rate against organic', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      ga: { ...TOTALS.ga!, aiSessions: 100, aiKeyEvents: 12, aiKeyEventSessions: 10 },
      gsc: { ...TOTALS.gsc!, clicks: 500 },
    });
    await render({
      preset: '30d',
      dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' },
      sum: summary({ totalVisits: 45, totalVisitsPrev: 30 }),
    });
    expect(stripe('AI-referred visits')).toBe('good');
    // 2× organic's rate.
    expect(stripe('Key events from AI')).toBe('good');
    expect(stripe('Google clicks')).toBe('good');
  });

  it('gives a card waiting for its Google source the plain stripe', async () => {
    await render({ src: sources(notConnected, notConnected) });
    expect(stripe('Engaged visits')).toBe('none');
    expect(stripe('Google clicks')).toBe('none');
  });

  it('writes the snippet cards, with Low sample below 30 visits', async () => {
    await render();
    expect(card('AI-referred visits')).toContain('4Low sample');
    expect(card('AI-referred visits')).toContain('7 pageviews · 3 in the previous period');
    // Cut off on a narrow card, it reads in full on hover.
    expect(
      container.querySelector('[title="7 pageviews · 3 in the previous period"]'),
    ).not.toBeNull();
    expect(card('Top platform')).toContain('Gemini');
    expect(card('Top platform')).toContain('2 visits');
    expect(card('Platforms')).toContain('3unique AI sources');
  });

  // gkhngyk on #1229: the beacon is public, so a source key can be any text.
  it('names the top platform among those it can name, as the summary line does', async () => {
    await render({
      sum: summary({
        platformBreakdown: [
          { platform: 'made-up.example', visits: 5, visitsPrev: 0, analytics: null, surfaces: [] },
          { platform: 'chatgpt.com', visits: 1, visitsPrev: 1, analytics: null, surfaces: [] },
        ],
      }),
    });
    expect(card('Top platform')).toContain('ChatGPT');
    expect(card('Top platform')).toContain('1 visit');
    expect(card('Top platform')).not.toContain('made-up');
  });

  // #1283: ChatGPT Shopping's visits are part of ChatGPT's.
  it("gives the top platform's visits through a surface, without counting another platform", async () => {
    await render({
      sum: summary({
        platformBreakdown: [
          {
            platform: 'chatgpt.com',
            visits: 40,
            visitsPrev: 30,
            analytics: null,
            surfaces: [{ surface: 'shopping', visits: 11, visitsPrev: 4, analytics: null }],
          },
          { platform: 'perplexity.ai', visits: 2, visitsPrev: 1, analytics: null, surfaces: [] },
        ],
      }),
    });
    expect(card('Top platform')).toContain('ChatGPT');
    expect(card('Top platform')).toContain('40 visits · 11 from ChatGPT Shopping');
    expect(card('Platforms')).toContain('2unique AI sources');
  });

  it('says how many days came from Google Analytics instead of a partial pageview count (AT-004)', async () => {
    await render({
      preset: '30d',
      dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' },
      sum: summary({ analyticsDays: ['2026-10-01', '2026-10-02', '2026-10-03'] }),
    });
    expect(card('AI-referred visits')).toContain(
      '3 in the previous period · 3 days from Google Analytics',
    );
    expect(card('AI-referred visits')).not.toContain('pageviews');

    await render({
      preset: 'all',
      dateWindow: {},
      sum: summary({ analyticsDays: ['2026-10-01'], hasPreviousPeriod: false }),
    });
    expect(card('AI-referred visits')).toContain('1 day from Google Analytics');
  });

  it('shows a % change once both periods have 30 visits', async () => {
    await render({ sum: summary({ totalVisits: 45, totalVisitsPrev: 30 }) });
    expect(card('AI-referred visits')).toContain('45+50%');
  });

  it("asks for the range's Google totals, Search Console's latest day for 24 hours", async () => {
    await render();
    expect(getTrafficGoogleTotals).toHaveBeenCalledWith('b1', DAY, {
      ga: true,
      gsc: true,
      gscLatestDays: 1,
      value: true,
    });
  });

  it('writes the spec examples on the Google cards', async () => {
    await render();
    expect(card('AI share of traffic')).toContain('0.5%4 of 812 sessions');
    // 4 AI sessions: a rate, marked Low sample (§5.4).
    expect(card('Engaged visits')).toContain('75%Low samplevs 58% Google organic');
    // 1 of 4 AI sessions had a key event: a rate, on too few sessions to compare.
    expect(card('Key events from AI')).toContain('1Low sample25% of AI sessions');
    expect(card('Google clicks')).toContain('412−6%');
    expect(card('Google clicks')).toContain('Oct 16 · latest reported day');
  });

  it("writes Google's latest days in the interface language", async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      gsc: { ...TOTALS.gsc!, since: '2026-10-10', until: '2026-10-16' },
    });
    await render({
      preset: '7d',
      dateWindow: { dateFrom: '2026-10-11T12:30:00.000Z' },
      locale: 'tr',
    });
    expect(card('Google clicks')).toContain('10 Eki – 16 Eki · latest reported days');
  });

  it("shows Google's latest 24 hours as provisional (00685)", async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      gsc: { ...TOTALS.gsc!, clicks: 41, provisionalFrom: '2026-10-17', hourly: true },
    });
    await render();
    expect(card('Google clicks')).toContain('Last 24 hours · provisional');
  });

  it('marks a latest day Google is still counting as provisional (00685)', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      gsc: { ...TOTALS.gsc!, provisionalFrom: '2026-10-16' },
    });
    await render();
    expect(card('Google clicks')).toContain('Oct 16 · provisional');
  });

  it('marks a week with days Google is still counting (00685)', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      gsc: {
        ...TOTALS.gsc!,
        since: '2026-10-10',
        until: '2026-10-16',
        provisionalFrom: '2026-10-15',
      },
    });
    await render({ preset: '7d', dateWindow: { dateFrom: '2026-10-11T12:30:00.000Z' } });
    expect(card('Google clicks')).toContain('Oct 10 – Oct 16 · latest days, some provisional');
  });

  it("names a week's latest days, and a longer range's previous period", async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      gsc: { ...TOTALS.gsc!, since: '2026-10-10', until: '2026-10-16' },
    });
    await render({ preset: '7d', dateWindow: { dateFrom: '2026-10-11T12:30:00.000Z' } });
    expect(card('Google clicks')).toContain('Oct 10 – Oct 16 · latest reported days');

    getTrafficGoogleTotals.mockResolvedValue(TOTALS);
    await render({ preset: '30d', dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' } });
    expect(getTrafficGoogleTotals).toHaveBeenLastCalledWith(
      'b1',
      { dateFrom: '2026-09-18T12:30:00.000Z' },
      { ga: true, gsc: true, gscLatestDays: null, value: true },
    );
    expect(card('Google clicks')).toContain('438 in the previous period');
  });

  it('compares the key event rate with Google organic once both sides are big enough (AT-005)', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      // 10% of 100 AI sessions against 5% of organic's.
      ga: { ...TOTALS.ga!, aiSessions: 100, aiKeyEvents: 12, aiKeyEventSessions: 10 },
    });
    await render({ preset: '30d', dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' } });
    expect(card('Key events from AI')).toContain('122× organic10% of AI sessions');
  });

  it('adds purchase revenue when the property reports it', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      ga: {
        ...TOTALS.ga!,
        aiSessions: 100,
        aiKeyEvents: 3,
        aiKeyEventSessions: 3,
        aiRevenue: 1240.4,
        currency: 'TRY',
      },
    });
    await render({ preset: '30d', dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' } });
    // 3 key events: too few to compare with organic (§5.4).
    expect(card('Key events from AI')).toBe(
      'Key events from AI33% of AI sessions · TRY\u00a01,240 revenue',
    );
  });

  it('keeps the plain line while a rate is unknown, and without organic data', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      // Synced before the session key event rate: key events, no sessions holding them.
      ga: {
        ...TOTALS.ga!,
        aiKeyEvents: 2,
        aiKeyEventSessions: 0,
        organic: { sessions: 0, engagedSessions: 0, keyEvents: 0, keyEventSessions: 0 },
      },
    });
    await render({ preset: '30d', dateWindow: { dateFrom: '2026-09-18T12:30:00.000Z' } });
    expect(card('Key events from AI')).toBe('Key events from AI2in 4 AI sessions');
    expect(card('Engaged visits')).toContain('3 of 4 AI sessions');
  });

  it('offers 30 days when a short range has no key events', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      ga: { ...TOTALS.ga!, aiKeyEvents: 0 },
    });
    await render();
    expect(card('Key events from AI')).toContain('0none in 24h · see 30d');

    const see30d = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'see 30d',
    )!;
    act(() => see30d.click());
    expect(onRangeChange).toHaveBeenCalledWith('30d');
  });

  it('says when Analytics has nothing for the days, or no AI sessions', async () => {
    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      ga: { ...TOTALS.ga!, sessions: 0, aiSessions: 0, aiEngagedSessions: 0, aiKeyEvents: 0 },
    });
    await render({ preset: '30d' });
    expect(card('AI share of traffic')).toContain('—No data in this range');
    expect(card('Engaged visits')).toContain('—No data in this range');

    getTrafficGoogleTotals.mockResolvedValue({
      ...TOTALS,
      ga: { ...TOTALS.ga!, aiSessions: 0, aiEngagedSessions: 0, aiKeyEvents: 0 },
    });
    await render({ preset: '90d', dateWindow: { dateFrom: '2026-07-20T12:30:00.000Z' } });
    expect(card('Engaged visits')).toContain('—No AI sessions in this range');
  });

  it('shows each Google card as needing its source, with Connect', async () => {
    await render({ src: sources(notConnected, notConnected) });
    expect(getTrafficGoogleTotals).not.toHaveBeenCalled();
    for (const label of [
      'AI revenue',
      'AI share of traffic',
      'Engaged visits',
      'Key events from AI',
    ]) {
      expect(card(label)).toContain('—Needs Google Analytics');
    }
    expect(card('Google clicks')).toContain('—Needs Google Search Console');

    const buttons = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Connect',
    );
    expect(buttons).toHaveLength(5);
    act(() => buttons[0].click());
    expect(connect).toHaveBeenCalled();
  });

  it('reads only the source that has data', async () => {
    await render({ src: sources(notConnected, synced({ property: 'sc-domain:acme.example' })) });
    expect(getTrafficGoogleTotals).toHaveBeenCalledWith('b1', DAY, {
      ga: false,
      gsc: true,
      gscLatestDays: 1,
      value: true,
    });
    expect(card('Google clicks')).toContain('412');
  });

  it('says how long the first sync takes, and where to choose a property', async () => {
    await render({
      src: sources(
        synced({ lastDataAt: null }),
        synced({ mapped: false, lastDataAt: null, property: null }),
      ),
    });
    expect(card('Engaged visits')).toContain('Syncing… · about 15 min');
    expect(card('Google clicks')).toContain('Choose a property for this brand');
    expect(container.querySelector('a')!.getAttribute('href')).toBe(
      '/dashboard/settings/integrations?integration=google-search-console',
    );
  });

  it('shows "—" while the sources load, and tries the numbers when they fail to', async () => {
    await render({ src: null });
    expect(getTrafficGoogleTotals).not.toHaveBeenCalled();
    expect(card('Google clicks')).toContain('—');

    await render({ src: null, sourcesFailed: true });
    expect(getTrafficGoogleTotals).toHaveBeenCalledWith('b1', DAY, {
      ga: true,
      gsc: true,
      gscLatestDays: 1,
      value: true,
    });
    expect(card('AI share of traffic')).toContain('0.5%');
  });

  it('shows "—" when the totals fail, and never a previous range\'s totals', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    getTrafficGoogleTotals.mockRejectedValue(new Error('boom'));
    await render();
    expect(card('AI share of traffic')).toBe('AI share of traffic—');
    error.mockRestore();

    getTrafficGoogleTotals.mockResolvedValue(TOTALS);
    await render({ preset: '7d', dateWindow: { dateFrom: '2026-10-11T12:30:00.000Z' } });
    expect(card('AI share of traffic')).toContain('0.5%');
    // A new range: until its totals arrive, the old ones aren't shown.
    getTrafficGoogleTotals.mockReturnValue(new Promise(() => {}));
    await render({ preset: 'all', dateWindow: {} });
    expect(card('AI share of traffic')).toBe('AI share of traffic—');
  });

  it('opens with AI revenue from Google Analytics, and Sales from AI right under the cards', async () => {
    getTrafficGoogleTotals.mockResolvedValue({ ...TOTALS, value: gaRevenueValue() });
    await render({ preset: '30d', dateWindow: { dateFrom: '2026-10-30T12:30:00.000Z' } });
    expect(card('AI revenue')).toContain('1,200+20%');
    expect(card('AI revenue')).toContain('24 purchases · 3.00 per AI session');
    expect(card('AI revenue')).toContain('Google Analytics · updated daily · data through Nov 28');
    const section = container.querySelector('[data-slot="ai-value-section"]');
    expect(section?.textContent).toContain('Sales from AI');
    // After the row of cards.
    const grid = container.querySelector('[data-slot="kpi-rail"]')!;
    expect(grid.compareDocumentPosition(section!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("reads the snippet's and Shopify's orders without Analytics when conversions are on", async () => {
    getTrafficGoogleTotals.mockResolvedValue({ ga: null, gsc: null, value: shopifyValue() });
    await render({ src: sources(notConnected, notConnected), conversionsOn: true });
    expect(getTrafficGoogleTotals).toHaveBeenCalledWith('b1', DAY, {
      ga: false,
      gsc: false,
      gscLatestDays: 1,
      value: true,
    });
    expect(card('AI revenue')).toContain('€550+10%');
    expect(card('AI revenue')).toContain('Shopify · live · last order');
    expect(card('AI revenue')).not.toContain('Needs Google Analytics');
    expect(container.querySelector('[data-slot="ai-value-section"]')?.textContent).toContain(
      'Orders credited to the AI assistant that first sent the visitor',
    );
  });

  it('keeps the connect card, and no section, with nothing to show without Analytics', async () => {
    const { emptyValue } = await import('@/lib/__fixtures__/traffic-ai-value');
    getTrafficGoogleTotals.mockResolvedValue({ ga: null, gsc: null, value: emptyValue() });
    await render({ src: sources(notConnected, notConnected), conversionsOn: true });
    expect(card('AI revenue')).toContain('—Needs Google Analytics');
    expect(container.querySelector('[data-slot="ai-value-section"]')).toBeNull();
  });

  it("waits for the range's visits before writing AI share of traffic", async () => {
    await render({ summaryLoading: true });
    expect(card('AI share of traffic')).toBe('AI share of traffic—');
    expect(card('Engaged visits')).toContain('75%');
  });
});
