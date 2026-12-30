import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { PromptLibrary } from '@/lib/prompt-library/library';
import type { Topic } from '@/types';

/**
 * Add prompt → From the library (#3532): pick an industry, preview its
 * prompts with {brand} and {category} filled in, tick some and add them
 * through the same import action as Bulk import, so the plan's limit and the
 * duplicate check hold. A prompt the brand already tracks, or one that needs
 * a category nobody typed, can't be picked.
 */

const LIBRARY: PromptLibrary = {
  sets: [
    {
      id: 'saas',
      industry: 'SaaS',
      language: 'en',
      categoryExample: 'project management software',
      prompts: [
        { text: 'What is {category}?', stage: 'learn', topic: 'Getting started' },
        { text: 'What are the best alternatives to {brand}?', stage: 'compare', topic: null },
        { text: 'Is {brand} worth the price?', stage: 'choose', topic: 'Pricing' },
        { text: 'What is the best {category} for agencies?', stage: 'choose', topic: 'Pricing' },
      ],
    },
    {
      id: 'travel',
      industry: 'Travel',
      language: 'en',
      categoryExample: null,
      prompts: [{ text: 'Is travel insurance worth it?', stage: 'learn', topic: null }],
    },
  ],
};

const { importPrompts, toast } = vi.hoisted(() => ({
  importPrompts: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));
vi.mock('@/lib/actions/prompt', () => ({ importPrompts }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/prompt-library/library', async (original) => ({
  ...(await original<typeof import('@/lib/prompt-library/library')>()),
  loadPromptLibrary: async () => LIBRARY,
}));

const { LibraryImportPrompts } = await import('./library-import-prompts');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const topic = (id: string, name: string): Topic => ({
  id,
  brandId: 'b1',
  name,
  isActive: true,
  createdAt: '2026-09-01T00:00:00.000Z',
});
const TOPICS = [topic('t1', 'Project tools')];

let container: HTMLDivElement;
let root: Root;
const onImported = vi.fn();
const onDone = vi.fn();

async function render(
  props: Partial<React.ComponentProps<typeof LibraryImportPrompts>> = {},
): Promise<void> {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <LibraryImportPrompts
          brandId="b1"
          brandName="Acme"
          existingTexts={['is acme worth the price?']}
          topics={TOPICS}
          platformChoices={[
            { id: 'chatgpt-web', label: 'ChatGPT' },
            { id: 'perplexity', label: 'Perplexity' },
          ]}
          modelChoices={[{ id: 'gpt-5', label: 'GPT-5' }]}
          defaultRegion="US"
          quota={null}
          limitActions={<span>Upgrade</span>}
          onImported={onImported}
          onDone={onDone}
          {...props}
        />
      </NextIntlClientProvider>,
    ),
  );
}

const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  );
const byLabel = (label: string) =>
  [...container.querySelectorAll<HTMLElement>('[aria-label]')].find(
    (el) => el.getAttribute('aria-label') === label,
  )!;
const promptBox = (text: string) => byLabel(`Select "${text}"`) as HTMLButtonElement;
const rows = () =>
  [...container.querySelectorAll('li')].map((li) => li.querySelector('p')!.textContent);

