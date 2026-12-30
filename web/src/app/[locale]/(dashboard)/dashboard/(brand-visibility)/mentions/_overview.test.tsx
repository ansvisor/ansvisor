import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { NO_READ_CACHE } from '@/components/brand-visibility/read-cache';
import {
  AnswersArrivingContext,
  BrandVisibilityShellContext,
} from '@/components/brand-visibility/shell-context';
import { prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';
import { DEFAULT_MENTIONS_FILTERS } from '@/lib/mentions-filters';
import type { MentionPlatformRow, MentionsOverview, MentionTotals } from '@/lib/mentions-overview';
import { AnswerReach } from './_answer-reach';
import { CompetitorTable } from './_competitor-table';
import { Headline } from './_headline';
import { MentionsOverviewTab } from './_overview';
import { OverviewKpis } from './_overview-kpis';
import { PlatformTable } from './_platform-table';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

const getMentionsOverview = vi.fn();
const getMentionsAnswerPlace = vi.fn(async () => null);
vi.mock('@/lib/visibility-reads', () => ({
  getMentionsAnswerPlace: () => getMentionsAnswerPlace(),
  getMentionsAnswerForms: vi.fn(async () => null),
  getMentionsAnswerLanguage: vi.fn(async () => null),
  getMentionsOverview: (...args: unknown[]) => getMentionsOverview(...args),
}));
// The chart is loaded on demand and measured; its card is not what these tests read.
vi.mock('./_trend-card', () => ({ TrendCard: () => null }));
// What AI says about you reads its own quotes; _what-ai-says.test.tsx covers it.
vi.mock('./_what-ai-says', () => ({ WhatAiSays: () => <div data-slot="what-ai-says" /> }));
// Chat's side panel, for the summary line's Ask why; none unless a test gives one.
const panel = vi.hoisted(() => ({
  current: null as null | {
    available: boolean;
    open: boolean;
    fill: (text: string) => void;
    toggle: () => void;
  },
}));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPanel: () => panel.current,
}));

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const totals = (over: Partial<MentionTotals>): MentionTotals => ({
  answers: 0,
  mentions: 0,
  occurrences: 0,
  positive: 0,
  negative: 0,
  positionSum: 0,
  positionCount: 0,
  prompts: 0,
  promptsWithMentions: 0,
  lastAnswerAt: null,
  ...over,
});

const platform = (
  id: string,
  now: [number, number, number, number],
  before: [number, number, number, number] = [0, 0, 0, 0],
): MentionPlatformRow => ({
  platform: id,
  answers: now[0],
  mentions: now[1],
  // Each response naming the brand names it twice here.
  occurrences: now[1] * 2,
  positive: now[2],
  negative: now[3],
  previous: { answers: before[0], mentions: before[1], positive: before[2], negative: before[3] },
});

// The mockup's story: net +34, down 6, most of it on Gemini, usually beside
// Profound and Peec AI.
const overview: MentionsOverview = {
  window: {
    from: '2026-09-17T09:00:00Z',
    to: '2026-10-17T09:00:00Z',
    days: 30,
    source: 'days',
    dayFrom: '2026-09-18',
    dayTo: '2026-10-17',
  },
  current: totals({
    answers: 400,
    mentions: 100,
    occurrences: 260,
    positive: 48,
    negative: 14,
    prompts: 20,
    promptsWithMentions: 15,
  }),
  previous: totals({
    answers: 400,
    mentions: 80,
    occurrences: 200,
    positive: 40,
    negative: 8,
    prompts: 20,
    promptsWithMentions: 12,
  }),
  platforms: [
    platform('chatgpt-web', [100, 50, 30, 3], [100, 50, 30, 3]),
    platform('gemini-web', [100, 50, 15, 18], [100, 50, 16, 10]),
    platform('claude', [40, 10, 5, 0]),
    platform('grok-web', [0, 0, 0, 0], [10, 5, 1, 1]),
  ],
  daily: [],
  competitors: [
    { competitorId: 'o', name: 'Otterly AI', mentions: 120, coMentions: 31, previousMentions: 0 },
    { competitorId: 'p', name: 'Profound', mentions: 260, coMentions: 41, previousMentions: 0 },
    { competitorId: 'e', name: 'Peec AI', mentions: 90, coMentions: 36, previousMentions: 0 },
  ],
};

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  panel.current = null;
  getMentionsOverview.mockReset();
  vi.useRealTimers();
});

