import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { KeywordImport, KeywordRound } from '@/lib/actions/keyword-imports';
import { KeywordImportCard, KeywordImportDialog } from './_keyword-import';

/**
 * Prompts › Suggestions › Your own keywords (#3645, 00731): the window reads
 * a pasted list and has it grouped, shows the groups, and only its Write has
 * prompts written, for the groups kept at their stages.
 */

const actions = vi.hoisted(() => ({
  createKeywordImport: vi.fn(),
  sendKeywordImportChunk: vi.fn(),
  startKeywordImport: vi.fn(),
  getKeywordImport: vi.fn(),
  getLatestKeywordImport: vi.fn(),
  stopKeywordImport: vi.fn(),
  writeKeywordGroups: vi.fn(),
  listBrandKeywords: vi.fn(),
  removeBrandKeywords: vi.fn(),
  writePickedKeywords: vi.fn(),
}));
const catalogClient = vi.hoisted(() => ({
  listFocusCategories: vi.fn(),
  listPickerProducts: vi.fn(),
}));
const rules = vi.hoisted(() => ({
  getPromptRules: vi.fn(async (): Promise<string[]> => []),
  setPromptRules: vi.fn(),
}));
vi.mock('@/lib/actions/prompt-rules', () => rules);
vi.mock('@/lib/catalog-client', () => catalogClient);
vi.mock('@/lib/actions/keyword-imports', () => actions);
vi.mock('@/lib/actions/first-week', () => ({ markFirstWeekStep: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/prompt-tab-reads', () => actions);
let usage: AiUsage | null = null;
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage, refresh: () => {} }),
}));
vi.mock('@/hooks/use-failure-toast', () => ({ useFailureToast: () => vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const GROWTH: AiUsage = {
  plan: 'growth',
  planName: 'Growth',
  periodStart: '2026-12-01T00:00:00Z',
  periodEnd: '2027-01-01T00:00:00Z',
  unlimited: false,
  percentUsed: 12.4,
  features: [],
  estimates: { keywordImport3: 1.4, keywordImport5: 0.5 },
};

let container: HTMLDivElement;
let root: Root;
const onStarted = vi.fn();

const onOpenChange = vi.fn();

async function render(importId: string | null = null) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <KeywordImportDialog
          brandId="b1"
          importId={importId}
          open
          onOpenChange={onOpenChange}
          onStarted={onStarted}
        />
      </NextIntlClientProvider>,
    );
  });
  // The brand's list is asked for in a timer of its own, once the window shows.
  if (importId === null)
    await act(async () => {
      await vi.waitFor(() => expect(actions.listBrandKeywords).toHaveBeenCalled());
    });
}

/** An import grouped and waiting, two groups of eight keywords. */
const IMPORT: KeywordImport = {
  id: 'imp1',
  status: 'ready',
  stopReason: null,
  running: false,
  fileName: null,
  keywords: 8,
  covered: 0,
  used: 0,
  groups: 2,
  topicGroups: 0,
  groupsWritten: 0,
  groupsWaiting: 2,
  promptsPerGroup: 5,
  promptsWritten: 0,
  withVolume: false,
  createdAt: '2026-12-26T10:00:00Z',
};
const roundGroup = (id: string, over: Partial<KeywordRound['groups'][number]> = {}) => ({
  id,
  label: `Group ${id}`,
  size: 4,
  volume: null,
  other: false,
  stage: null,
  topicId: null,
  topicName: 'Shoes',
  ownTopic: `Group ${id}`,
  ticked: true,
  sample: [`${id} one`, `${id} two`],
  ...over,
});
const ROUND: KeywordRound = {
  max: 50,
  stages: ['learn', 'compare', 'choose'],
  topics: [{ id: 't1', name: 'Boots' }],
  newTopics: ['Shoes'],
  maxNewTopics: 10,
  groups: [roundGroup('a', { stage: 'choose' }), roundGroup('b')],
};
const waiting = (over: Partial<KeywordImport> = {}, round: KeywordRound | null = ROUND) => ({
  ok: true,
  import: { ...IMPORT, ...over },
  groups: [],
  round,
});

