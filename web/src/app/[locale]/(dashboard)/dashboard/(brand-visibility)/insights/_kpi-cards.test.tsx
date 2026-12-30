import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CoverageKpi, InsightsSummary, TrackedPromptsKpi } from '@/lib/actions/tracking';
import { composePicture } from '@/lib/card-image';
import type { PromptComparison } from '@/lib/insights-same-prompts';
import type { KpiSeriesDay } from '@/lib/insights-kpis';
import type { OpenActionCounts } from '@/lib/insights-kpi-actions';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';
import type { Compared } from './compare-format';
import { InfoTip, KPI_TREND_TINTS, KpiRail, KpiRows } from './_kpi-cards';

// The person's pinned cards (00586): none saved, so the defaults; what's saved is kept here.
const pinStore = vi.hoisted(() => ({ saved: null as string[] | null, kept: [] as string[][] }));
vi.mock('@/lib/actions/kpi-pins', () => ({
  readKpiPins: vi.fn(async () => pinStore.saved),
  saveKpiPins: vi.fn(async (pins: string[]) => {
    pinStore.kept.push(pins);
    return { ok: true };
  }),
}));
vi.mock('sonner', () => ({ toast: vi.fn() }));

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

// Only what the cards read; the rest of the summary doesn't matter here.
const summary = (over: Partial<InsightsSummary> = {}) =>
  ({
    totalResults: 120,
    mentioningResults: 80,
    positionedResults: 60,
    totalMentions: 340,
    mentionsChange: 12,
    prevMentions: 303,
    totalCitations: 90,
    citationsChange: -4,
    prevCitations: 94,
    netSentiment: null,
    netSentimentChange: null,
    positiveSentimentPct: null,
    negativeSentimentPct: null,
    avgPosition: null,
    avgPositionChange: null,
    citationRate: null,
    citationRateChange: null,
    firstPlace: null,
    firstPlaceChange: null,
    citationShare: null,
    citationShareChange: null,
    citationLinks: 0,
    ...over,
  }) as unknown as InsightsSummary;

let container: HTMLDivElement;
let root: Root;
const onBreakdown = vi.fn();
const onNavigate = vi.fn();

function render(
  trackedPrompts: TrackedPromptsKpi,
  over: Partial<InsightsSummary> = {},
  props: {
    mentionsHref?: string;
    trendPending?: boolean;
    comparison?: PromptComparison | null;
    coverage?: CoverageKpi | null;
    openActions?: OpenActionCounts | null;
    stale?: { day: string | null; paused: boolean } | null;
    firstDays?: boolean;
    series?: KpiSeriesDay[] | null;
    platform?: string | null;
    onAllPlatforms?: () => void;
    compared?: Compared | null;
  } = {},
) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <KpiRows
          summary={summary(over)}
          trend={null}
          trackedPrompts={trackedPrompts}
          coverage={null}
          sov={null}
          competitors={null}
          comparison={null}
          series={null}
          onBreakdown={onBreakdown}
          onNavigate={onNavigate}
          {...props}
        />
      </NextIntlClientProvider>,
    );
  });
}

const plan = (quotaUsed: number, quotaLimit: number): TrackedPromptsKpi => ({
  activeInPeriod: 7,
  quotaUsed,
  quotaLimit,
});