describe('Headline', () => {
  it('writes the summary from the figures, and says what it is built from', () => {
    render(<Headline overview={overview} brand="Ansvisor" />);
    const [summary, basis] = container.querySelectorAll('p');
    expect(summary.textContent).toBe(
      'Net sentiment is +34 (↓ 6 vs the previous 30 days). You lost most on ' +
        'Gemini (−18). AI usually names Ansvisor next to Profound and Peec AI.',
    );
    expect(basis.textContent).toBe(
      'Built from aggregates with a fixed template, no LLM call · Sep 18 – Oct 17 · ' +
        '400 tracked responses · 260 mentions',
    );
  });

  it('sits on the dark goal card, as Visibility’s summary does, with no shining button', () => {
    render(<Headline overview={overview} brand="Ansvisor" />);
    const card = container.querySelector('[data-slot="mentions-headline"]')!;
    expect(card.hasAttribute('data-goal-card')).toBe(true);
    expect(card.querySelectorAll('.glow-shine')).toHaveLength(0);
  });

  it('marks a net taken over fewer than 20 mentions as a low sample, with no change', () => {
    render(
      <Headline
        overview={{
          ...overview,
          current: totals({ answers: 2, mentions: 2, negative: 1 }),
          competitors: [],
        }}
        brand="Ansvisor"
      />,
    );
    expect(container.querySelector('p')?.textContent).toBe(
      'Net sentiment is −50 (low sample: 2 responses naming you).',
    );
  });

  it('says so when the brand was never named', () => {
    render(
      <Headline overview={{ ...overview, current: totals({ answers: 12 }) }} brand="Ansvisor" />,
    );
    expect(container.querySelector('p')?.textContent).toBe(
      'Ansvisor is missing: no tracked AI answer named it this period.',
    );
  });

  // The redesign: at the line's end, Ask why in Chat, as on Visibility's Overview.
  const askWhy = () =>
    container.querySelector<HTMLButtonElement>('[data-action="mentions.askWhy"]');

  it('ends with Ask why in Chat, which opens Chat with the question and the line, unsent', () => {
    panel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
    render(<Headline overview={overview} brand="Ansvisor" />);
    const button = askWhy()!;
    expect(button.textContent).toBe('Ask why in Chat');
    // After the line and what it is built from.
    expect(button.previousElementSibling!.textContent).toContain('Built from aggregates');
    act(() => button.click());
    expect(panel.current.fill).toHaveBeenCalledWith(
      'Why did our mentions change? Net sentiment is +34 (↓ 6 vs the previous 30 days). ' +
        'You lost most on Gemini (−18). AI usually names Ansvisor next to Profound and ' +
        'Peec AI.',
    );
    expect(panel.current.toggle).toHaveBeenCalledTimes(1);
  });

  it('leaves an open panel open, and has no Ask why where Chat’s panel isn’t', () => {
    panel.current = { available: true, open: true, fill: vi.fn(), toggle: vi.fn() };
    render(<Headline overview={overview} brand="Ansvisor" />);
    act(() => askWhy()!.click());
    expect(panel.current.fill).toHaveBeenCalledTimes(1);
    expect(panel.current.toggle).not.toHaveBeenCalled();

    panel.current = null;
    render(<Headline overview={overview} brand="Ansvisor" />);
    expect(askWhy()).toBeNull();
    expect(container.querySelector('p')!.textContent).toContain('Net sentiment is +34');
  });
});

/**
 * A brand whose figures are old (paused, or no run in 36 hours,
 * lib/brand-freshness): the figures stay, with no change and no mover,
 * since nothing came in to move them.
 */
