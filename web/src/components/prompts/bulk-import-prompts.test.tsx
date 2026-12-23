import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Topic } from '@/types';

/**
 * Add prompt → Bulk import: prompts come from a file or from the paste box,
 * one per line, and the batch takes the topic picked above them (none by
 * default) unless a row names its own, through the same import action and
 * limits as a file. A long list goes in chunks of 500 (scale plan PR 10) and
 * ends on a summary: added, waiting, duplicates and errors skipped.
 */

const { importPrompts } = vi.hoisted(() => ({ importPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => ({ importPrompts }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

const { BulkImportPrompts } = await import('./bulk-import-prompts');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const topic = (id: string, name: string): Topic => ({
  id,
  brandId: 'b1',
  name,
  isActive: true,
  createdAt: '2026-09-01T00:00:00.000Z',
});
const TOPICS = [topic('t1', 'Coffee'), topic('t2', 'Tea')];
let PLATFORMS = [{ id: 'chatgpt-web', label: 'ChatGPT' }];

let container: HTMLDivElement;
let root: Root;
const onImported = vi.fn();
const onDone = vi.fn();

async function render() {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BulkImportPrompts
          brandId="b1"
          existingTexts={['Already tracked?']}
          topics={TOPICS}
          platformChoices={PLATFORMS}
          modelChoices={[]}
          defaultRegion="US"
          quota={null}
          limitActions={null}
          onImported={onImported}
          onDone={onDone}
        />
      </NextIntlClientProvider>,
    ),
  );
}

const pasteBox = () => container.querySelector<HTMLTextAreaElement>('textarea')!;
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  );

async function paste(text: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(pasteBox(), text);
    pasteBox().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function pickTopic(name: string) {
  const trigger = container.querySelector<HTMLElement>('[aria-label="Topic"]')!;
  await act(async () => trigger.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (el) => el.textContent === name,
  )!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => option.click());
}

beforeEach(() => {
  vi.clearAllMocks();
  PLATFORMS = [{ id: 'chatgpt-web', label: 'ChatGPT' }];
  importPrompts.mockResolvedValue({ importedIdx: [0, 1], promptIds: ['p1', 'p2'] });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('BulkImportPrompts', () => {
  it('previews pasted prompts, one per line, beside the file drop', async () => {
    await render();
    expect(container.textContent).toContain('Drop an .xlsx or .csv file, or click to browse');
    expect(pasteBox().placeholder).toBe('One prompt per line');
    expect(container.textContent).toContain('Up to 10,000 lines');

    await paste('Best espresso beans?\n\nAlready tracked?\n  Best green tea?  \n');
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringContaining('Best espresso beans?Valid'),
      expect.stringContaining('Already tracked?Duplicate'),
      expect.stringContaining('Best green tea?Valid'),
    ]);
    expect(button('Import 2 prompts')).toBeDefined();
  });

  it('imports pasted prompts with no topic by default, through the same action', async () => {
    await render();
    expect(container.querySelector('[aria-label="Topic"]')?.textContent).toContain('No topic');
    await paste('Best espresso beans?\nBest green tea?');
    await act(async () => button('Import 2 prompts')!.click());
    expect(importPrompts).toHaveBeenCalledWith('b1', [
      {
        idx: 0,
        text: 'Best espresso beans?',
        topic: null,
        platforms: ['chatgpt-web'],
        models: [],
        regions: ['US'],
      },
      {
        idx: 1,
        text: 'Best green tea?',
        topic: null,
        platforms: ['chatgpt-web'],
        models: [],
        regions: ['US'],
      },
    ]);
    expect(onImported).toHaveBeenCalled();
    expect(container.textContent).toContain('Import finished');
    await act(async () => button('Done')!.click());
    expect(onDone).toHaveBeenCalled();
  });

  it('gives every prompt of the batch the topic picked', async () => {
    await render();
    await pickTopic('Tea');
    expect(container.querySelector('[aria-label="Topic"]')?.textContent).toContain('Tea');
    await paste('Best green tea?\nBest oolong?');
    await act(async () => button('Import 2 prompts')!.click());
    const rows = importPrompts.mock.calls[0][1] as { topic: string; topicId: string }[];
    expect(rows.map((r) => [r.topic, r.topicId])).toEqual([
      ['Tea', 't2'],
      ['Tea', 't2'],
    ]);
  });

  it('reads at most 10,000 pasted lines, says how many were left out, and shows the first 500', async () => {
    await render();
    await paste(Array.from({ length: 10_003 }, (_, i) => `Prompt number ${i}`).join('\n'));
    expect(container.textContent).toContain(
      'Only the first 10,000 lines were read; 3 more were left out.',
    );
    expect(container.querySelectorAll('tbody tr')).toHaveLength(500);
    expect(container.textContent).toContain('Showing the first 500 of 10,000 rows.');
    expect(button('Import 10,000 prompts')).toBeDefined();
  });

  it('sends a long list in chunks of 500 and sums them up when it is done', async () => {
    importPrompts.mockImplementation(async (_brand: string, rows: { idx: number }[]) => {
      const idx = rows.map((r) => r.idx);
      // The last chunk: two the server found tracked already, one waiting.
      if (idx[0] === 1000) {
        return {
          importedIdx: idx.slice(2),
          promptIds: [],
          waitingIdx: [idx[idx.length - 1]],
          duplicates: 2,
          analysisStarted: false,
        };
      }
      return { importedIdx: idx, promptIds: [], analysisStarted: true };
    });
    await render();
    await paste(
      [
        ...Array.from({ length: 1_200 }, (_, i) => `Prompt number ${i}`),
        'Already tracked?',
        '',
      ].join('\n'),
    );
    await act(async () => button('Import 1,200 prompts')!.click());

    expect(importPrompts.mock.calls.map((call) => (call[1] as unknown[]).length)).toEqual([
      500, 500, 200,
    ]);
    const summary = container.querySelector('[data-testid="bulk-import-summary"]')!;
    const line = (label: string) =>
      [...summary.querySelectorAll('li')].find((li) => li.textContent?.startsWith(label))
        ?.textContent;
    expect(line('Added and tracked')).toBe('Added and tracked1,197');
    expect(line('Saved, waiting for a spot')).toBe('Saved, waiting for a spot1');
    expect(line('Skipped: already tracked or repeated')).toBe(
      'Skipped: already tracked or repeated3',
    );
    expect(onImported).toHaveBeenCalledTimes(1);
  });

  it('stops at a chunk that fails and says the ones before it were saved', async () => {
    importPrompts
      .mockResolvedValueOnce({
        importedIdx: Array.from({ length: 500 }, (_, i) => i),
        promptIds: [],
        analysisStarted: false,
      })
      .mockResolvedValueOnce({ error: 'Something broke.' });
    await render();
    await paste(Array.from({ length: 1_500 }, (_, i) => `Prompt number ${i}`).join('\n'));
    await act(async () => button('Import 1,500 prompts')!.click());

    expect(importPrompts).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Import stopped');
    expect(container.textContent).toContain('Import the same file again to add the rest');
    expect(container.textContent).toContain('Added and tracked500');
    expect(onImported).toHaveBeenCalled();
  });

  it('gives a row its own topic and tags from the file, the batch topic otherwise', async () => {
    await render();
    await pickTopic('Tea');
    await paste('Prompt\tTopic\tTags\nBest chai?\tSpiced\tchai, india\nBest oolong?\t\t');
    expect(container.textContent).toContain('Spiced · chai, india');
    await act(async () => button('Import 2 prompts')!.click());
    const rows = importPrompts.mock.calls[0][1] as {
      topic: string;
      topicId?: string;
      tags?: string[];
    }[];
    expect(rows.map((r) => [r.topic, r.topicId, r.tags])).toEqual([
      ['Spiced', undefined, ['chai', 'india']],
      ['Tea', 't2', undefined],
    ]);
  });

  it('keeps the file path: a chosen file replaces the pasted prompts', async () => {
    await render();
    await paste('Best espresso beans?');
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const csv = 'Prompt\nBest chai?\nBest matcha?\n';
    const file = new File([csv], 'prompts.csv', { type: 'text/csv' });
    // jsdom's File has no text().
    Object.defineProperty(file, 'text', { value: async () => csv });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => {});
    expect(pasteBox().value).toBe('');
    expect(container.textContent).toContain('prompts.csv');
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringContaining('Best chai?'),
      expect.stringContaining('Best matcha?'),
    ]);
  });

  it('warns on near-duplicates non-blockingly and lets the user skip or add anyway', async () => {
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <BulkImportPrompts
            brandId="b1"
            existingTexts={['best running shoes for women']}
            topics={TOPICS}
            platformChoices={PLATFORMS}
            modelChoices={[]}
            defaultRegion="US"
            quota={null}
            limitActions={null}
            onImported={onImported}
            onDone={onDone}
          />
        </NextIntlClientProvider>,
      ),
    );
    await paste("Best women's running shoes?\nTop yoga mat brands\nTop yoga mat brand?");

    expect(container.textContent).toContain('Looks like: "best running shoes for women"');
    expect(container.textContent).toContain('Looks like: "Top yoga mat brands"');
    expect(button('Import 3 prompts')).toBeDefined();

    // Skip the first near-duplicate, then undo via Add anyway.
    await act(async () => button('Skip')!.click());
    expect(button('Import 2 prompts')).toBeDefined();
    expect(container.textContent).toContain('Skipped');

    await act(async () => button('Add anyway')!.click());
    expect(button('Import 3 prompts')).toBeDefined();

    // Skip again and import only the remaining two prompts.
    await act(async () => button('Skip')!.click());
    await act(async () => button('Import 2 prompts')!.click());
    const sent = importPrompts.mock.calls[0][1] as { text: string }[];
    expect(sent.map((r) => r.text)).toEqual(['Top yoga mat brands', 'Top yoga mat brand?']);
  });

  it('skips every similar row at once, also past the preview', async () => {
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <BulkImportPrompts
            brandId="b1"
            existingTexts={['best running shoes for women']}
            topics={TOPICS}
            platformChoices={PLATFORMS}
            modelChoices={[]}
            defaultRegion="US"
            quota={null}
            limitActions={null}
            onImported={onImported}
            onDone={onDone}
          />
        </NextIntlClientProvider>,
      ),
    );
    // 500 distinct rows fill the preview; the similar one is row 501.
    const filler = Array.from({ length: 500 }, (_, i) => `Question number ${i} about topic ${i}`);
    await paste([...filler, "Best women's running shoes?"].join('\n'));
    expect(container.textContent).not.toContain('Looks like: "best running shoes for women"');
    expect(button('Import 501 prompts')).toBeDefined();

    await act(async () => button('Skip all similar')!.click());
    expect(button('Import 500 prompts')).toBeDefined();
    await act(async () => button('Add all similar')!.click());
    expect(button('Import 501 prompts')).toBeDefined();
  });
});