beforeEach(() => {
  vi.clearAllMocks();
  pinStore.saved = null;
  pinStore.kept = [];
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('a period chosen to compare with (#4236)', () => {
  const compared = (over: Partial<Compared> = {}): Compared => ({
    periods: {
      cur: { dayFrom: '2026-12-22', dayTo: '2026-12-28' },
      prev: { dayFrom: '2025-12-22', dayTo: '2025-12-28' },
    },
    state: 'ok',
    name: 'Last year',
    samePrompts: 12,
    figures: { mentions: { as: 'count', cur: 300, prev: 200, change: 100 } },
    ...over,
  });

  it('puts both periods’ figures on the cards, and says which have no data', () => {
    render(plan(7, 10), {}, { compared: compared() });
    const text = container.textContent;
    expect(text).toContain('Last year: 200 · now 300, same prompts');
    expect(text).toContain('Last year: no data to compare');
    expect(text).not.toContain('previous period');
  });

  it('leaves the cards as they were without one', () => {
    render(plan(7, 10));
    expect(container.textContent).not.toContain('Last year');
  });
});

const RAIL_ORDER = [
  'Tracked prompts',
  'Tracked AI answers',
  'Visibility',
  'Mentions',
  'Citations',
  'Share of voice',
  'Avg. position',
  'Coverage',
  'Citation rate',
  'Citation share',
  'Named first',
  'Net sentiment',
];
const railCards = () => [
  ...container.querySelectorAll<HTMLElement>(
    '[data-slot="kpi-row-main"] > [data-slot="kpi-rail-item"] > [data-slot="card"]',
  ),
];
const cardLabel = (card: HTMLElement) => card.querySelector('span[title]')?.getAttribute('title');

describe('the rail (owner, 21 Dec 2026)', () => {
  const cards = () => railCards();
  const label = cardLabel;

  it('shows every card on one row: the five pinned first, the rates, Net sentiment last', () => {
    render(plan(47, 50));
    expect(cards().map(label)).toEqual(RAIL_ORDER);
    expect(container.querySelector('[data-slot="kpi-show-all"]')).toBeNull();
    expect(container.querySelector('[data-slot="kpi-row-more"]')).toBeNull();
    // Net sentiment stays last: it has no pin to move it forward.
    expect(cards().at(-1)!.querySelector('[data-slot="kpi-pin"]')).toBeNull();
  });

  it('gives each title up to two lines, never cut on one, and three cards from 48rem (owner, 24 Dec 2026)', () => {
    render(plan(47, 50));
    for (const c of cards()) {
      const title = c.querySelector('[data-slot="kpi-label"]')!;
      expect(title.className).toContain('line-clamp-2');
      expect(title.className).not.toContain('truncate');
      expect(title.getAttribute('title')).toBe(label(c));
      // The line under the number wraps too, never cut.
      const sub = c.querySelector('[data-slot="kpi-sub"]')!;
      expect(sub.className).toContain('break-words');
      expect(sub.className).not.toContain('truncate');
    }
    const item = container.querySelector('[data-slot="kpi-rail-item"]')!;
    // Two to a row on a narrow page (sidebar and Chat open), never by the window.
    expect(item.className).toContain('basis-[calc((100%-0.75rem)/2)]');
    expect(item.className).toContain('@3xl:basis-[calc((100%-1.5rem)/3)]');
    expect(item.className).not.toContain('@xl:basis');
  });

  it("colours each card's stripe by its change, numbers in the ink", () => {
    render(
      plan(47, 50),
      {},
      { series: [{ mentions: 1 }, { mentions: 3 }] as unknown as KpiSeriesDay[] },
    );
    const card = (name: string) => cards().find((c) => label(c) === name)!;
    const stripe = { good: '#2f9e6a', bad: '#e07a2f', neutral: '#d4a72c', none: '#5f7f9a' };
    for (const c of cards()) {
      // Better green, worse orange, held yellow; no change shown, the card's own (owner's Option C).
      const tone = (c.querySelector('[data-slot="kpi-delta"]')?.getAttribute('data-tone') ??
        'none') as keyof typeof stripe;
      expect(c.className).toContain(`before:bg-[${stripe[tone]}]`);
      expect(c.className).not.toContain('color-mix(in_srgb,#');
      expect(c.querySelector('[data-slot="kpi-tone-dot"]')).not.toBeNull();
    }
    // Tracked prompts never shows a rise or fall: always the colour of its own.
    expect(card('Tracked prompts').className).toContain('before:bg-[#5f7f9a]');
    const spark = card('Mentions').querySelector('[data-slot="kpi-spark-fill"]')!;
    expect(spark.querySelector('polygon')).not.toBeNull();
    for (const delta of container.querySelectorAll('[data-slot="kpi-delta"]')) {
      expect(delta.className).toContain('rounded-full');
      const tone = delta.getAttribute('data-tone');
      expect(delta.className).toContain(
        tone === 'good' ? 'bg-emerald-50' : tone === 'bad' ? 'bg-red-50' : 'bg-muted',
      );
    }
  });

  it('has a colour for each kind of change and for none', () => {
    expect(Object.keys(KPI_TREND_TINTS).sort()).toEqual(['bad', 'good', 'neutral', 'none']);
  });

  it('shows no arrows while every card fits', () => {
    render(plan(47, 50));
    // jsdom lays nothing out: the row is as wide as its cards.
    expect(container.querySelector('[data-slot="kpi-rail-next"]')).toBeNull();
    expect(container.querySelector('[data-slot="kpi-rail-prev"]')).toBeNull();
  });

  it('tells its owner while cards wait past the end', () => {
    const onMore = vi.fn();
    const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900);
    try {
      act(() =>
        root.render(
          <NextIntlClientProvider locale="en" messages={messages}>
            <KpiRail onMore={onMore}>
              <div />
            </KpiRail>
          </NextIntlClientProvider>,
        ),
      );
      expect(onMore).toHaveBeenLastCalledWith(true);
      expect(container.querySelector('[data-slot="kpi-rail-next"]')).not.toBeNull();
    } finally {
      width.mockRestore();
    }
  });

  it('show no Net sentiment card when staff turned the brand’s sentiment off (00622)', () => {
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Acme', sentimentEnabled: false } as Brand],
      activeBrandId: 'b1',
    });
    try {
      render(plan(47, 50));
      const shown = cards().map(label);
      expect(shown).not.toContain('Net sentiment');
      expect(shown).toHaveLength(11);
    } finally {
      useBrandStore.setState({ brands: [], activeBrandId: null });
    }
  });

  it('mark the page’s main number, Visibility, with no corner light on any card', () => {
    render(plan(47, 50));
    const lit = [...container.querySelectorAll<HTMLElement>('[data-kpi-main]')];
    expect(lit.map(label)).toEqual(['Visibility']);
    expect(container.querySelector('.glow-corner')).toBeNull();
  });

  it('keep the plan bar and the Prompts link on the Tracked prompts card', () => {
    render(plan(47, 50));
    const tracked = cards()[0];
    expect(tracked.querySelector('[role="img"]:not([tabindex])')?.getAttribute('aria-label')).toBe(
      '47 of 50 active prompt locations used',
    );
    expect(tracked.getAttribute('aria-label')).toBe('Tracked prompts: open Prompts');
    act(() => tracked.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/prompts');
  });
});