describe('figures that are old', () => {
  it('leave the change and the mover out of the summary', () => {
    render(<Headline overview={overview} brand="Ansvisor" stale />);
    const [summary] = container.querySelectorAll('p');
    expect(summary.textContent).toContain('Net sentiment is +34');
    expect(summary.textContent).not.toContain('↓');
    expect(summary.textContent).not.toContain('Gemini (−18)');
    expect(summary.textContent).toContain(
      'AI usually names Ansvisor next to Profound and Peec AI.',
    );
  });

  it('show each figure without its change', () => {
    render(<OverviewKpis overview={overview} brand="Ansvisor" stale />);
    const text = container.textContent;
    expect(text).toContain('in 100 responses that name you');
    expect(text).not.toContain('260+30%');
    expect(text).not.toContain('25.0%+5');
    expect(text).not.toContain('+34−6');
  });

  it('show each platform without its change', () => {
    render(<PlatformTable rows={overview.platforms} stale />);
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows[1].textContent).toContain('−6');
    expect(rows[1].textContent).not.toContain('↓ 18');
  });
});

describe('OverviewKpis', () => {
  it('shows each figure with its change and context', () => {
    render(<OverviewKpis overview={overview} brand="Ansvisor" />);
    const text = container.textContent;
    // Every time a response names the brand, as on Insights: 260 vs 200.
    expect(text).toContain('260+30%');
    expect(text).toContain('in 100 responses that name you');
    expect(text).toContain('25.0%+5');
    expect(text).toContain('100 of 400 tracked responses');
    expect(text).toContain('15+25%');
    expect(text).toContain('of 20 tracked prompts');
    expect(text).toContain('+34−6');
    expect(text).toContain('14%100 responses');
  });

  it("shows the sum behind each figure in the card's (?)", () => {
    render(<OverviewKpis overview={overview} brand="Ansvisor" />);
    const sums = [...container.querySelectorAll<HTMLElement>('[role="img"][tabindex="0"]')].map(
      (tip) => {
        act(() => tip.focus());
        const lines = [...document.querySelectorAll('[data-slot="tip-math"] p')];
        const text = lines.map((line) => line.textContent);
        act(() => tip.blur());
        return text;
      },
    );
    expect(sums).toEqual([
      ["How it's counted", '260 mentions ÷ 100 responses = 2.6 per response'],
      ["How it's counted", '100 naming you ÷ 400 tracked = 25.0%'],
      ["How it's counted", '15 with a mention ÷ 20 tracked = 75.0%'],
      [
        "How it's counted",
        'Positive: 48 ÷ 100 = 48.0%',
        'Negative: 14 ÷ 100 = 14.0%',
        '48 − 14 = 34, shown as +34',
      ],
    ]);
  });

  it('takes each change on the prompts both windows answered, as Insights does (00195)', () => {
    render(
      <OverviewKpis
        overview={{
          ...overview,
          // Over all prompts, 260 vs 200; on the 12 shared ones, 240 vs 160.
          same: {
            prompts: 12,
            newPrompts: 3,
            droppedPrompts: 1,
            current: totals({
              answers: 360,
              mentions: 90,
              occurrences: 240,
              positive: 45,
              negative: 9,
              promptsWithMentions: 12,
            }),
            previous: totals({
              answers: 360,
              mentions: 80,
              occurrences: 160,
              positive: 40,
              negative: 8,
              promptsWithMentions: 12,
            }),
          },
        }}
        brand="Ansvisor"
      />,
    );
    const text = container.textContent;
    // The values stay the whole window's; the changes are the shared prompts'.
    expect(text).toContain('260+50%');
    // Mention rate 90/360 vs 80/360: +2.8 points; prompts with mentions 12 vs 12.
    expect(text).toContain('25.0%+2.8');
    expect(text).toContain('15±0');
    // Net +34 shown; its change is (50 − 10) − (50 − 10) = 0.
    expect(text).toContain('+34±0');
  });

  // gkhngyk on #1230: the summary line also needs both shared windows to pass.
  it('shows no rate or net change when a shared window is a low sample', () => {
    render(
      <OverviewKpis
        overview={{
          ...overview,
          // The whole windows are large; the prompts both answered are few.
          same: {
            prompts: 2,
            newPrompts: 13,
            droppedPrompts: 10,
            current: totals({ answers: 18, mentions: 9, positive: 6, negative: 1 }),
            previous: totals({ answers: 30, mentions: 15, positive: 5, negative: 5 }),
          },
        }}
        brand="Ansvisor"
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('25.0%');
    expect(text).not.toMatch(/25\.0%[+−±]/);
    expect(text).toContain('+34');
    expect(text).not.toMatch(/\+34[+−±]/);
  });

  it('marks net sentiment over fewer than 20 mentions as a low sample, without a change', () => {
    render(
      <OverviewKpis
        overview={{
          ...overview,
          current: totals({ answers: 400, mentions: 12, positive: 6, negative: 1 }),
        }}
        brand="Ansvisor"
      />,
    );
    expect(container.textContent).toContain('Low sample · 12 responses');
    expect(container.textContent).toContain('+42');
    expect(container.textContent).not.toContain('+42−');
  });
});

describe('PlatformTable', () => {
  it('lists the platforms answering now, tints a negative one and notes the disagreement', () => {
    render(<PlatformTable rows={overview.platforms} />);
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.querySelector('td')?.textContent)).toEqual([
      'ChatGPT',
      'Gemini (negative net sentiment)',
      'Claude API',
    ]);
    expect(rows[1].className).toContain('bg-red-50');
    expect(rows[1].textContent).toContain('−6↓ 18');
    // Claude's 10 mentions are too few to judge: no colour, no change.
    expect(rows[2].textContent).toContain('+50Low sample');
    expect(container.textContent).toContain('Platforms disagree: ChatGPT is +54 but Gemini is −6.');
  });
});

