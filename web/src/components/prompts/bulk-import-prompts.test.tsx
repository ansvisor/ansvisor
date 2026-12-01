import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Topic } from '@/types';

/**
 * Add prompt → Bulk import: prompts come from a file or from the paste box,
 * one per line, and the batch takes the topic picked above them (none by
 * default), through the same import action and limits as a file.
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

let container: HTMLDivElement;
let root: Root;
const onImported = vi.fn();

async function render() {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BulkImportPrompts
          brandId="b1"
          existingTexts={['Already tracked?']}
          topics={TOPICS}
          defaults={{ platforms: ['chatgpt-web'], models: [] }}
          defaultRegion="US"
          quota={null}
          limitActions={null}
          onImported={onImported}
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
    expect(container.textContent).toContain('Up to 1,000 lines');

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

  it('reads at most 1,000 pasted lines and says how many were left out', async () => {
    await render();
    await paste(Array.from({ length: 1003 }, (_, i) => `Prompt number ${i}`).join('\n'));
    expect(container.textContent).toContain(
      'Only the first 1,000 lines were read; 3 more were left out.',
    );
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1000);
    expect(button('Import 1,000 prompts')).toBeDefined();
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
});
