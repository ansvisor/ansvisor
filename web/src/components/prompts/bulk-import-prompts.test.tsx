import { act, type ComponentProps } from 'react';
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
const { analyzeNewPrompts } = vi.hoisted(() => ({ analyzeNewPrompts: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ analyzeNewPrompts }));
const { addCompetitors, getCompetitors } = vi.hoisted(() => ({
  addCompetitors: vi.fn(),
  getCompetitors: vi.fn(),
}));
const { noteTransfer } = vi.hoisted(() => ({ noteTransfer: vi.fn() }));
vi.mock('@/lib/activity-log/note-transfer', () => ({ noteTransfer }));
vi.mock('@/lib/actions/competitor', () => ({ addCompetitors, getCompetitors }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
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

async function render(props: Partial<ComponentProps<typeof BulkImportPrompts>> = {}) {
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
          {...props}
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
  getCompetitors.mockResolvedValue([]);
  addCompetitors.mockImplementation(async (_brand: string, items: unknown[]) => ({
    ok: true,
    added: items,
    skipped: [],
  }));
  importPrompts.mockResolvedValue({ importedIdx: [0, 1], promptIds: ['p1', 'p2'] });
  analyzeNewPrompts.mockResolvedValue({ started: true });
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
      expect.stringContaining('Best espresso beans?New'),
      expect.stringContaining('Already tracked?Duplicate'),
      expect.stringContaining('Best green tea?New'),
    ]);
    expect(container.textContent).toContain('2 prompts will be saved.');
  });

  it('imports pasted prompts with no topic by default, through the same action', async () => {
    await render();
    expect(container.querySelector('[aria-label="Topic"]')?.textContent).toContain('No topic');
    await paste('Best espresso beans?\nBest green tea?');
    await act(async () => button('Track now')!.click());
    expect(importPrompts).toHaveBeenCalledWith(
      'b1',
      [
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
      ],
      'import',
      { start: true },
    );
    expect(onImported).toHaveBeenCalled();
    expect(container.textContent).toContain('Import finished');
    await act(async () => button('Done')!.click());
    expect(onDone).toHaveBeenCalled();
  });

  it('leaves the first answers to the next daily run on Just add', async () => {
    await render();
    await paste('Best espresso beans?');
    await act(async () => button('Just add')!.click());
    expect(importPrompts.mock.calls[0][3]).toEqual({ start: false });
    expect(analyzeNewPrompts).not.toHaveBeenCalled();
    expect(container.textContent).toContain(messages.prompts.bulkImport.nextRun);
  });

  it('gives every prompt of the batch the topic picked', async () => {
    await render();
    await pickTopic('Tea');
    expect(container.querySelector('[aria-label="Topic"]')?.textContent).toContain('Tea');
    await paste('Best green tea?\nBest oolong?');
    await act(async () => button('Track now')!.click());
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
    expect(container.textContent).toContain('10,000 prompts will be saved.');
  });

  it('sends a long list in chunks of 500 and sums them up when it is done', async () => {
    importPrompts.mockImplementation(async (_brand: string, rows: { idx: number }[]) => {
      const idx = rows.map((r) => r.idx);
      // The last chunk: two the server found tracked already, one waiting.
      if (idx[0] === 1000) {
        return {
          importedIdx: idx.slice(2),
          promptIds: idx.slice(2).map((i) => `p${i}`),
          waitingIdx: [idx[idx.length - 1]],
          duplicates: 2,
          analysisStarted: false,
        };
      }
      return { importedIdx: idx, promptIds: idx.map((i) => `p${i}`), analysisStarted: false };
    });
    await render();
    await paste(
      [
        ...Array.from({ length: 1_200 }, (_, i) => `Prompt number ${i}`),
        'Already tracked?',
        '',
      ].join('\n'),
    );
    await act(async () => button('Track now')!.click());

    expect(importPrompts.mock.calls.map((call) => (call[1] as unknown[]).length)).toEqual([
      500, 500, 200,
    ]);
    // Saved in parts, asked in one run once all are in, the waiting one left out.
    expect(importPrompts.mock.calls.every((call) => call[3].start === false)).toBe(true);
    expect(analyzeNewPrompts).toHaveBeenCalledTimes(1);
    expect(analyzeNewPrompts.mock.calls[0][1]).toHaveLength(1_197);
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
    await act(async () => button('Track now')!.click());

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
    await act(async () => button('Track now')!.click());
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
    expect(container.textContent).toContain('3 prompts will be saved.');

    // Skip the first near-duplicate, then undo via Add anyway.
    await act(async () => button('Skip')!.click());
    expect(container.textContent).toContain('2 prompts will be saved.');
    expect(container.textContent).toContain('Skipped');

    await act(async () => button('Add anyway')!.click());
    expect(container.textContent).toContain('3 prompts will be saved.');

    // Skip again and import only the remaining two prompts.
    await act(async () => button('Skip')!.click());
    await act(async () => button('Track now')!.click());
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
    expect(container.textContent).toContain('501 prompts will be saved.');

    await act(async () => button('Skip all similar')!.click());
    expect(container.textContent).toContain('500 prompts will be saved.');
    await act(async () => button('Add all similar')!.click());
    expect(container.textContent).toContain('501 prompts will be saved.');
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
    expect(button('Track now')!.disabled).toBe(true);
    expect(container.textContent).toContain('Pick at least one platform to track on.');

    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Add ChatGPT"]')!.click(),
    );
    await act(async () => button('Track now')!.click());
    expect(importPrompts.mock.calls[0][1][0]).toMatchObject({
      platforms: ['chatgpt-web'],
      models: [],
    });
  });
});