describe('the Tracked prompts card', () => {
  it('says how many more prompts or locations the plan can take', () => {
    render(plan(47, 50));
    expect(container.textContent).toContain('3 prompts/locations left to add');
    expect(container.textContent).not.toContain('all brands');
  });

  it('says one more in the singular', () => {
    render(plan(49, 50));
    expect(container.textContent).toContain('1 prompt/location left to add');
  });

  it('formats a large count', () => {
    render(plan(250, 1500));
    expect(container.textContent).toContain('1,250 prompts/locations left to add');
  });

  it('says the limit is reached when the plan is full', () => {
    render(plan(50, 50));
    expect(container.textContent).toContain('Plan limit reached');
  });

  it('says how far over the limit an account is after a downgrade', () => {
    render(plan(52, 50));
    expect(container.textContent).toContain('2 over your plan limit');
  });

  it('keeps the plan’s quota, line and bar, out of the row’s picture', () => {
    const picture = { meta: '', footer: false, logo: null, rows: () => '' };
    for (const [limit, line] of [
      [50, '3 prompts/locations left to add'],
      [47, 'Plan limit reached'],
      [40, '7 over your plan limit'],
    ] as const) {
      render(plan(47, limit));
      expect(container.textContent).toContain(line);
      const page = composePicture(container, picture);
      const tracked = page.querySelector('[data-slot="kpi-rail-item"]')!;
      expect(tracked.textContent).toContain('Tracked prompts');
      expect(tracked.textContent).toContain('7');
      expect(page.textContent).not.toContain(line);
      expect(page.innerHTML).not.toContain('active prompt locations used');
    }
  });
});

