import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';

/** Fill your prompt quota (00785): split, own list, writing, review, tracked. */

const fills = vi.hoisted(() => ({
  getPromptFill: vi.fn(),
  getPromptFillReview: vi.fn(),
  getPromptFillSplit: vi.fn(),
  startPromptFill: vi.fn(),
  finishPromptFill: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/actions/prompt-fill', () => fills);
const { trackAllSuggestions, askPlatforms, toast } = vi.hoisted(() => ({
  trackAllSuggestions: vi.fn(),
  askPlatforms: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/lib/actions/prompt-suggestions', () => ({ trackAllSuggestions }));
vi.mock('@/components/prompts/platform-confirm', () => ({
  usePlatformConfirm: () => ({ askPlatforms }),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));

import { FillPromptsDialog, promptLines } from './fill-prompts-dialog';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root;
let container: HTMLDivElement;
const onOpenChange = vi.fn();
const onChanged = vi.fn();
const q = <T extends Element = HTMLElement>(s: string) => document.body.querySelector<T>(s);
const dialog = () => q('[data-slot="fill-prompts"]')!;
const button = (name: string) =>
  [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  )!;
const click = (el: HTMLElement) => act(async () => el.click());
const count = (source: string) => q(`[data-source="${source}"] [data-count]`)?.textContent;
const render = () =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FillPromptsDialog brandId="b1" open onOpenChange={onOpenChange} onChanged={onChanged} />
      </NextIntlClientProvider>,
    ),
  );

const share = (source: string, n: number, state = 'ready', most: number | null = null) => ({
  source,
  count: n,
  state,
  most,
});
const SPLIT = {
  total: 100,
  sources: [
    share('keywords', 50),
    share('own', 20),
    share('gsc', 0, 'closed', 0),
    share('fanout', 30, 'tomorrow'),
  ],
};
const suggestion = (id: string, text: string) => ({
  id,
  suggestedText: text,
  source: 'llm',
  sourceData: null,
  topicName: 'Shoes',
  funnelStage: 'choose',
});
const part = (source: string, state: string, ids: string[] = [], want = ids.length) => ({
  source,
  state,
  ids,
  want,
});
const REVIEW = {
  fill: {
    runId: 'r1',
    status: 'ready',
    parts: [
      part('keywords', 'ready', ['s1', 's2']),
      part('own', 'ready', ['s3']),
      part('fanout', 'tomorrow', [], 30),
    ],
  },
  suggestions: [
    suggestion('s1', 'best running shoes'),
    suggestion('s2', 'running shoes under $100'),
    suggestion('s3', 'which running shoes last longest'),
  ],
  free: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  fills.getPromptFill.mockResolvedValue(null);
  fills.getPromptFillSplit.mockResolvedValue({ ok: true, split: SPLIT, free: 100 });
  fills.getPromptFillReview.mockResolvedValue(REVIEW);
  fills.startPromptFill.mockResolvedValue({ ok: true });
  askPlatforms.mockResolvedValue({ platforms: ['chatgpt-web'], models: [] });
  trackAllSuggestions.mockImplementation(async (ids: string[]) => ({
    trackedIds: ids,
    skippedIds: [],
  }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('FillPromptsDialog', () => {
  it('splits the free slots, takes an own list and has it written', async () => {
    await render();
    expect(dialog().textContent).toContain('Fill your 100 free slots');
    expect(q('[data-source="gsc"]')?.textContent).toContain('Not connected');
    expect(q('[data-source="fanout"]')?.textContent).toContain('Tomorrow');
    await click(button('More from Your own list'));
    expect([count('keywords'), count('own'), count('fanout')]).toEqual(['45', '25', '30']);
    await click(button('Back to our split'));
    expect(count('own')).toBe('20');

    await click(button('Next'));
    expect(dialog().getAttribute('data-step')).toBe('own');
    await act(async () => {
      const box = q<HTMLTextAreaElement>('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'best shoes\n\nBest shoes\nwide shoes',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(q('[data-own-count]')?.textContent).toBe('2 prompts');
    await click(button('Next'));
    expect(fills.startPromptFill).toHaveBeenCalledWith('b1', {
      mix: { keywords: 68, own: 2, gsc: 0, fanout: 30 },
      own: ['best shoes', 'wide shoes'],
      later: ['fanout'],
    });
    expect(dialog().getAttribute('data-step')).toBe('writing');
    expect(q('[data-part="tomorrow"]')?.textContent).toContain('Tomorrow');
  });

  it('says so when more slots are free than one list fills', async () => {
    const line = 'You have 843 free slots, and one list fills up to 100.';
    await render();
    expect(dialog().textContent).not.toContain('one list fills');
    act(() => root.unmount());
    root = createRoot(container);
    fills.getPromptFillSplit.mockResolvedValue({ ok: true, split: SPLIT, free: 843 });
    await render();
    expect(dialog().textContent).toContain(line);
  });

  it('gives the slots of a skipped own list to keywords', async () => {
    await render();
    await click(button('Next'));
    await click(button('Skip'));
    expect(fills.startPromptFill).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ mix: { keywords: 70, own: 0, gsc: 0, fanout: 30 }, own: [] }),
    );
  });

  it('says why when the month’s writing is used up', async () => {
    fills.startPromptFill.mockResolvedValue({ ok: false, failure: 'writing_limit' });
    await render();
    await click(button('Next'));
    await click(button('Skip'));
    expect(toast.error).toHaveBeenCalledWith(
      'Your plan’s monthly limit for writing prompts is reached.',
    );
    expect(dialog().getAttribute('data-step')).toBe('own');
  });

  it('opens on a list being written, and on its review once it is there', async () => {
    vi.useFakeTimers();
    fills.getPromptFill.mockResolvedValueOnce({
      runId: 'r1',
      status: 'writing',
      parts: [part('keywords', 'writing', ['s1'], 50)],
    });
    fills.getPromptFill.mockResolvedValue(REVIEW.fill);
    await render();
    expect(q('[data-part="writing"]')?.textContent).toContain('1 of 50');
    await act(async () => vi.advanceTimersByTimeAsync(4000));
    expect(dialog().getAttribute('data-step')).toBe('review');
  });

  it('ticks no more than the free slots, and tracks only the ticked ones', async () => {
    fills.getPromptFill.mockResolvedValue(REVIEW.fill);
    await render();
    expect(dialog().textContent).toContain('Review 3 prompts');
    expect(dialog().textContent).toContain('30 more prompts come after the next daily run.');
    const boxes = () => [...document.body.querySelectorAll('[role="checkbox"]')] as HTMLElement[];
    expect(boxes().map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false']);
    await click(boxes()[0]);
    await click(button('Track 1'));
    expect(askPlatforms).toHaveBeenCalledWith(1);
    expect(trackAllSuggestions).toHaveBeenCalledWith(['s2'], {
      platforms: ['chatgpt-web'],
      models: [],
      start: true,
    });
    expect(fills.finishPromptFill).toHaveBeenCalledWith('b1', 'r1');
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onChanged).toHaveBeenCalled();
  });

  it('tracks nothing when the platforms are cancelled or the tracking fails', async () => {
    fills.getPromptFill.mockResolvedValue(REVIEW.fill);
    askPlatforms.mockResolvedValueOnce(null);
    await render();
    await click(button('Track 2'));
    expect(trackAllSuggestions).not.toHaveBeenCalled();
    trackAllSuggestions.mockResolvedValue({ trackedIds: [], skippedIds: [], error: 'no' });
    await click(button('Track 2'));
    expect(toast.error).toHaveBeenCalled();
    expect(fills.finishPromptFill).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('shows one source’s prompts, and offers a new split', async () => {
    fills.getPromptFill.mockResolvedValue(REVIEW.fill);
    await render();
    await click(button('Your own list1'));
    expect(document.body.querySelectorAll('[data-suggestion]')).toHaveLength(1);
    await click(button('New split'));
    expect(dialog().getAttribute('data-step')).toBe('split');
  });

  it('says when no slot is free, and offers another try when it can’t be read', async () => {
    fills.getPromptFillSplit.mockResolvedValueOnce({ ok: false });
    await render();
    expect(dialog().getAttribute('data-step')).toBe('failed');
    fills.getPromptFillSplit.mockResolvedValue({
      ok: true,
      split: { total: 0, sources: [] },
      free: 0,
    });
    await click(button('Try again'));
    expect(dialog().textContent).toContain('No free slots');
  });
});

describe('promptLines', () => {
  it('reads the Prompt column of a file, each prompt once', () => {
    expect(
      promptLines([
        ['Topic', 'Prompt'],
        ['Shoes', ' best shoes '],
        ['Shoes', 'Best shoes'],
        ['Shoes', ''],
      ]),
    ).toEqual(['best shoes']);
  });
});
