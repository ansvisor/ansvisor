import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { VisibilityRateTrendData } from '@/lib/actions/tracking';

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

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SummaryLine
          trend={trend}
          competitors={null}
          comparison={null}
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
      'Why did our visibility change? 27.4 visibility +0.1 · Up most: Google AI Mode +1.5 · ' +
        'Down most: Gemini −1.4',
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
      '27.4 visibility +0.1 · Up most: Google AI Mode +1.5 · Down most: Gemini −1.4',
    );
    expect(toast.success).toHaveBeenCalledWith('Summary copied');
  });
});