describe('the Mentions and Citations cards', () => {
  it('say their change is against the previous period', () => {
    render(plan(47, 50));
    expect(container.textContent?.match(/vs previous period/g)).toHaveLength(2);
    expect(container.textContent).not.toMatch(/same \d+ prompts?/);
  });

  it('open their own pages', () => {
    render(plan(47, 50));
    const card = (label: string) =>
      container.querySelector(`[role=button][aria-label="${label}"]`) as HTMLElement;
    act(() => card('Mentions: open Mentions').click());
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/mentions');
    act(() => card('Citations: open Citations').click());
    // The card counts the brand's own citations: Citations opens on Brand.
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/citations?scope=own');
    expect(onBreakdown).not.toHaveBeenCalled();
  });

  it('opens Mentions on the same range from Mentions and Net sentiment', () => {
    render(plan(47, 50), {}, { mentionsHref: '/dashboard/mentions?range=7d' });
    const card = (label: string) =>
      container.querySelector(`[role=button][aria-label="${label}"]`) as HTMLElement;
    act(() => card('Mentions: open Mentions').click());
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/mentions?range=7d');
    onNavigate.mockClear();
    act(() => card('Net sentiment: open Mentions').click());
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/mentions?range=7d');
  });

  it('show Visibility as loading while its trend is read again, and "No data" without it', () => {
    render(plan(47, 50), {}, { trendPending: true });
    const card = () =>
      container.querySelector('[data-slot="kpi-pending"]')?.closest('[data-slot="card"]');
    expect(card()).toBeTruthy();
    expect(card()!.textContent).toContain('Visibility');
    expect(card()!.textContent).not.toContain('No data');
    render(plan(47, 50));
    expect(container.querySelector('[data-slot="kpi-pending"]')).toBeNull();
    expect(container.textContent).toContain('No data');
  });

  it('say nothing of a change they do not have', () => {
    render(plan(47, 50), { mentionsChange: null, citationsChange: null });
    expect(container.textContent).not.toContain('vs previous period');
  });
});

/**
 * A brand's first measurement (no prompt answered in the period before):
 * nothing to compare, so no card shows a change, and Tracked prompts no
 * "+50" for prompts that are all new.
 */
describe('a first measurement', () => {
  const first: PromptComparison = {
    basis: 'same',
    samePrompts: 0,
    newPrompts: 50,
    droppedPrompts: 0,
  };

  it('shows no change on any card, nor new prompts on Tracked prompts', () => {
    render(plan(47, 50), {}, { comparison: first });
    expect(container.textContent).not.toContain('vs previous period');
    expect(container.textContent).not.toMatch(/37 more|4 fewer|\+50/);
  });

  it('shows them once an earlier period has answers', () => {
    render(plan(47, 50), {}, { comparison: { ...first, samePrompts: 10 } });
    expect(container.textContent?.match(/vs previous period/g)).toHaveLength(2);
    // Counts as how many were won or lost (#3815), the percent in the tooltip.
    expect(container.textContent).toMatch(/37 more/);
    expect(container.textContent).toMatch(/4 fewer/);
    expect(container.textContent).toMatch(/\+50/);
  });
});

/**
 * A brand's first days (lib/insights-first-days, the owner's mockup of 17 Dec
 * 2026): even with an earlier day to compare, no card shows a change or a
 * small daily line, and "vs previous period" reads "first measurement".
 */
describe("a brand's first days", () => {
  const compared: PromptComparison = {
    basis: 'same',
    samePrompts: 10,
    newPrompts: 50,
    droppedPrompts: 0,
  };
  const twoDays = [
    { mentions: 100, citations: 30 },
    { mentions: 120, citations: 25 },
  ] as unknown as KpiSeriesDay[];

  it('show no change and no daily line, and say first measurement', () => {
    // The five pinned cards (Mentions, Citations and Tracked AI answers among them).
    render(plan(47, 50), {}, { comparison: compared, series: twoDays });
    expect(container.querySelectorAll('polyline').length).toBeGreaterThan(0);

    render(plan(47, 50), {}, { comparison: compared, series: twoDays, firstDays: true });
    expect(container.textContent).not.toContain('vs previous period');
    expect(container.textContent).not.toMatch(/\+12|−4|\+50/);
    // Mentions, Citations and Tracked AI answers.
    expect(container.textContent?.match(/first measurement/g)).toHaveLength(3);
    expect(container.querySelectorAll('polyline')).toHaveLength(0);
  });
});