const dialog = () => document.querySelector('[data-slot="keyword-import-dialog"]')!;
const button = (label: string) =>
  [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;

function paste(text: string) {
  const area = dialog().querySelector('textarea')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(area, text);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  usage = GROWTH;
  for (const fn of [...Object.values(actions), ...Object.values(catalogClient)]) fn.mockReset();
  onStarted.mockReset();
  onOpenChange.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

describe('KeywordImportDialog', () => {
  const usageLine = () =>
    dialog().querySelector('[data-slot="keyword-import-usage"]')?.textContent ?? null;
  const groupRows = () => [
    ...dialog().querySelectorAll<HTMLElement>('[data-slot="keyword-group"]'),
  ];
  const checkbox = (name: string) =>
    [...dialog().querySelectorAll<HTMLElement>('[role="checkbox"]')].find(
      (b) => b.getAttribute('aria-label') === name,
    )!;

  beforeEach(() => {
    // No keyword yet: the window opens on the step that adds some.
    actions.listBrandKeywords.mockResolvedValue({ ok: true, list: { all: 0, keywords: [] } });
    actions.createKeywordImport.mockResolvedValue({ ok: true, id: 'imp1' });
    actions.sendKeywordImportChunk.mockResolvedValue({ ok: true });
    actions.startKeywordImport.mockResolvedValue({ ok: true });
    actions.getKeywordImport.mockResolvedValue(waiting());
    actions.writeKeywordGroups.mockResolvedValue({ ok: true });
  });

  it('says how to paste several keywords, and still does once there is text', async () => {
    await render();
    const area = dialog().querySelector('textarea')!;
    // Empty and ready to type in: grey example words read as a list already
    // there, and people took the box for a dead one (owner, 29 Dec 2026).
    expect(area.placeholder).toBe('');
    expect(document.activeElement).toBe(area);
    expect(document.body.textContent).toContain(
      'For example: running shoes · trail shoes · shoes for flat feet.',
    );
    const hint = () => document.getElementById(area.getAttribute('aria-describedby')!)?.textContent;
    expect(hint()).toContain('One keyword per line. Commas work too.');
    paste('running shoes, trail shoes, flat feet');
    expect(hint()).toContain('One keyword per line. Commas work too.');
    expect(dialog().textContent).toContain('3 keywords ready to group');
    await act(async () => button('Group keywords').click());
    expect(actions.sendKeywordImportChunk).toHaveBeenCalledWith('imp1', 0, [
      { text: 'running shoes', volume: null },
      { text: 'trail shoes', volume: null },
      { text: 'flat feet', volume: null },
    ]);
  });

  it('has a pasted list grouped, on Auto, and shows the groups with nothing written', async () => {
    await render();
    expect(dialog().textContent).toContain('Prompts from your keywords');
    expect(button('Paste a list').getAttribute('aria-pressed')).toBe('true');
    expect(button('Auto').getAttribute('aria-pressed')).toBe('true');
    // No usage is named before there is something to write.
    expect(usageLine()).toBeNull();
    paste('keyword\tvolume\nhiking boots\t1200\ntrail shoes\t900\nhiking boots\t50\n');
    expect(dialog().textContent).toContain('2 keywords ready to group');
    await act(async () => button('Group keywords').click());
    expect(actions.createKeywordImport).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: 'b1',
        stages: ['learn', 'compare', 'choose'],
      }),
    );
    expect(actions.sendKeywordImportChunk).toHaveBeenCalledWith('imp1', 0, [
      { text: 'hiking boots', volume: 1200 },
      { text: 'trail shoes', volume: 900 },
    ]);
    expect(actions.startKeywordImport).toHaveBeenCalledWith('imp1');
    expect(onStarted).toHaveBeenCalledTimes(1);
    // Still open, now on the groups.
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain('2 groups from 8 keywords');
    expect(groupRows().map((row) => row.textContent)).toEqual([
      expect.stringContaining('a one, a two'),
      expect.stringContaining('b one, b two'),
    ]);
    expect(groupRows()[0].textContent).toContain('Choose · BOFU');
    expect(groupRows()[1].textContent).toContain('Auto');
    expect(actions.writeKeywordGroups).not.toHaveBeenCalled();

    // Back keeps the list for another try.
    await act(async () => button('Back').click());
    expect(dialog().textContent).toContain('2 keywords ready to group');
  });

  it('sends the stages ticked, one at least', async () => {
    await render();
    paste('hiking boots');
    act(() => button('Pick stages').click());
    act(() => button('Learn · TOFU').click());
    act(() => button('Compare · MOFU').click());
    act(() => button('Choose · BOFU').click());
    expect(button('Choose · BOFU').getAttribute('aria-pressed')).toBe('true');
    act(() => button('Compare · MOFU').click());
    await act(async () => button('Group keywords').click());
    expect(actions.createKeywordImport).toHaveBeenCalledWith(
      expect.objectContaining({ stages: ['compare', 'choose'] }),
    );
  });

  it('writes the groups kept, at their stages, and closes', async () => {
    await render('imp1');
    expect(dialog().textContent).toContain('Write 10 prompts');
    await act(async () => checkbox('Write prompts for Group b').click());
    await act(async () => button('Write 5 prompts').click());
    expect(actions.writeKeywordGroups).toHaveBeenCalledExactlyOnceWith(
      'imp1',
      [{ id: 'a', stage: 'choose', prompts: 5 }],
      { length: 'mix' },
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  describe('topics', () => {
    const topicSelect = (group: string) =>
      dialog().querySelector<HTMLElement>(`[role="combobox"][aria-label="Topic of ${group}"]`)!;
    const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
    const press = async (el: HTMLElement) => {
      await act(async () => {
        el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      });
      await act(async () => {
        el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        el.click();
      });
    };
    const counts = () => dialog().querySelector('[data-slot="keyword-topics"]')!.textContent;

    it('shows each group’s topic, marks a new one, and counts them', async () => {
      actions.getKeywordImport.mockResolvedValue(
        waiting(
          {},
          {
            ...ROUND,
            groups: [
              roundGroup('a', { topicId: 't1', topicName: 'Boots' }),
              roundGroup('b'),
              roundGroup('c'),
            ],
          },
        ),
      );
      await render('imp1');
      expect(topicSelect('Group a').textContent).toMatch(/^Boots(?!New)/);
      expect(topicSelect('Group b').textContent).toMatch(/^ShoesNew/);
      expect(counts()).toBe('3 groups · 1 of your topics · 1 new');
    });

    it('sends the topic picked, and only that one', async () => {
      await render('imp1');
      await press(topicSelect('Group b'));
      expect(options().map((o) => o.textContent)).toEqual(['Boots', 'Shoes', 'Group b']);
      await press(options()[0]);
      expect(counts()).toBe('2 groups · 1 of your topics · 1 new');
      await act(async () => button('Write 10 prompts').click());
      expect(actions.writeKeywordGroups).toHaveBeenCalledExactlyOnceWith(
        'imp1',
        [
          { id: 'a', stage: 'choose', prompts: 5 },
          { id: 'b', stage: null, prompts: 5, topicId: 't1' },
        ],
        { length: 'mix' },
      );
    });

    it('offers no eleventh new topic', async () => {
      actions.getKeywordImport.mockResolvedValue(waiting({}, { ...ROUND, maxNewTopics: 1 }));
      await render('imp1');
      await press(topicSelect('Group b'));
      expect(options().map((o) => o.textContent)).toEqual(['Boots', 'Shoes']);
    });
  });

  describe('a store’s catalog (00734)', () => {
    const BOOTS = { kind: 'category' as const, id: 'c1', name: 'Shoes > Boots' };
    const select = (group: string) =>
      dialog().querySelector<HTMLElement>(`[aria-label="What ${group} is about in your catalog"]`)!;
    const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
    const press = async (el: HTMLElement) => {
      await act(async () => {
        el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      });
      await act(async () => {
        el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        el.click();
      });
      // The list is read after a tick.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
    };

    beforeEach(() => {
      actions.getKeywordImport.mockResolvedValue(
        waiting(
          {},
          {
            ...ROUND,
            catalog: true,
            groups: [
              roundGroup('a', { catalog: BOOTS }),
              roundGroup('b', { catalog: null }),
              roundGroup('c', { catalog: BOOTS }),
            ],
          },
        ),
      );
      catalogClient.listFocusCategories.mockResolvedValue({
        ok: true,
        value: {
          categories: [
            { id: 'c2', name: 'Socks', priceLow: 5, priceHigh: 20, currency: 'USD' },
            { id: 'c1', name: 'Shoes > Boots', priceLow: null, priceHigh: null, currency: null },
          ],
          total: 2,
        },
      });
      catalogClient.listPickerProducts.mockResolvedValue({
        ok: true,
        value: { products: [{ id: 'p1', title: 'Summit Runner 3', price: 130, currency: 'USD' }] },
      });
    });

    it('shows what each group was matched to, and reads nothing before it is opened', async () => {
      await render('imp1');
      expect(select('Group a').textContent).toBe('Boots▼');
      expect(select('Group a').title).toBe('Shoes > Boots');
      expect(select('Group b').textContent).toBe('No match▼');
      expect(catalogClient.listFocusCategories).not.toHaveBeenCalled();
    });

    it('sends the one picked and the one cleared, and says nothing of the rest', async () => {
      await render('imp1');
      await press(select('Group b'));
      expect(options().map((o) => o.textContent)).toEqual([
        'No match',
        'SocksCategory · $5 – $20',
        'Shoes > BootsCategory',
        'Summit Runner 3Product · $130',
      ]);
      await press(options()[3]);
      expect(select('Group b').textContent).toBe('Summit Runner 3▼');
      await press(select('Group a'));
      await press(options().find((o) => o.textContent === 'No match')!);
      expect(select('Group a').textContent).toBe('No match▼');
      await act(async () => button('Write 15 prompts').click());
      expect(actions.writeKeywordGroups).toHaveBeenCalledExactlyOnceWith(
        'imp1',
        [
          { id: 'a', stage: null, prompts: 5, catalog: null },
          { id: 'b', stage: null, prompts: 5, catalog: { kind: 'product', id: 'p1' } },
          { id: 'c', stage: null, prompts: 5 },
        ],
        { length: 'mix' },
      );
    });

    it('says so when the catalog can’t be read, and keeps the match', async () => {
      catalogClient.listFocusCategories.mockResolvedValue({ ok: false, code: 'failed' });
      await render('imp1');
      await press(select('Group a'));
      expect(options().map((o) => o.textContent)).toEqual(['No match', 'Shoes > BootsCategory']);
      expect(document.body.textContent).toContain("Couldn't load the list. Try again.");
    });

    it('is not there for a brand without a catalog', async () => {
      actions.getKeywordImport.mockResolvedValue(waiting({}, { ...ROUND, catalog: false }));
      await render('imp1');
      expect(select('Group a')).toBeNull();
      expect(dialog().querySelector('[data-slot="keyword-catalog"]')).toBeNull();
    });
  });

  describe('how the prompts are shared (00758)', () => {
    const shares = () =>
      [...dialog().querySelectorAll('[data-slot="keyword-group-prompts"]')].map(
        (el) => el.textContent,
      );
    const choice = (group: string, label: string) =>
      [
        ...dialog().querySelectorAll<HTMLElement>(`[role="group"][aria-label="${group}"] button`),
      ].find((b) => b.textContent === label)!;
    const many = (over = {}) =>
      waiting(
        {},
        {
          ...ROUND,
          max: 200,
          prompts: 250,
          groups: [
            roundGroup('a', { size: 40, distinct: 30 }),
            ...'bcdefghij'.split('').map((id) => roundGroup(id, { size: 12 })),
          ],
          ...over,
        },
      );

    it('shows each group’s share, and sends it with the length picked', async () => {
      actions.getKeywordImport.mockResolvedValue(many());
      await render('imp1');
      act(() => choice('Spread', 'Mixed').click());
      act(() => choice('This round', '50 prompts').click());
      act(() => choice('Length', 'Short').click());
      expect(shares()).toEqual(Array(10).fill('5 prompts'));
      act(() => choice('This round', '25 prompts').click());
      expect(shares()).toEqual([...Array(5).fill('3 prompts'), ...Array(5).fill('2 prompts')]);
      await act(async () => button('Write 25 prompts').click());
      const [, groups, options] = actions.writeKeywordGroups.mock.calls[0];
      expect(groups.map((g: { prompts: number }) => g.prompts)).toEqual([
        3, 3, 3, 3, 3, 2, 2, 2, 2, 2,
      ]);
      expect(options).toEqual({ length: 'short' });
    });

    it('gives every keyword its number, and says what waits past the plan’s cap', async () => {
      actions.getKeywordImport.mockResolvedValue(many({ prompts: 50 }));
      await render('imp1');
      act(() => choice('Spread', 'Every keyword').click());
      expect(shares().slice(0, 4)).toEqual(['30 prompts', '12 prompts', '8 prompts', 'later']);
      expect(dialog().querySelector('[data-slot="keyword-each-note"]')!.textContent).toBe(
        '138 keywords need 138 prompts. This round writes 50; the rest wait.',
      );
      await act(async () => button('Write 50 prompts').click());
      const [, groups, options] = actions.writeKeywordGroups.mock.calls[0];
      // A group with none this round is sent as kept, so it keeps its place.
      expect(groups).toHaveLength(10);
      expect(groups[9].prompts).toBe(0);
      expect(options).toEqual({ perKeyword: 1, length: 'mix' });
    });
  });

  describe('the brand’s keywords', () => {
    const keyword = (text: string, over = {}) => ({
      text,
      volume: 1200,
      prompts: 0,
      used: false,
      covered: false,
      ...over,
    });
    const LIST = {
      importId: 'imp2',
      running: false,
      all: 1000,
      used: 790,
      total: 340,
      prompts: 250,
      keywords: [
        keyword('hiking boots', { prompts: 4, used: true }),
        keyword('trail shoes', { volume: null }),
        keyword('wool socks', { used: true, covered: true }),
      ],
    };
    const lists = (over = {}) =>
      actions.listBrandKeywords.mockResolvedValue({ ok: true, list: { ...LIST, ...over } });
    const rest = async () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 350));
      });
    const labelled = (label: string) =>
      dialog().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

    beforeEach(() => {
      lists();
      actions.writePickedKeywords.mockResolvedValue({ ok: true });
    });

    it('opens on the list, and writes for a used one again', async () => {
      await render();
      await rest();
      const text = dialog().textContent!;
      expect(text).toContain('1,000 keywords · 790 used · 210 waiting');
      expect(text).toContain('hiking boots4 prompts written1,200 searches a month');
      expect(text).toContain('trail shoesWaiting');
      expect(text).toContain('wool socksAlready tracked');
      expect(text).toContain('of 340');
      expect(button('Write 0 prompts').disabled).toBe(true);
      act(() => checkbox('hiking boots').click());
      expect(dialog().textContent).toContain('1 keyword selected');
      act(() => button('50').click());
      act(() => button('Detailed').click());
      expect(dialog().textContent).toContain('1 keyword × 50 prompts');
      await act(async () => button('Write 50 prompts').click());
      expect(actions.writePickedKeywords).toHaveBeenCalledExactlyOnceWith(
        'imp2',
        [{ text: 'hiking boots', prompts: 50 }],
        'detailed',
      );
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onStarted).toHaveBeenCalledTimes(1);
    });

    it('keeps the ticks through a filter and a page, and stops at the plan’s cap', async () => {
      await render();
      await rest();
      act(() => checkbox('Select this page').click());
      act(() => button('Next').click());
      await rest();
      expect(actions.listBrandKeywords).toHaveBeenLastCalledWith('b1', {
        search: '',
        state: 'all',
        page: 1,
      });
      act(() => button('Waiting').click());
      await rest();
      // A filter starts at its first page.
      expect(actions.listBrandKeywords).toHaveBeenLastCalledWith('b1', {
        search: '',
        state: 'unused',
        page: 0,
      });
      act(() => button('100').click());
      expect(dialog().textContent).toContain('3 keywords need 300 prompts. This round writes 250');
      await act(async () => button('Write 250 prompts').click());
      const [, sent] = actions.writePickedKeywords.mock.calls[0];
      expect(sent.map((k: { prompts: number }) => k.prompts)).toEqual([100, 100, 50]);
    });

    it('takes out one, or the ones ticked, and reads the list again', async () => {
      actions.removeBrandKeywords.mockResolvedValue({ ok: true, removed: 1 });
      await render();
      await rest();
      act(() => checkbox('trail shoes').click());
      act(() => checkbox('wool socks').click());
      await act(async () => labelled('Remove wool socks').click());
      expect(actions.removeBrandKeywords).toHaveBeenLastCalledWith('b1', ['wool socks']);
      expect(toast.success).toHaveBeenCalledWith('1 keyword removed');
      const reads = actions.listBrandKeywords.mock.calls.length;
      await rest();
      expect(actions.listBrandKeywords.mock.calls.length).toBe(reads + 1);
      // The one taken out is ticked no more.
      expect(dialog().textContent).toContain('1 keyword selected');
      await act(async () => button('Remove').click());
      expect(actions.removeBrandKeywords).toHaveBeenLastCalledWith('b1', ['trail shoes']);
    });

    it('neither writes nor takes out while a round writes', async () => {
      lists({ running: true });
      await render();
      await rest();
      expect(dialog().textContent).toContain('Prompts are being written now.');
      act(() => checkbox('trail shoes').click());
      expect(button('Write 5 prompts').disabled).toBe(true);
      expect(button('Remove').disabled).toBe(true);
      expect(labelled('Remove trail shoes').disabled).toBe(true);
    });

    it('adds keywords, and goes back to the list', async () => {
      await render();
      await rest();
      act(() => button('Add keywords').click());
      expect(dialog().textContent).toContain('New keywords join the ones you have.');
      expect(dialog().querySelector('textarea')).not.toBeNull();
      act(() => button('Back').click());
      await rest();
      expect(dialog().textContent).toContain('1,000 keywords');
    });

    it('says so when the list can’t be read, and tries again', async () => {
      actions.listBrandKeywords.mockResolvedValueOnce({ ok: false, failure: 'failed' });
      await render();
      await rest();
      expect(dialog().textContent).toContain("Your keywords couldn't be read.");
      await act(async () => button('Retry').click());
      await rest();
      expect(dialog().textContent).toContain('hiking boots');
    });
  });

  it('writes nothing with every group unticked', async () => {
    await render('imp1');
    await act(async () => checkbox('Write prompts for Group a').click());
    await act(async () => checkbox('Write prompts for Group b').click());
    expect(button('Write 0 prompts').disabled).toBe(true);
  });

  it('says how many more groups wait past the plan’s cap', async () => {
    actions.getKeywordImport.mockResolvedValue(waiting({ groups: 14, groupsWaiting: 14 }));
    await render('imp1');
    expect(dialog().textContent).toContain('12 more groups wait for the next round.');
  });

  it("says what the groups kept take of the month's AI usage", async () => {
    usage = { ...GROWTH, estimates: { keywordImport5: 40 } };
    actions.getKeywordImport.mockResolvedValue(
      waiting({}, { ...ROUND, max: 10, groups: 'abcdef'.split('').map((id) => roundGroup(id)) }),
    );
    await render('imp1');
    // Six groups take both of a full round's two calls; five take one.
    expect(usageLine()).toContain('Uses about 40% of your monthly AI usage');
    expect(usageLine()).toContain('12.4% used so far');
    await act(async () => checkbox('Write prompts for Group a').click());
    expect(usageLine()).toContain('Uses about 20%');
  });

  it('says nothing of a share without a meter (self-hosted)', async () => {
    usage = { ...GROWTH, unlimited: true, estimates: undefined };
    await render('imp1');
    expect(groupRows()).toHaveLength(2);
    expect(usageLine()).toBeNull();
  });

  it('shows the one stage ticked, with nothing to change', async () => {
    actions.getKeywordImport.mockResolvedValue(
      waiting({}, { ...ROUND, stages: ['learn'], groups: [roundGroup('a', { stage: 'learn' })] }),
    );
    await render('imp1');
    expect(groupRows()[0].textContent).toContain('Learn · TOFU');
    expect(groupRows()[0].querySelector('[aria-label="Funnel stage of Group a"]')).toBeNull();
  });

  it('says so when tracked prompts cover every keyword', async () => {
    actions.getKeywordImport.mockResolvedValue(
      waiting({ groups: 0, groupsWaiting: 0, covered: 8 }, { ...ROUND, groups: [] }),
    );
    await render('imp1');
    expect(dialog().textContent).toContain('Your tracked prompts already cover these keywords.');
  });

  it('stays open when the day’s rounds are used, and reads the groups anew when they changed', async () => {
    await render('imp1');
    actions.writeKeywordGroups.mockResolvedValueOnce({ ok: false, failure: 'rounds_per_day' });
    await act(async () => button('Write 10 prompts').click());
    expect(toast.error).toHaveBeenLastCalledWith(
      'This brand has used its 10 keyword rounds for today. Try again tomorrow.',
    );
    expect(onOpenChange).not.toHaveBeenCalled();

    actions.writeKeywordGroups.mockResolvedValueOnce({ ok: false, failure: 'groups_changed' });
    actions.getKeywordImport.mockResolvedValue(
      waiting({ groupsWaiting: 1 }, { ...ROUND, groups: [roundGroup('b')] }),
    );
    await act(async () => button('Write 10 prompts').click());
    expect(groupRows()).toHaveLength(1);
    expect(button('Write 5 prompts')).toBeDefined();
  });
});