describe('a brand whose sentiment staff turned off (00622)', () => {
  beforeEach(() => {
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Ansvisor', sentimentEnabled: false } as Brand],
      activeBrandId: 'b1',
    });
  });
  afterEach(() => {
    useBrandStore.setState({ brands: [], activeBrandId: null });
  });

  it('leaves Net sentiment and the platform behind its change out of the summary', () => {
    render(<Headline overview={overview} brand="Ansvisor" />);
    const [summary] = container.querySelectorAll('p');
    expect(summary.textContent).toBe('AI usually names Ansvisor next to Profound and Peec AI.');
  });

  it('shows no Net sentiment card', () => {
    render(<OverviewKpis overview={overview} brand="Ansvisor" />);
    expect(container.textContent).not.toContain('Net sentiment');
    expect(container.textContent).toContain('260+30%');
  });

  it('lists the platforms without sentiment, tint or note', () => {
    render(<PlatformTable rows={overview.platforms} />);
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(container.querySelectorAll('thead th')).toHaveLength(3);
    expect(rows[1].className).not.toContain('bg-red-50');
    expect(rows[1].textContent).not.toContain('negative net sentiment');
    expect(container.textContent).not.toContain('Platforms disagree');
  });

  it('shows the answers naming you as one part in Answers that skip you', () => {
    render(<AnswerReach overview={overview} brand="Ansvisor" />);
    const parts = [...container.querySelectorAll('[data-part]')].map((el) =>
      el.getAttribute('data-part'),
    );
    expect(parts).toEqual(['named', 'skipped']);
    expect(container.textContent).not.toMatch(/Positive|Negative/);
  });
});