/**
 * A brand whose figures are old (paused, or no run in 36 hours): the cards
 * keep their numbers, dated, with no change, since nothing came in to move
 * them; a paused brand's Tracked prompts says tracking is paused.
 */
describe('figures that are old', () => {
  const compared: PromptComparison = {
    basis: 'same',
    samePrompts: 10,
    newPrompts: 50,
    droppedPrompts: 0,
  };

  it('show no change, and say the day they are as of', () => {
    render(plan(47, 50), {}, { comparison: compared, stale: { day: 'Oct 8', paused: false } });
    expect(container.textContent).not.toContain('vs previous period');
    expect(container.textContent).not.toMatch(/\+12|−4|\+50/);
    // Mentions, Citations and Tracked AI answers.
    expect(container.textContent?.match(/as of Oct 8/g)).toHaveLength(3);
    expect(container.textContent).toContain('3 prompts/locations left to add');
  });

  it('say tracking is paused on Tracked prompts for a paused brand', () => {
    render(plan(47, 50), {}, { comparison: compared, stale: { day: 'Oct 8', paused: true } });
    expect(container.textContent).toContain('Tracking paused');
    expect(container.textContent).not.toContain('left to add');
  });

  it('say no day while it is not known', () => {
    render(plan(47, 50), {}, { comparison: compared, stale: { day: null, paused: true } });
    expect(container.textContent).not.toContain('as of');
    expect(container.textContent).not.toContain('vs previous period');
  });
});

describe('"How is this calculated?" on the cards', () => {
  const formulaButton = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  it('is on every card with a Formulas section, not on Tracked prompts', () => {
    render(plan(47, 50));
    const labels = [...container.querySelectorAll('[data-slot="kpi-formula"]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toEqual([
      'Visibility: how is this calculated?',
      'Mentions: how is this calculated?',
      'Citations: how is this calculated?',
      'Share of voice: how is this calculated?',
      'Avg. position: how is this calculated?',
      'Coverage: how is this calculated?',
      'Citation rate: how is this calculated?',
      'Citation share: how is this calculated?',
      'Named first: how is this calculated?',
      'Net sentiment: how is this calculated?',
    ]);
  });

  it("opens Formulas on the card's section with its sample, not the card's page", () => {
    render(plan(47, 50));
    act(() => formulaButton('Visibility: how is this calculated?')!.click());
    expect(onBreakdown).not.toHaveBeenCalled();
    const active = document.querySelector('[role="dialog"] [data-active]');
    expect(active?.getAttribute('data-formula-section')).toBe('visibility');
    expect(active?.textContent).toContain('Based on 120 answers in this period.');
  });

  it('opens the Mentions section without leaving the page', () => {
    render(plan(47, 50));
    act(() => formulaButton('Mentions: how is this calculated?')!.click());
    expect(onNavigate).not.toHaveBeenCalled();
    expect(
      document.querySelector('[role="dialog"] [data-active]')?.getAttribute('data-formula-section'),
    ).toBe('mentions');
  });
});

