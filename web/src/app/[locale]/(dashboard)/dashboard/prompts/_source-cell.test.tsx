import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { PROMPT_ORIGIN_IDS, type PromptOrigin } from '@/lib/prompt-origin';
import { SourceCell } from './_source-cell';
import { SourceFilter } from './_source-filter';

/** Tracked Prompts' Source cell and its filter's menu (owner, 2026-12-28). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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

const render = (node: React.ReactNode) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    ),
  );
const lines = async (origin: PromptOrigin | undefined, loading = false) => {
  await render(<SourceCell origin={origin} loading={loading} />);
  return [...container.querySelectorAll('[title]')].map((el) => el.textContent);
};

describe('SourceCell', () => {
  it('names every source from the messages', async () => {
    for (const source of PROMPT_ORIGIN_IDS) {
      const [name] = await lines({ source });
      expect(name).toBeTruthy();
      expect(name).not.toContain('prompts.');
      expect(container.querySelector('svg')).not.toBeNull();
    }
  });

  it('says what the prompt came from under it', async () => {
    expect(await lines({ source: 'catalog', detail: 'Boots', kind: 'category' })).toEqual([
      'Product catalog',
      'Category: Boots',
    ]);
    expect(await lines({ source: 'catalog', detail: 'Trail X', kind: 'product' })).toEqual([
      'Product catalog',
      'Product: Trail X',
    ]);
    expect(await lines({ source: 'chatgpt', count: 1 })).toEqual([
      messages.prompts.suggestions.chatGptFollowUp.filter,
      'Suggested after 1 answer',
    ]);
    expect(await lines({ source: 'manual' })).toEqual(['Added by hand']);
  });

  it('waits with dots, and shows a dash when there is nothing to say', async () => {
    await lines(undefined, true);
    expect(container.textContent).toBe('…');
    await lines(undefined);
    expect(container.textContent).toBe('—');
  });
});

describe('SourceFilter', () => {
  const open = async (counts: Parameters<typeof SourceFilter>[0]['counts'], loading = false) => {
    const onOpen = vi.fn();
    await render(
      <SourceFilter
        value={null}
        counts={counts}
        loading={loading}
        onOpen={onOpen}
        onChange={vi.fn()}
      />,
    );
    await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
    expect(onOpen).toHaveBeenCalled();
    return [...document.querySelectorAll('[role="option"]')].map((el) => el.textContent);
  };

  it('lists the sources the brand has, with their counts', async () => {
    expect(await open({ gsc: 1200, manual: 0 })).toEqual([
      'All sources',
      'Added by hand0',
      'Google Search Console1,200',
    ]);
  });

  it('says it is reading them, or that it can’t', async () => {
    expect(await open(null, true)).toEqual(['All sources']);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Reading the sources…');
  });
});