describe('AnswerReach', () => {
  it('puts every answer in one bar: naming you by tone, then those that skip you', () => {
    render(<AnswerReach overview={overview} brand="Ansvisor" />);
    // 100 of 400 answers name you: 48 positive, 38 neutral, 14 negative; 300 skip you.
    expect(container.querySelector('h3')?.textContent).toBe('25% of AI answers name you');
    expect(container.textContent).toContain('100 of 400 answers');
    const widths = [...container.querySelectorAll<HTMLElement>('[data-part]')].map((el) => [
      el.getAttribute('data-part'),
      el.style.width,
    ]);
    expect(widths).toEqual([
      ['positive', '12%'],
      ['neutral', '9.5%'],
      ['negative', '3.5%'],
      ['skipped', '75%'],
    ]);
    expect(container.querySelector('[data-legend="skipped"]')?.textContent).toBe(
      // Profound: 260 answers, 41 name you too → 219 without you, the most.
      'Skip you300 · Profound named in 219 of them',
    );
  });

  it('names no rival when every rival answer names you too', () => {
    render(
      <AnswerReach
        overview={{
          ...overview,
          competitors: [
            {
              competitorId: 'p',
              name: 'Profound',
              mentions: 9,
              coMentions: 9,
              previousMentions: 0,
            },
          ],
        }}
        brand="Ansvisor"
      />,
    );
    expect(container.querySelector('[data-slot="reach-rival"]')).toBeNull();
  });

  it('shows nothing without answers', () => {
    render(<AnswerReach overview={{ ...overview, current: totals({}) }} brand="Ansvisor" />);
    expect(container.querySelector('[data-slot="answer-reach"]')).toBeNull();
  });
});

describe('CompetitorTable', () => {
  it('puts you first, then competitors by mentions and how often they name you too', () => {
    render(<CompetitorTable overview={overview} brand="Ansvisor" />);
    const headers = [...container.querySelectorAll('th')].map((th) => th.textContent);
    // AI answers naming each brand: occurrences aren't kept for competitors.
    expect(headers).toEqual(['Brand', 'AI answers', 'Rate', 'Also names you']);
    const rows = [...container.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((td) => td.textContent),
    );
    // The last column asks about competitors: a quiet "—" for you, so the
    // cell doesn't look like data still loading.
    expect(rows[0]).toEqual(['AnsvisorYou', '100', '25.0%', '—']);
    // Each competitor's mentions that name you too, and their share.
    expect(rows.slice(1)).toEqual([
      ['Profound', '260', '65.0%', '41 · 16%'],
      ['Otterly AI', '120', '30.0%', '31 · 26%'],
      ['Peec AI', '90', '22.5%', '36 · 40%'],
    ]);
    // Sentiment is measured toward your brand alone, and shown in the KPI cards.
    expect(container.textContent).not.toMatch(/Sentiment/);
    expect(headers).toHaveLength(4);
  });

  it('names its ⓘ for a screen reader, on an element that can carry a name (#3780)', () => {
    render(<CompetitorTable overview={overview} brand="Ansvisor" />);
    const tip = container.querySelector('th [tabindex="0"]');
    expect(tip?.getAttribute('role')).toBe('img');
    expect(tip?.getAttribute('aria-label')).toBe('More information');
    expect(prohibitedLabels(container)).toEqual([]);
    expect(unnamedControls(container)).toEqual([]);
  });
});

