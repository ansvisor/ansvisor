import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { QueryFanoutData } from '@/lib/actions/fanout';

const getSiteWordPages = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/fanout', () => ({ getSiteWordPages }));
// Create opens New content on the prompt; the dialog's own tests cover it.
vi.mock('next/dynamic', () => ({
  default: () => (props: { preset: unknown }) => (
    <div data-slot="new-content" data-preset={JSON.stringify(props.preset)} />
  ),
}));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => null }));

const { FanoutWords } = await import('./_fanout-words');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const prompt = { id: 'p1', text: 'running shoes for wide feet' };
const sq = (query: string, timesSearched: number) => ({
  query,
  timesSearched,
  sourcedPrompts: [prompt],
  engines: ['chatgpt'],
  tracked: false,
  trackedPromptId: null,
});
const data = {
  subQueries: [sq('running shoes wide toe box 2026', 6), sq('wide running shoes reviews', 4)],
  totalObserved: 2,
  promptCoverage: [
    {
      id: 'p1',
      text: prompt.text,
      totalRuns: 20,
      runsWithFanout: 5,
      platforms: [],
      fanoutPlatforms: [],
    },
  ],
  engines: [],
  truncated: false,
} as QueryFanoutData;

let container: HTMLDivElement;
let root: Root;

const toggle = () =>
  container.querySelector<HTMLButtonElement>('[data-slot="fanout-words-toggle"]')!;

/** The card, opened from its title unless `folded` (it starts folded). */
async function render({ folded = false } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FanoutWords brandId="b1" data={data} />
      </NextIntlClientProvider>,
    );
  });
  if (!folded) await act(async () => toggle().click());
}

const kpi = (slot: string) =>
  container.querySelector(`[data-slot="fanout-kpi-${slot}"]`)?.textContent ?? '';
const row = (stem: string) =>
  container.querySelector(`[data-slot="fanout-word"][data-word="${stem}"]`)!;

beforeEach(() => {
  getSiteWordPages.mockReset();
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('FanoutWords', () => {
  it('starts folded, reads nothing until opened, and keeps the choice (owner, 22 Dec 2026)', async () => {
    getSiteWordPages.mockResolvedValue({ audited: 0, pages: {} });
    await render({ folded: true });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).toContain('Words AI adds to your prompts');
    expect(kpi('answers-searched')).toBe('');
    expect(getSiteWordPages).not.toHaveBeenCalled();
    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(kpi('answers-searched')).not.toBe('');
    expect(getSiteWordPages).toHaveBeenCalled();
    expect(localStorage.getItem('aeo:fanout-words-expanded')).toBe('1');
  });

  it('shows the searches, the added words and which the audited pages carry', async () => {
    getSiteWordPages.mockResolvedValue({
      audited: 12,
      pages: {
        toe: { count: 0, urls: [] },
        box: { count: 2, urls: ['https://a.example/x'] },
        review: { count: 0, urls: [] },
      },
    });
    await render();
    expect(getSiteWordPages).toHaveBeenCalledWith('b1', ['box', 'toe', 'review']);
    expect(kpi('answers-searched')).toBe('Answers that searched5of 20 tracked answers');
    expect(kpi('searches-per-answer')).toContain('2');
    expect(kpi('words-added')).toContain('4');
    expect(kpi('on-your-pages')).toContain('1 of 3');
    expect(kpi('on-your-pages')).toContain('2 to add');
    expect(row('2026').querySelector('[data-slot="word-on-site"]')?.textContent).toBe('—');
    expect(row('box').querySelector('[data-slot="word-on-site"]')?.textContent).toBe('2 pages');
    expect(row('toe').querySelector('[data-slot="word-on-site"]')?.textContent).toBe('None');
    expect(row('box').querySelector('[data-slot="word-create"]')).toBeNull();
    act(() => row('toe').querySelector<HTMLButtonElement>('[data-slot="word-create"]')!.click());
    expect(
      JSON.parse(
        container.querySelector('[data-slot="new-content"]')!.getAttribute('data-preset')!,
      ),
    ).toEqual({ kind: 'prompt', ...prompt, method: 'create' });
  });

  it('lists kept and dropped words', async () => {
    getSiteWordPages.mockResolvedValue({ audited: 0, pages: {} });
    await render();
    expect(kpi('on-your-pages')).toContain('Audit your pages to check');
    act(() =>
      container.querySelector<HTMLButtonElement>('[role="tab"][data-kind="dropped"]')!.click(),
    );
    expect(row('feet').textContent).toContain('100%');
    expect(container.querySelector('[data-slot="word-on-site"]')).toBeNull();
    act(() =>
      container.querySelector<HTMLButtonElement>('[role="tab"][data-kind="kept"]')!.click(),
    );
    expect(
      [...container.querySelectorAll('[data-slot="fanout-word"]')].map((r) =>
        r.getAttribute('data-word'),
      ),
    ).toEqual(['running', 'shoe', 'wide']);
  });
});