describe('BulkImportPrompts: the platforms, shown before importing (owner, 23 Dec 2026)', () => {
  it('starts with every platform picked, imports on the ones left, and needs one', async () => {
    PLATFORMS = [
      { id: 'chatgpt-web', label: 'ChatGPT' },
      { id: 'google-aimode', label: 'Google AI Mode' },
    ];
    await render();
    await paste('Best espresso beans?\nBest green tea?');
    const remove = (name: string) =>
      container.querySelector<HTMLButtonElement>(`[aria-label="Remove ${name}"]`);
    expect(remove('ChatGPT')).not.toBeNull();
    expect(remove('Google AI Mode')).not.toBeNull();

    await act(async () => remove('Google AI Mode')!.click());
    expect(container.querySelector('[aria-label="Add Google AI Mode"]')).not.toBeNull();
    await act(async () => remove('ChatGPT')!.click());
    expect(button('Import 2 prompts')!.disabled).toBe(true);
    expect(container.textContent).toContain('Pick at least one platform to track on.');

    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Add ChatGPT"]')!.click(),
    );
    await act(async () => button('Import 2 prompts')!.click());
    expect(importPrompts.mock.calls[0][1][0]).toMatchObject({
      platforms: ['chatgpt-web'],
      models: [],
    });
  });
});