describe('MentionsOverviewTab', () => {
  // Brand Visibility: the tab's first read goes at once (nothing to wait
  // for on opening); a filter changed after waits for typing to pause.
  it('reads the overview at once on opening, then once the filters settle, and shows it', async () => {
    vi.useFakeTimers();
    getMentionsOverview.mockResolvedValue(overview);
    render(
      <MentionsOverviewTab brandId="b1" brand="Ansvisor" filters={DEFAULT_MENTIONS_FILTERS} />,
    );
    expect(getMentionsOverview).toHaveBeenCalledTimes(1);
    expect(getMentionsOverview.mock.calls[0][0]).toBe('b1');
    // The skeleton until it is back, never an empty state.
    expect(container.textContent).toBe('');
    expect(container.querySelector('[aria-hidden]')).not.toBeNull();
    await act(async () => {});
    expect(container.textContent).toContain('Net sentiment is +34');

    render(
      <MentionsOverviewTab
        brandId="b1"
        brand="Ansvisor"
        filters={{ ...DEFAULT_MENTIONS_FILTERS, q: 'espresso' }}
      />,
    );
    expect(getMentionsOverview).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(getMentionsOverview).toHaveBeenCalledTimes(2);
  });

  it('says a read failed, with Retry, and shows the skeleton again once a newer one is on its way', async () => {
    vi.useFakeTimers();
    getMentionsOverview.mockRejectedValueOnce(new Error('offline'));
    render(
      <MentionsOverviewTab brandId="b1" brand="Ansvisor" filters={DEFAULT_MENTIONS_FILTERS} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(container.textContent).toBe(
      "Couldn't load the overviewThe read failed or took too long. Nothing is lost: try again.Retry",
    );
    expect(container.textContent).not.toContain('No tracked responses');

    // Retry reads the same filters again, with the skeleton meanwhile.
    getMentionsOverview.mockResolvedValueOnce(overview);
    const retry = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!;
    await act(async () => retry.click());
    expect(container.querySelector('[aria-hidden]')).not.toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(getMentionsOverview).toHaveBeenCalledTimes(2);
    expect(getMentionsOverview.mock.calls[1]).toEqual(getMentionsOverview.mock.calls[0]);
    expect(container.textContent).toContain('Net sentiment is +34');

    getMentionsOverview.mockRejectedValueOnce(new Error('offline'));
    render(
      <MentionsOverviewTab
        brandId="b1"
        brand="Ansvisor"
        filters={{ ...DEFAULT_MENTIONS_FILTERS, range: '90d' }}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(container.textContent).toContain("Couldn't load the overview");

    render(
      <MentionsOverviewTab
        brandId="b1"
        brand="Ansvisor"
        filters={{ ...DEFAULT_MENTIONS_FILTERS, range: '7d' }}
      />,
    );
    expect(container.textContent).toBe('');
    expect(container.querySelector('[aria-hidden]')).not.toBeNull();
  });

  it('asks for dates on a custom range without any', () => {
    render(
      <MentionsOverviewTab
        brandId="b1"
        brand="Ansvisor"
        filters={{ ...DEFAULT_MENTIONS_FILTERS, range: 'custom' }}
      />,
    );
    expect(container.textContent).toBe('Choose a start or end date to see the overview.');
    expect(getMentionsOverview).not.toHaveBeenCalled();
  });

  it('says when the period has no tracked responses, or the figures are unavailable', async () => {
    vi.useFakeTimers();
    getMentionsOverview.mockResolvedValueOnce({ ...overview, current: totals({}) });
    render(
      <MentionsOverviewTab brandId="b1" brand="Ansvisor" filters={DEFAULT_MENTIONS_FILTERS} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(container.textContent).toBe(
      'No tracked responses in this period. Try a longer range or clear the filters.',
    );

    getMentionsOverview.mockResolvedValueOnce(null);
    render(<MentionsOverviewTab brandId="b2" brand="Other" filters={DEFAULT_MENTIONS_FILTERS} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(container.textContent).toContain("Mention figures aren't available yet.");
  });

  it('says the answers are arriving, with how many are in, while a run brings them', async () => {
    vi.useFakeTimers();
    getMentionsOverview.mockResolvedValueOnce({ ...overview, current: totals({}) });
    const noop = () => {};
    render(
      <BrandVisibilityShellContext.Provider
        value={{
          actionsSlot: undefined,
          dateRangeSlot: undefined,
          refreshes: 0,
          isRunning: false,
          arriving: true,
          reportRunWindow: noop,
          reportData: noop,
          cache: NO_READ_CACHE,
          shown: noop,
        }}
      >
        <AnswersArrivingContext.Provider
          value={{ first: true, queued: false, progress: { current: 16, total: 300 }, left: null }}
        >
          <MentionsOverviewTab brandId="b1" brand="Ansvisor" filters={DEFAULT_MENTIONS_FILTERS} />
        </AnswersArrivingContext.Provider>
      </BrandVisibilityShellContext.Provider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(container.textContent).toBe(
      'Your first answers are arriving (16 of 300). This fills in when tracking finishes.',
    );
  });
});