describe('KeywordImportCard', () => {
  const onGroups = vi.fn();
  const onList = vi.fn();
  const onReview = vi.fn();
  const onWritten = vi.fn();
  const card = () => container.querySelector('[data-slot="keyword-import-card"]');
  const cardButton = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);

  async function renderCard(over: Partial<KeywordImport>, canManage = true) {
    actions.getLatestKeywordImport.mockResolvedValue({
      ok: true,
      import: { ...IMPORT, ...over },
    });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <KeywordImportCard
            brandId="b1"
            reloadKey={0}
            canManage={canManage}
            onWritten={onWritten}
            onReview={onReview}
            onGroups={onGroups}
            onList={onList}
          />
        </NextIntlClientProvider>,
      );
    });
  }

  beforeEach(() => {
    window.localStorage.clear();
    onGroups.mockReset();
  });

  it('finds an import waiting at its groups, and opens them', async () => {
    await renderCard({});
    expect(card()!.textContent).toContain('2 groups from 8 keywords');
    expect(card()!.textContent).toContain('No prompt is written until you do.');
    act(() => cardButton('Check')!.click());
    expect(onGroups).toHaveBeenCalledWith('imp1');
    expect(actions.writeKeywordGroups).not.toHaveBeenCalled();
  });

  it('shows it to those who can write only', async () => {
    await renderCard({}, false);
    expect(card()).toBeNull();
  });

  it('opens the next groups of one written before, and reviews what it wrote', async () => {
    await renderCard({ groups: 5, groupsWritten: 3, groupsWaiting: 2, promptsWritten: 15 });
    expect(card()!.textContent).toContain('15 prompts written for 3 keyword groups');
    expect(card()!.textContent).toContain('Up to 10 rounds a day.');
    act(() => cardButton('Write next')!.click());
    expect(onGroups).toHaveBeenCalledWith('imp1');
    act(() => cardButton('Review')!.click());
    expect(onReview).toHaveBeenCalledWith('imp1');
  });

  it('opens the brand’s keywords', async () => {
    await renderCard({ groupsWritten: 2, groupsWaiting: 0, promptsWritten: 5 });
    act(() => cardButton('Your keywords')!.click());
    expect(onList).toHaveBeenCalledTimes(1);
  });

  it('shows how many of its keywords are used and how many wait', async () => {
    await renderCard({ groupsWritten: 1, promptsWritten: 5, covered: 1, used: 2 });
    const use = card()!.querySelector('[data-slot="keyword-use"]')!;
    expect(use.textContent).toContain('3 keywords used');
    expect(use.textContent).toContain('5 keywords waiting');
  });

  it('shows nothing of a list whose sending broke off', async () => {
    await renderCard({ status: 'uploading', groupsWaiting: 0 });
    expect(card()).toBeNull();
  });
});
