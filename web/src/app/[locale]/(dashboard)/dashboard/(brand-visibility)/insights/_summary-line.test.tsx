import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonData, VisibilityRateTrendData } from '@/lib/actions/tracking';
import type { PromptComparison } from '@/lib/insights-same-prompts';

/**
 * The Overview's summary line (VIS-006) as in the redesign: at its end
 * "Ask why in Chat", which opens Chat's side panel with the question and
 * the line in its box, then Copy summary, an icon named on hover.
 */

const panel = vi.hoisted(() => ({
  current: null as null | {
    available: boolean;
    open: boolean;
    fill: (text: string) => void;
    toggle: () => void;
  },
}));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPanel: () => panel.current,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { SummaryLine } = await import('./_summary-line');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const trend = {
  entities: [],
  points: [],
  summary: { rate: 27.4, prevRate: null, change: 0.1, prevFrom: null, prevTo: null },
  pinned: [],
  windowDays: null,
  daily: [],
} as unknown as VisibilityRateTrendData;

let container: HTMLDivElement;
let root: Root;

async function render({
  since,
  full,
  competitors = null,
  comparison = null,
  firstDays = false,
}: {
  since?: string;
  full?: boolean;
  competitors?: CompetitorComparisonData | null;
  comparison?: PromptComparison | null;
  firstDays?: boolean;
} = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SummaryLine
          since={since}
          full={full}
          trend={trend}
          competitors={competitors}
          comparison={comparison}
          firstDays={firstDays}
          platformChanges={[
            { name: 'Google AI Mode', cur: 31.3, prev: 29.8, change: 1.5 },
            { name: 'Gemini', cur: 36.7, prev: 38.1, change: -1.4 },
          ]}
        />
      </NextIntlClientProvider>,
    );
  });
}

const askWhy = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Ask why in Chat');
const copy = () => container.querySelector<HTMLButtonElement>('button[aria-label="Copy summary"]');