describe('"See answers" on Visibility and Mentions', () => {
  const see = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  it('says how many answers each counts and opens them, not the card', () => {
    render(plan(47, 50));
    const lines = [...container.querySelectorAll('[data-slot="kpi-see-answers"]')].map(
      (b) => b.parentElement!.textContent,
    );
    expect(lines).toEqual(['Based on 120 answers·See answers', '80 answers name you·See answers']);
    act(() => see('Visibility: see the answers behind it')!.click());
    expect(onBreakdown).toHaveBeenLastCalledWith('visibility', 'answers');
    act(() => see('Mentions: see the answers behind it')!.click());
    expect(onBreakdown).toHaveBeenLastCalledWith('mentions', 'answers');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('is left out with no answers to list', () => {
    render(plan(47, 50), { totalResults: 0, mentioningResults: 0 });
    expect(container.querySelector('[data-slot="kpi-see-answers"]')).toBeNull();
  });
});

describe('"N open actions" on the cards with a KPI of their own', () => {
  const bars = () =>
    [...container.querySelectorAll<HTMLButtonElement>('[data-slot="kpi-open-actions"]')].map(
      (b) => b.textContent,
    );

  it('counts the open actions of each card’s KPI and opens them, not the card', () => {
    render(plan(47, 50), {}, { openActions: { ai_visibility: 3, mentions: 1, share_of_voice: 2 } });
    expect(bars()).toEqual(['3 open actionsView', '1 open actionView', '2 open actionsView']);
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Mentions: view the 1 open action"]')!
        .click(),
    );
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/action-center/actions?kpi=mentions');
  });

  it('shows nothing on a KPI with no open actions, or before the counts are read', () => {
    render(plan(47, 50), {}, { openActions: { citations: 0 } });
    expect(bars()).toEqual([]);
    act(() => root.unmount());
    root = createRoot(container);
    render(plan(47, 50));
    expect(bars()).toEqual([]);
  });

  it('leaves the cards without a KPI unlinked, whatever the counts', () => {
    render(plan(47, 50), {}, { openActions: { ai_visibility: 3 } });
    const coverage = [...container.querySelectorAll('[data-slot="card"]')].find(
      (card) => card.querySelector('span[title]')?.getAttribute('title') === 'Coverage',
    )!;
    expect(coverage.querySelector('[data-slot="kpi-open-actions"]')).toBeNull();
  });
});

describe('answers that never name the brand', () => {
  const card = (title: string) =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="card"]')].find(
      (c) => c.querySelector('span[title]')?.getAttribute('title') === title,
    )!;

  it('say "Not named yet" on the cards measured when named, not No data', () => {
    render(plan(15, 25), { totalResults: 30, mentioningResults: 0, positionedResults: 0 });
    for (const title of ['Net sentiment', 'Avg. position', 'Named first']) {
      expect(card(title).textContent).toContain('Not named yet');
      expect(card(title).textContent).toContain('Shows once AI answers name you');
      expect(card(title).textContent).not.toContain('No data');
    }
  });

  it('keep No data when no answers came in at all', () => {
    render(plan(15, 25), { totalResults: 0, mentioningResults: 0, positionedResults: 0 });
    expect(card('Net sentiment').textContent).toContain('No data');
    expect(card('Net sentiment').textContent).not.toContain('Not named yet');
  });
});

describe('InfoTip', () => {
  /** Hovers an icon whose box starts at `left`, and returns where the tooltip is centred. */
  function tooltipCentreFor(left: number) {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <InfoTip content="What this counts" />
        </NextIntlClientProvider>,
      );
    });
    const icon = container.querySelector<HTMLElement>('[aria-label="More information"]')!;
    icon.getBoundingClientRect = () => ({ left, width: 12, bottom: 100 }) as DOMRect;
    act(() => {
      icon.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    const tooltip = document.querySelector<HTMLElement>('[role="tooltip"]')!;
    expect(tooltip.textContent).toBe('What this counts');
    return parseFloat(tooltip.style.left);
  }

  it('centres on its icon', () => {
    expect(tooltipCentreFor(500)).toBe(506);
  });

  it("stays on screen beside the window's edges", () => {
    // 224px wide, 8px from either edge.
    expect(tooltipCentreFor(window.innerWidth - 20)).toBe(window.innerWidth - 120);
    expect(tooltipCentreFor(2)).toBe(120);
  });
});

describe('the Coverage card', () => {
  it('says in words where you appear, and its change in points', () => {
    render(
      plan(47, 50),
      {},
      {
        coverage: { visiblePrompts: 15, activePrompts: 60, value: 25, change: 5 },
      },
    );
    const card = [...container.querySelectorAll<HTMLElement>('[data-slot="card"]')].find(
      (c) => c.querySelector('span[title]')?.getAttribute('title') === 'Coverage',
    )!;
    expect(card.textContent).toContain('You appear in 15 of 60 prompts');
    // What the share was (#3815), never "+5 pts" or a bare "+5" that reads as five prompts.
    expect(card.textContent).toContain('up from 20%');
  });
});

