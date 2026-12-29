import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type {
  DataHealth,
  DataHealthFilters,
  DataHealthRun,
  RepeatGap,
  RepeatGaps,
} from '@/lib/data-health';
import type { RunProgress } from '@/lib/run-progress';
import { getRunProgress } from '@/lib/visibility-reads';
import { DataHealthCard } from './_data-health';
import { useBrandStore } from '@/stores/use-brand-store';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/visibility-reads', () => ({
  getDataHealth: vi.fn(),
  getRepeatGaps: vi.fn(async () => ({ gaps: [], noOverview: [] })),
  getRunProgress: vi.fn(async (): Promise<RunProgress | null> => null),
}));

const BRAND = '11111111-1111-4111-8111-111111111111';
const filters = { datePreset: '7d' as const, dateFrom: '', dateTo: '', region: '', topic: '' };

const health: DataHealth = {
  rows: [
    {
      platform: 'chatgpt-web',
      expected: 70,
      received: 70,
      caughtUp: 0,
      missing: 0,
      percent: 100,
      lastAnswerAt: '2026-11-28T09:00:00Z',
    },
    {
      platform: 'google-aio',
      expected: 30,
      received: 28,
      caughtUp: 0,
      missing: 2,
      percent: 93,
      lastAnswerAt: null,
    },
  ],
  expected: 100,
  received: 98,
  caughtUp: 0,
  missing: 2,
  percent: 98,
  prompts: 0,
  promptLocations: 0,
};

let container: HTMLDivElement;
let root: Root;

async function render(
  read: () => Promise<DataHealth>,
  opts: {
    filters?: DataHealthFilters;
    run?: DataHealthRun | null;
    readGaps?: () => Promise<RepeatGaps>;
  } = {},
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <DataHealthCard
          brandId={BRAND}
          filters={opts.filters ?? filters}
          read={read}
          {...(opts.readGaps ? { readGaps: opts.readGaps } : {})}
          {...('run' in opts ? { run: opts.run } : {})}
        />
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
});