/** #3841: any AI visibility tool's file, by its columns. */
describe('BulkImportPrompts: coming from another tool', () => {
  const OTTERLY = [
    'Prompt\tCountry\tTags\tIntent Volume\tTotal Citations',
    'Best chai?\tUS\tchai\t90\t4',
    'Best chai?\tTurkey\tchai\t90\t2',
    'Best matcha?\t\t\t40\t1',
  ].join('\n');
  const UNKNOWN = [
    'Soru\tCompetitor\tCompetitor website\tScore',
    'Best chai?\tRival\trival.com\t12',
    'Best matcha?\tOther\tother.com\t40',
  ].join('\n');
  const quota = { maxPrompts: 10, used: 8, planName: 'Growth', planId: 'growth' };
  const matchPanel = () => container.querySelector('[data-slot="import-match"]');

  it("knows the picked tool's file, joins a prompt's countries and says past scores stay out", async () => {
    await render({ initialTool: 'otterly' });
    await paste(OTTERLY);
    expect(matchPanel()).toBeNull();
    expect(container.textContent).toContain("Otterly's file, columns matched.");
    expect(container.textContent).toContain("Past scores aren't brought.");
    expect(container.textContent).toContain('1 repeated row was joined');
    await act(async () => button('Track now')!.click());
    const rows = importPrompts.mock.calls[0][1] as { text: string; regions: string[] }[];
    expect(rows.map((r) => [r.text, r.regions])).toEqual([
      ['Best chai?', ['US', 'TR']],
      ['Best matcha?', ['US']],
    ]);
  });

  it('counts a prompt once per country against the plan, and filters by status', async () => {
    await render({ initialTool: 'otterly', quota: { ...quota, used: 8 } });
    await paste(OTTERLY);
    // Two places are free: the first prompt's two countries take both.
    expect(container.textContent).toContain('2 prompts will be saved: 1 tracked, 1 waiting.');
    await act(async () => button('Over the limit 1')!.click());
    const rows = [...container.querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(rows).toEqual([expect.stringContaining('Best matcha?')]);
  });

  it('asks which column holds the prompts when no name says so', async () => {
    await render({ initialTool: 'semrush' });
    await paste('Soru\tScore\nBest chai?\t12');
    expect(matchPanel()).not.toBeNull();
    expect(container.textContent).toContain('Pick the column that holds your prompts');
    expect(button('Import')).toBeUndefined();

    const trigger = container.querySelector<HTMLElement>('[aria-label="What Soru holds"]')!;
    await act(async () => trigger.click());
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (el) => el.textContent === 'Prompt',
    )!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => option.click());
    await act(async () => button('Track now')!.click());
    expect(importPrompts.mock.calls[0][1]).toMatchObject([{ text: 'Best chai?' }]);
  });

  it('adds the ticked competitors after the prompts, not the ones tracked already', async () => {
    getCompetitors.mockResolvedValue([{ name: 'Rival', domain: 'rival.com' }]);
    await render({ initialTool: 'semrush' });
    await paste(UNKNOWN.replace('Soru', 'Prompt'));
    await act(async () => {});
    expect(container.textContent).toContain('Already tracked');
    expect(container.textContent).toContain('1 competitor will be added.');
    await act(async () => button('Track now')!.click());
    expect(addCompetitors).toHaveBeenCalledWith('b1', [{ name: 'Other', domain: 'other.com' }]);
    expect(container.textContent).toContain('Competitors added1');
    await act(async () => button('Upload another')!.click());
    expect(pasteBox().value).toBe('');
  });

  it('still asks for the prompts when only the competitors were matched', async () => {
    await render({ initialTool: 'semrush' });
    await paste('Soru\tTopic\tCompetitor\nBest chai?\tTea\tRival');
    expect(container.textContent).toContain('Pick the column that holds your prompts');
    expect(container.textContent).toContain('1 competitor will be added.');
  });

  it('adds no competitor when the prompts stopped half-way', async () => {
    importPrompts.mockResolvedValue({ error: 'Something broke.' });
    await render({ initialTool: 'semrush' });
    await paste(UNKNOWN.replace('Soru', 'Prompt'));
    await act(async () => button('Track now')!.click());
    expect(addCompetitors).not.toHaveBeenCalled();
  });

  it('brings a file of competitors alone', async () => {
    await render({ initialTool: 'semrush' });
    await paste('Brand\tDomain\nRival\trival.com');
    await act(async () => button('Import')!.click());
    expect(importPrompts).not.toHaveBeenCalled();
    expect(addCompetitors).toHaveBeenCalledWith('b1', [{ name: 'Rival', domain: 'rival.com' }]);
    // In the activity log as an import: how many, never which (#3891).
    expect(noteTransfer).toHaveBeenCalledWith({
      direction: 'import',
      brandId: 'b1',
      kind: 'competitors',
      rows: 1,
    });
  });

  it('hands the rows to setup without saving any', async () => {
    const onCollect = vi.fn();
    await render({ initialTool: 'otterly', onCollect, platformChoices: [] });
    expect(container.textContent).not.toContain('Track on');
    await paste(OTTERLY);
    await act(async () => button('Add')!.click());
    expect(onCollect).toHaveBeenCalledWith({
      prompts: [
        { text: 'Best chai?', topic: null, tags: ['chai'], regions: ['US', 'TR'] },
        { text: 'Best matcha?', topic: null, tags: [], regions: [] },
      ],
      competitors: [],
    });
    expect(importPrompts).not.toHaveBeenCalled();
  });
});