describe('pinning the cards', () => {
  const rowLabels = () => railCards().map(cardLabel);
  const pin = (label: string) =>
    act(() => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());

  it('puts a pinned card at the row’s end and moves the oldest down, kept on the person', () => {
    render(plan(47, 50));
    pin('Pin Citation rate to the front of the row');
    expect(rowLabels().slice(0, 6)).toEqual([
      'Tracked AI answers',
      'Visibility',
      'Mentions',
      'Citations',
      'Citation rate',
      // The oldest pin goes back to its place in the rest.
      'Tracked prompts',
    ]);
    expect(pinStore.kept).toEqual([
      ['trackedAnswers', 'visibility', 'mentions', 'citations', 'citationRate'],
    ]);
    expect(JSON.parse(localStorage.getItem('ansvisor.insights.kpiPins')!)).toEqual(
      pinStore.kept[0],
    );
  });

  it('moves an unpinned card down without opening its page', () => {
    render(plan(47, 50));
    pin('Unpin Visibility');
    expect(rowLabels().slice(0, 5)).toEqual([
      'Tracked prompts',
      'Tracked AI answers',
      'Mentions',
      'Citations',
      'Visibility',
    ]);
    expect(onBreakdown).not.toHaveBeenCalled();
  });

  it('shows the row the person saved', async () => {
    pinStore.saved = ['coverage', 'avgPosition'];
    render(plan(47, 50));
    await act(async () => {});
    expect(rowLabels().slice(0, 3)).toEqual(['Coverage', 'Avg. position', 'Tracked prompts']);
    expect(pinStore.kept).toEqual([]);
  });

  /**
   * A row saved before Tracked AI answers existed (owner, 14 Dec 2026): the
   * card goes after Tracked prompts once, saved on the person; unpinning it
   * afterwards sticks.
   */
  it('places Tracked AI answers after Tracked prompts in a row saved before it, once', async () => {
    pinStore.saved = ['trackedPrompts', 'visibility', 'mentions', 'citations', 'netSentiment'];
    render(plan(47, 50));
    await act(async () => {});
    expect(rowLabels()).toEqual(RAIL_ORDER);
    expect(pinStore.kept).toEqual([
      ['trackedPrompts', 'trackedAnswers', 'visibility', 'mentions', 'citations'],
    ]);

    // Unpinned, then the page opened again: it stays out.
    pin('Unpin Tracked AI answers');
    pinStore.saved = pinStore.kept.at(-1)!;
    act(() => root.unmount());
    root = createRoot(container);
    render(plan(47, 50));
    await act(async () => {});
    expect(rowLabels().slice(0, 5)).toEqual([
      'Tracked prompts',
      'Visibility',
      'Mentions',
      'Citations',
      'Tracked AI answers',
    ]);
  });
});

/** The answers in the period are never an exact number (owner, 14 Dec 2026). */
describe('the answers a rate is based on', () => {
  it('are rounded down under Visibility and in the cards’ tooltips, as on Tracked AI answers', () => {
    render(plan(47, 50), { totalResults: 1_672, mentioningResults: 399 });
    const lines = [...container.querySelectorAll('[data-slot="kpi-see-answers"]')].map(
      (b) => b.parentElement!.textContent,
    );
    expect(lines[0]).toBe('Based on 1.6K+ answers·See answers');
    // Fewer answers, such as those naming you, stay exact.
    expect(lines[1]).toBe('399 answers name you·See answers');
    // "How is this calculated?" gives the same sample.
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Visibility: how is this calculated?"]',
        )!
        .click(),
    );
    const active = document.querySelector('[role="dialog"] [data-active]');
    expect(active?.textContent).toContain('Based on 1.6K+ answers in this period.');
    expect(document.body.innerHTML).not.toMatch(/1,672|1672/);
  });
});