beforeEach(() => {
  panel.current = { available: true, open: false, fill: vi.fn(), toggle: vi.fn() };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the summary line', () => {
  it('ends with Ask why in Chat, then Copy summary', async () => {
    await render();
    const buttons = [...container.querySelectorAll('section button')];
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Ask why in Chat',
      'Copy summary',
    ]);
    // Copy is an icon: its name shows on hover, not as words or a native title.
    expect(copy()!.textContent).toBe('');
    expect(copy()!.hasAttribute('title')).toBe(false);
    expect(copy()!.closest('[data-slot="header-icon-action"]')).not.toBeNull();
  });

  it('opens Chat with the question about the change and the line, unsent', async () => {
    await render();
    await act(async () => askWhy()!.click());
    expect(panel.current!.fill).toHaveBeenCalledWith(
      'Why did our visibility change? Visibility 27.4/100 about the same · ' +
        'Gained most on: Google AI Mode 31.3/100, up from 29.8 · Lost most on: Gemini 36.7/100, down from 38.1',
    );
    expect(panel.current!.toggle).toHaveBeenCalledTimes(1);
  });

  it('leaves an open panel open', async () => {
    panel.current!.open = true;
    await render();
    await act(async () => askWhy()!.click());
    expect(panel.current!.fill).toHaveBeenCalledTimes(1);
    expect(panel.current!.toggle).not.toHaveBeenCalled();
  });

  it('has no Ask why where Chat’s panel isn’t, and keeps Copy summary', async () => {
    panel.current = null;
    await render();
    expect(askWhy()).toBeUndefined();
    expect(copy()).not.toBeNull();
  });

  it('copies the same line as text', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await render();
    await act(async () => copy()!.click());
    expect(writeText).toHaveBeenCalledWith(
      'Visibility 27.4/100 about the same · Gained most on: Google AI Mode 31.3/100, up from 29.8 · Lost most on: Gemini 36.7/100, down from 38.1',
    );
    expect(toast.success).toHaveBeenCalledWith('Summary copied');
  });

  it('in the first moves band, shows what moved since the period before, not the score or the rank', async () => {
    const competitors = {
      brands: [
        { name: 'Peec AI', score: 33.2, isOwnBrand: false },
        { name: 'Acme', score: 27.4, isOwnBrand: true },
      ],
      providerRows: [],
    } as unknown as CompetitorComparisonData;
    await render({ since: 'Since yesterday', competitors });
    const line = container.querySelector('[data-slot="since-line"]')!;
    const shown = [...line.querySelectorAll('span')]
      .filter((span) => !span.className.includes('sr-only') && span.children.length === 0)
      .map((span) => span.textContent)
      .filter((text) => text && text !== '•');
    expect(shown.slice(0, 6)).toEqual([
      'Since yesterday',
      'Visibility',
      'about the same',
      'Google AI Mode',
      '31.3/100,',
      'up from 29.8',
    ]);
    expect(line.textContent).not.toContain('27.4');
    expect(line.textContent).not.toContain('#2');
    // A mover's label is still read out.
    expect(line.querySelector('.sr-only')!.textContent).toBe('Gained most on:');
  });

  it('still asks Chat and copies the whole line, the score and the rank included', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const competitors = {
      brands: [
        { name: 'Peec AI', score: 33.2, isOwnBrand: false },
        { name: 'Acme', score: 27.4, isOwnBrand: true },
      ],
      providerRows: [],
    } as unknown as CompetitorComparisonData;
    await render({ since: 'Since yesterday', competitors });
    await act(async () => copy()!.click());
    expect(writeText).toHaveBeenCalledWith(
      'Visibility 27.4/100 about the same · #2 of 2 · 5.8 behind Peec AI · ' +
        'Gained most on: Google AI Mode 31.3/100, up from 29.8 · Lost most on: Gemini 36.7/100, down from 38.1',
    );
  });

  it('in the band, keeps what moved on the left and the compared range at the right', async () => {
    await render({
      since: 'Since yesterday',
      comparison: { basis: 'same', samePrompts: 5, newPrompts: 2, droppedPrompts: 0 },
    });
    const line = container.querySelector('[data-slot="since-line"]')!;
    const note = [...line.children].find((el) => el.textContent === '2 new prompts excluded')!;
    const spacer = line.querySelector(':scope > .flex-1');
    expect(spacer).not.toBeNull();
    expect(spacer!.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('on a first measurement, starts with the note, Ask why and Copy after it on the left', async () => {
    // Nothing moved to show: no spacer pushing the note right, where it
    // wrapped oddly in the band's narrow column (owner, 12 Dec 2026).
    await render({
      since: 'Since yesterday',
      comparison: { basis: 'all', samePrompts: 0, newPrompts: 5, droppedPrompts: 0 },
    });
    const line = container.querySelector('[data-slot="since-line"]')!;
    expect(line.textContent).not.toContain('Since yesterday');
    expect(line.querySelector('.flex-1')).toBeNull();
    const note = line.firstElementChild!;
    expect(note.textContent).toBe('First measurement · no earlier period to compare');
    for (const button of [askWhy()!, copy()!]) {
      expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('in a brand’s first days, drops the change and the movers and says First measurement, in bold', async () => {
    await render({
      full: true,
      comparison: { basis: 'same', samePrompts: 5, newPrompts: 0, droppedPrompts: 0 },
      firstDays: true,
    });
    const line = container.querySelector('[data-slot="since-line"]')!;
    expect(line.textContent).toContain('Visibility 27.4/100');
    expect(line.textContent).not.toContain('about the same');
    expect(line.textContent).not.toContain('Gained most on');
    expect(line.textContent).not.toContain('Lost most on');
    const context = line.querySelector('[data-slot="summary-context"]')!;
    expect(context.textContent).toBe('First measurement · trend from day 3');
    expect(context.querySelector('.font-semibold')?.textContent).toBe('First measurement');
  });

  it('with the band hidden, shows the whole line as before: the score, the rank and the labels', async () => {
    const competitors = {
      brands: [
        { name: 'Peec AI', score: 33.2, isOwnBrand: false },
        { name: 'Acme', score: 27.4, isOwnBrand: true },
      ],
      providerRows: [],
    } as unknown as CompetitorComparisonData;
    await render({ full: true, competitors });
    const line = container.querySelector('[data-slot="since-line"]')!;
    expect(line.textContent).toContain('Visibility 27.4/100 about the same');
    expect(line.textContent).toContain('#2 of 2');
    expect(line.textContent).toContain('Gained most on: Google AI Mode 31.3/100, up from 29.8');
    expect(line.querySelector('.sr-only')).toBeNull();
    expect(line.textContent).not.toContain('Since yesterday');
    expect(askWhy()).toBeDefined();
    expect(copy()).not.toBeNull();
    // As Mentions' headline: what moved over the range and Copy, and Ask why
    // on the right, after both rows (owner, 6 Dec 2026).
    const text = line.querySelector('[data-slot="since-text"]')!;
    const actions = line.querySelector('[data-slot="since-actions"]')!;
    expect(text.contains(actions)).toBe(true);
    expect(actions.contains(copy())).toBe(true);
    expect(actions.contains(askWhy()!)).toBe(false);
    expect(line.lastElementChild!.contains(askWhy()!)).toBe(true);
  });
});