describe('DataHealthCard', () => {
  it('shows each platform with expected, received, missing and the summary', async () => {
    const read = vi.fn(async () => health);
    await render(read);
    expect(read).toHaveBeenCalledWith(BRAND, expect.objectContaining({ region: undefined }));
    const text = container.textContent ?? '';
    expect(text).toContain('Data health');
    expect(text).toContain('Last 7 days · 98% of expected answers received');
    expect(text).toContain('ChatGPT');
    expect(text).toContain('Google AI Overviews');
    const rows = [...container.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows[1].slice(1, 5)).toEqual(['30', '28(93%)', '0', '2']);
    expect(rows[1][5]).toBe('None yet');
    expect(text).toContain('never as not mentioned');
    expect(text).toContain('paused for a while');
    // Nothing caught up: no note.
    expect(container.querySelector('[data-testid="caught-up-note"]')).toBeNull();
  });

  it('shows what the same-day catch-up brought in, per platform and in one line', async () => {
    await render(async () => ({
      ...health,
      rows: [
        { ...health.rows[0], caughtUp: 139 },
        { ...health.rows[1], caughtUp: 1 },
      ],
      caughtUp: 140,
    }));
    const rows = [...container.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows[0][3]).toBe('139');
    expect(rows[1].slice(3, 5)).toEqual(['1', '2']);
    expect(container.querySelector('thead')?.textContent).toContain('Caught up');
    expect(container.querySelector('[data-testid="caught-up-note"]')?.textContent).toBe(
      '140 answers the run missed were asked again and came in the same day.',
    );
  });

  it('names the prompts and prompt locations behind the expected answers', async () => {
    await render(async () => ({ ...health, prompts: 233, promptLocations: 237 }));
    expect(container.textContent).toContain(
      'Last 7 days · 233 prompts in 237 prompt locations · 98% of expected answers received',
    );
    await render(async () => ({ ...health, prompts: 5, promptLocations: 5 }));
    expect(container.textContent).toContain('Last 7 days · 5 prompts · 98%');
  });

  // Owner (30 Nov 2026): 233 prompts read as 474 expected answers on the 24-hour view.
  it('counts the last finished run on the 24-hour view, and waits for the page to know it', async () => {
    const read = vi.fn(async () => health);
    const day = { ...filters, datePreset: '24h' as const };
    await render(read, { filters: day });
    expect(read).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();

    await render(read, {
      filters: day,
      run: {
        runDays: { dayFrom: '2026-11-30', dayTo: '2026-11-30' },
        lastRunAt: '2026-11-30T03:19:38Z',
      },
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({
        dayFrom: '2026-11-30',
        dayTo: '2026-11-30',
        completeTo: '2026-11-30',
        askedBefore: '2026-11-30T03:19:38Z',
      }),
    );
    expect(container.textContent).toContain('counts the last finished run');
    expect(container.textContent).not.toContain('paused for a while');
  });

  it('counts the prompts tracked after the run as soon as their answers are in', async () => {
    const read = vi.fn(async () => health);
    const run = {
      runDays: { dayFrom: '2026-11-30', dayTo: '2026-11-30' },
      lastRunAt: '2026-11-30T03:19:38Z',
    };
    const day = { ...filters, datePreset: '24h' as const };
    await render(read, { filters: day, run });
    await render(read, { filters: day, run: { ...run, answersUntil: '2026-11-30T13:54:00Z' } });
    expect(read).toHaveBeenLastCalledWith(
      BRAND,
      expect.objectContaining({
        completeTo: '2026-11-30',
        askedBefore: '2026-11-30T13:54:00Z',
      }),
    );
  });

  it('reads 24h before the first run as before', async () => {
    const read = vi.fn(async () => health);
    await render(read, { filters: { ...filters, datePreset: '24h' }, run: null });
    expect(read).toHaveBeenCalledWith(
      BRAND,
      expect.not.objectContaining({ completeTo: expect.anything() }),
    );
    expect(container.textContent).toContain('paused for a while');
  });

  it('says so when no prompt is tracked in the window', async () => {
    await render(async () => ({
      rows: [],
      expected: 0,
      received: 0,
      caughtUp: 0,
      missing: 0,
      percent: null,
      prompts: 0,
      promptLocations: 0,
    }));
    expect(container.textContent).toContain('No tracked Prompts on any AI platform');
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).not.toContain('of expected answers received');
  });

  it('says tracking is paused when its brand is, rather than that nothing is tracked', async () => {
    useBrandStore.setState({
      brands: [{ id: BRAND, name: 'Acme', isActive: false } as never],
      activeBrandId: BRAND,
      loaded: true,
    });
    try {
      await render(async () => ({
        rows: [],
        expected: 0,
        received: 0,
        caughtUp: 0,
        missing: 0,
        percent: null,
        prompts: 0,
        promptLocations: 0,
      }));
      expect(container.textContent).toContain(
        'Tracking is paused for this brand, so no answers are expected in this window.',
      );
      expect(container.textContent).not.toContain('No tracked Prompts on any AI platform');
    } finally {
      useBrandStore.setState({ brands: [], activeBrandId: null, loaded: false });
    }
  });

  // Emptied and filled again on every range, it moved the page under it.
  it('keeps the last rows, dimmed, under their own range while a new one is read', async () => {
    await render(async () => health);
    let answer: (value: DataHealth) => void = () => {};
    const card = () => container.querySelector('[data-testid="data-health-card"]')!;
    await render(() => new Promise((resolve) => (answer = resolve)), {
      filters: { ...filters, datePreset: '30d' },
    });
    expect(card().getAttribute('aria-busy')).toBe('true');
    expect(card().querySelectorAll('tbody tr')).toHaveLength(health.rows.length);
    expect(card().textContent).toContain('Last 7 days · 98%');
    await act(async () => answer(health));
    expect(card().getAttribute('aria-busy')).toBeNull();
    expect(card().textContent).toContain('Last 30 days · 98%');
  });

  it('shows Retry when the read fails, and reads again', async () => {
    const read = vi.fn<() => Promise<DataHealth>>(async () => {
      throw new Error('down');
    });
    await render(read);
    expect(container.textContent).toContain("Couldn't load data health");
    read.mockResolvedValue(health);
    const retry = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Retry'),
    );
    await act(async () => retry?.click());
    expect(read).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('98% of expected answers received');
  });

  describe('the prompts a platform keeps leaving empty (00693)', () => {
    const gap = (over: Partial<RepeatGap>): RepeatGap => ({
      promptId: 'p1',
      promptText: 'best running shoes for flat feet',
      platform: 'gemini-web',
      emptyDays: 3,
      reason: 'failed',
      noOverviewDays: 0,
      lastDay: '2026-12-23',
      ...over,
    });

    it('lists each prompt with its platform, empty days and why, under the table', async () => {
      const readGaps = vi.fn(async () => ({
        gaps: [
          gap({}),
          gap({ promptId: 'p2', platform: 'chatgpt-web', reason: 'no_answer', emptyDays: 2 }),
        ],
        noOverview: [],
      }));
      await render(async () => health, { readGaps });
      const list = container.querySelector('[data-testid="repeat-gaps"]');
      expect(list?.textContent).toContain('Prompts a platform keeps leaving empty');
      expect(list?.textContent).toContain('best running shoes for flat feet');
      expect(list?.textContent).toContain("Gemini · 3 empty days · platform didn't answer");
      expect(list?.textContent).toContain('2 empty days · no answer came back');
      // The explanation sits behind the (i), named for screen readers.
      expect(
        list?.querySelector('[aria-label="About prompts a platform keeps leaving empty"]'),
      ).not.toBeNull();
      expect(container.querySelector('[data-testid="no-overview-days"]')).toBeNull();
    });

    it('lists days with no AI Overview apart, as a result', async () => {
      await render(async () => health, {
        readGaps: async () => ({
          gaps: [],
          noOverview: [
            gap({ platform: 'google-aio', emptyDays: 0, reason: null, noOverviewDays: 4 }),
          ],
        }),
      });
      expect(container.querySelector('[data-testid="repeat-gaps"]')).toBeNull();
      const list = container.querySelector('[data-testid="no-overview-days"]');
      expect(list?.textContent).toContain('No AI answer shown');
      expect(list?.textContent).toContain('4 days with none');
    });

    it('shows five, and the rest on Show all', async () => {
      const many = Array.from({ length: 7 }, (_, i) =>
        gap({ promptId: `p${i}`, promptText: `prompt ${i}` }),
      );
      await render(async () => health, { readGaps: async () => ({ gaps: many, noOverview: [] }) });
      const rows = () => container.querySelectorAll('[data-testid="repeat-gaps"] li').length;
      expect(rows()).toBe(5);
      const showAll = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Show all',
      );
      await act(async () => showAll?.click());
      expect(rows()).toBe(7);
    });

    it('shows nothing more when its read fails: the table stays', async () => {
      await render(async () => health, {
        readGaps: async () => {
          throw new Error('down');
        },
      });
      expect(container.textContent).toContain('98% of expected answers received');
      expect(container.querySelector('[data-testid="repeat-gaps"]')).toBeNull();
    });
  });
});

describe('while a run goes on', () => {
  it('shows how far it is above the table', async () => {
    vi.mocked(getRunProgress).mockResolvedValueOnce({
      platforms: [{ id: 'chatgpt-web', label: 'ChatGPT', total: 1250, done: 982 }],
      prompts: 1250,
      answered: 982,
      rows: {},
    });
    await render(async () => health);
    const strip = container.querySelector(
      '[data-testid="data-health-card"] [data-slot="today-run"]',
    );
    expect(strip?.textContent).toContain("Today's answers are arriving · 982 of 1,250.");
    expect(strip?.textContent).toContain('982/1,250');
  });
});