describe('the Tracked AI answers card', () => {
  const card = () =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="card"]')].find(
      (el) => el.querySelector('span[title]')?.getAttribute('title') === 'Tracked AI answers',
    )!;

  /** Never the exact count, not even on hover (owner, 14 Dec 2026). */
  it('shows the answers rounded down, such as 19K+, and nowhere the exact count', () => {
    render(plan(47, 50), { totalResults: 19_200 });
    expect(card().textContent).toContain('19K+');
    expect(card().outerHTML).not.toMatch(/19,200|19200/);
    render(plan(47, 50), { totalResults: 250_412 });
    expect(card().textContent).toContain('250K+');
    expect(card().outerHTML).not.toMatch(/250,412|250412/);
    render(plan(47, 50), { totalResults: 1_672 });
    expect(card().textContent).toContain('1.6K+');
  });

  it('gives its change against the previous period, neither good nor bad', () => {
    render(
      plan(47, 50),
      { totalResults: 1_672, answersChange: 25 },
      {
        comparison: { basis: 'same', samePrompts: 10, newPrompts: 0, droppedPrompts: 0 },
      },
    );
    const change = [...card().querySelectorAll('span')].find((el) => el.textContent === '+25%');
    expect(change?.className).toContain('text-muted-foreground');
    expect(card().textContent).toContain('vs previous period');
  });

  it('says what it counts without a change, and opens the answers', () => {
    render(plan(47, 50), { totalResults: 120 });
    expect(card().textContent).toContain('AI answers in this period');
    expect(card().getAttribute('aria-label')).toBe('Tracked AI answers: open the answers');
    act(() => card().click());
    expect(onBreakdown).toHaveBeenLastCalledWith('visibility', 'answers');
  });
});

describe('a platform filter', () => {
  const card = () =>
    [...container.querySelectorAll<HTMLElement>('[data-slot="card"]')].find(
      (el) => el.querySelector('span[title]')?.getAttribute('title') === 'Tracked AI answers',
    )!;
  const note = () => container.querySelector<HTMLElement>('[data-slot="kpi-platform-note"]');

  /** "240+ answers" on ChatGPT alone was read as every platform's (owner, 21 Dec 2026). */
  it('says the cards count that platform only, on the row and on Tracked AI answers', () => {
    const onAllPlatforms = vi.fn();
    render(plan(47, 50), { totalResults: 240 }, { platform: 'ChatGPT', onAllPlatforms });
    expect(note()?.textContent).toContain('ChatGPT only');
    expect(note()?.textContent).toContain('every card counts ChatGPT answers, not all platforms');
    expect(card().textContent).toContain('ChatGPT only');
    act(() =>
      container.querySelector<HTMLButtonElement>('[data-slot="kpi-all-platforms"]')!.click(),
    );
    expect(onAllPlatforms).toHaveBeenCalledOnce();
    expect(onBreakdown).not.toHaveBeenCalled();
  });

  it('says nothing on all platforms', () => {
    render(plan(47, 50), { totalResults: 240 });
    expect(note()).toBeNull();
    expect(card().textContent).not.toContain(' only');
  });
});

describe('the Named first and Citation share cards', () => {
  const more = railCards;
  const label = (card: HTMLElement) => card.querySelector('span[title]')?.getAttribute('title');

  it('shows Named first and Citation share with their own samples (00587)', () => {
    render(plan(47, 50), {
      firstPlace: 42.5,
      firstPlaceChange: 3.2,
      citationShare: 12.5,
      citationShareChange: -1,
      citationLinks: 8,
    });
    const card = (name: string) => more().find((c) => label(c) === name)!;
    const first = card('Named first');
    expect(first.textContent).toContain('42.5%');
    expect(first.textContent).toContain('up from 39.3%');
    expect(first.textContent).toContain('of answers name you first');
    // Eight links is a low sample: the line says links, and no change is shown.
    const share = card('Citation share');
    expect(share.textContent).toContain('12.5%');
    expect(share.textContent).toContain('Low sample · 8 links');
    expect(share.textContent).not.toContain('pts');
    act(() => share.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/dashboard/citations');
  });

  it('shows No data on both before the rollups are backfilled', () => {
    render(plan(47, 50));
    for (const name of ['Named first', 'Citation share']) {
      const c = more().find((x) => label(x) === name)!;
      expect(c.textContent).toContain('No data');
    }
  });
});