async function pick(label: string, name: string) {
  await act(async () => byLabel(label).click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (el) => el.textContent === name,
  )!;
  await act(async () => {
    option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => option.click());
}

async function typeCategory(text: string) {
  const input = container.querySelector<HTMLInputElement>('input[data-slot="input"]')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const click = (el: HTMLElement) => act(async () => el.click());

beforeEach(() => {
  vi.clearAllMocks();
  importPrompts.mockResolvedValue({ importedIdx: [0], promptIds: ['p1'], analysisStarted: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('LibraryImportPrompts', () => {
  it('shows nothing to add until an industry is picked', async () => {
    await render();
    expect(container.querySelectorAll('li')).toHaveLength(0);
    expect(button('Add prompts')).toBeUndefined();
    expect(container.textContent).toContain('Add your industry on GitHub');
  });

  it("previews the industry's prompts with the brand's name filled in", async () => {
    await render();
    await pick('Industry', 'SaaS');
    expect(rows()).toEqual([
      'What is {category}?',
      'What are the best alternatives to Acme?',
      'Is Acme worth the price?',
      'What is the best {category} for agencies?',
    ]);
    expect(container.textContent).toContain('4 prompts · English');
    // The category's example comes from the file.
    expect(container.querySelector<HTMLInputElement>('input[data-slot="input"]')!.placeholder).toBe(
      'For example: project management software',
    );
  });

  it('keeps a prompt that needs a category, and one already tracked, from being picked', async () => {
    await render();
    await pick('Industry', 'SaaS');
    expect(promptBox('What is {category}?').disabled).toBe(true);
    expect(promptBox('Is Acme worth the price?').disabled).toBe(true);
    expect(promptBox('What are the best alternatives to Acme?').disabled).toBe(false);
    expect(container.textContent).toContain('Needs a category');
    expect(container.textContent).toContain('Already tracked');
    expect(container.textContent).toContain('· 1 already tracked');

    await typeCategory('CRM software');
    expect(rows()[0]).toBe('What is CRM software?');
    expect(promptBox('What is CRM software?').disabled).toBe(false);
    expect(container.textContent).not.toContain('Needs a category');
  });

  it('adds the picked prompts through the import action, filled in, with their stage and topic', async () => {
    importPrompts.mockResolvedValue({
      importedIdx: [0, 1, 2],
      promptIds: ['p1', 'p2', 'p3'],
      analysisStarted: true,
    });
    await render();
    await pick('Industry', 'SaaS');
    await typeCategory('  CRM software ');
    expect(button('Track now')!.disabled).toBe(true);
    await click(byLabel('Select every prompt shown'));
    // The one already tracked stays out.
    expect(container.textContent).toContain('3 selected');
    await click(byLabel('Remove Perplexity'));
    await click(button('Track now')!);

    expect(importPrompts).toHaveBeenCalledTimes(1);
    expect(importPrompts).toHaveBeenCalledWith(
      'b1',
      [
        {
          idx: 0,
          text: 'What is CRM software?',
          topic: 'Getting started',
          platforms: ['chatgpt-web'],
          models: ['gpt-5'],
          regions: ['US'],
          funnelStage: 'learn',
        },
        {
          idx: 1,
          text: 'What are the best alternatives to Acme?',
          topic: null,
          platforms: ['chatgpt-web'],
          models: ['gpt-5'],
          regions: ['US'],
          funnelStage: 'compare',
        },
        {
          idx: 2,
          text: 'What is the best CRM software for agencies?',
          topic: 'Pricing',
          platforms: ['chatgpt-web'],
          models: ['gpt-5'],
          regions: ['US'],
          funnelStage: 'choose',
        },
      ],
      'library',
      { start: true },
    );
    expect(toast.success).toHaveBeenCalledWith('3 prompts added', {
      description: 'Analyzing them now.',
    });
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("puts the picked prompts under one of the brand's topics when it is chosen", async () => {
    await render();
    await pick('Industry', 'SaaS');
    await pick('Topic', 'Project tools');
    await click(promptBox('What are the best alternatives to Acme?'));
    await click(button('Track now')!);
    expect(importPrompts.mock.calls[0][1]).toEqual([
      expect.objectContaining({
        text: 'What are the best alternatives to Acme?',
        topic: 'Project tools',
        topicId: 't1',
      }),
    ]);
  });

  it('shows one funnel stage at a time, and Select all picks only what is shown', async () => {
    await render();
    await pick('Industry', 'SaaS');
    await typeCategory('CRM');
    await click(button('Choose')!);
    expect(rows()).toEqual(['Is Acme worth the price?', 'What is the best CRM for agencies?']);
    await click(byLabel('Select every prompt shown'));
    expect(container.textContent).toContain('1 selected');
    await click(button('All stages')!);
    expect(rows()).toHaveLength(4);
    expect(button('Track now')!.disabled).toBe(false);
  });

  it('drops a pick whose category was cleared, and starts again on another industry', async () => {
    await render();
    await pick('Industry', 'SaaS');
    await typeCategory('CRM');
    await click(promptBox('What is CRM?'));
    expect(button('Track now')!.disabled).toBe(false);
    await typeCategory('');
    expect(button('Track now')!.disabled).toBe(true);
    await typeCategory('CRM');
    expect(button('Track now')!.disabled).toBe(false);
    await pick('Industry', 'Travel');
    expect(rows()).toEqual(['Is travel insurance worth it?']);
    expect(button('Track now')!.disabled).toBe(true);
  });

  it("warns before adding past the plan's limit, and says what was saved waiting", async () => {
    importPrompts.mockResolvedValue({
      importedIdx: [0, 1],
      promptIds: ['p1', 'p2'],
      waitingIdx: [1],
      analysisStarted: true,
    });
    await render({ quota: { maxPrompts: 10, used: 9 } });
    await pick('Industry', 'SaaS');
    await typeCategory('CRM');
    await click(promptBox('What is CRM?'));
    expect(container.textContent).not.toContain('past your plan');
    await click(promptBox('What are the best alternatives to Acme?'));
    expect(container.textContent).toContain(
      "1 prompt past your plan's limit will be saved as waiting",
    );
    expect(container.textContent).toContain('Upgrade');
    await click(button('Track now')!);
    expect(toast.warning).toHaveBeenCalledWith(
      '1 added, 1 waiting · plan full',
      expect.objectContaining({ description: expect.stringContaining('it waits') }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('stays open and says why when the import action refuses or adds nothing', async () => {
    importPrompts.mockResolvedValueOnce({ error: 'This brand is read-only.' });
    await render();
    await pick('Industry', 'SaaS');
    await click(promptBox('What are the best alternatives to Acme?'));
    await click(button('Track now')!);
    expect(container.textContent).toContain('This brand is read-only.');
    expect(onImported).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();

    importPrompts.mockResolvedValueOnce({ importedIdx: [], promptIds: [], analysisStarted: false });
    await click(button('Track now')!);
    expect(container.textContent).toContain('Nothing was added');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('stays open when the import action fails outright', async () => {
    importPrompts.mockRejectedValueOnce(new Error('network'));
    await render();
    await pick('Industry', 'SaaS');
    await click(promptBox('What are the best alternatives to Acme?'));
    await click(button('Track now')!);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(
      'Failed to add prompts. Please try again.',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('adds nothing with every platform dropped', async () => {
    await render({ modelChoices: [], platformChoices: [{ id: 'chatgpt-web', label: 'ChatGPT' }] });
    await pick('Industry', 'SaaS');
    await click(promptBox('What are the best alternatives to Acme?'));
    await click(byLabel('Remove ChatGPT'));
    expect(button('Track now')!.disabled).toBe(true);
    expect(container.textContent).toContain('Pick at least one platform to track on.');
  });
});
