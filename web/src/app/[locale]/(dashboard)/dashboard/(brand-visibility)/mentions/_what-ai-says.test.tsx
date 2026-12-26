import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { createReadCache } from '@/components/brand-visibility/read-cache';
import {
  BrandVisibilityShellContext,
  type BrandVisibilityShell,
} from '@/components/brand-visibility/shell-context';
import {
  DEFAULT_MENTIONS_FILTERS,
  type MentionsFilters,
  type MentionsQuery,
} from '@/lib/mentions-filters';
import type { MentionRow } from '@/lib/mentions-list';
import { WhatAiSays } from './_what-ai-says';

const listMentions = vi.fn();
vi.mock('@/lib/visibility-reads', () => ({
  listMentions: (...args: unknown[]) => listMentions(...args),
}));
const send = vi.fn(async () => true);
vi.mock('./_use-mention-actions', () => ({
  useMentionActions: () => ({ send, sending: false }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (id: string, excerpt: string, over: Partial<MentionRow> = {}) =>
  ({
    id,
    excerpt,
    platform: 'gemini-web',
    promptText: 'best shoes for wide feet',
    createdAt: '2026-12-18T10:00:00Z',
    ...over,
  }) as MentionRow;

const query = { from: '2026-11-21', to: '2026-12-21' } as unknown as MentionsQuery;
let container: HTMLDivElement;
let root: Root;

let shell: BrandVisibilityShell;

async function render(
  current = { mentions: 142, positive: 96, negative: 15 },
  onSeeAll = vi.fn(),
  range: MentionsFilters['range'] = '30d',
) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BrandVisibilityShellContext.Provider value={shell}>
          <WhatAiSays
            brandId="b1"
            brand="Hoka"
            query={query}
            filters={{ ...DEFAULT_MENTIONS_FILTERS, range }}
            overview={{ current: current as never }}
            onSeeAll={onSeeAll}
          />
        </BrandVisibilityShellContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  return onSeeAll;
}

const tab = (tone: string) =>
  container.querySelector<HTMLButtonElement>(`[role="tab"][data-tone="${tone}"]`)!;
const quotes = () =>
  [...container.querySelectorAll('[data-slot="says-quote"] q')].map((q) => q.textContent);

beforeEach(() => {
  listMentions.mockReset();
  send.mockClear();
  shell = { cache: createReadCache(), shown: () => {} } as unknown as BrandVisibilityShell;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('WhatAiSays', () => {
  it('groups the answers Praise, Neutral and Criticism with their counts, criticism first', async () => {
    listMentions.mockResolvedValue({ rows: [row('r1', 'Sizing runs narrow.')] });
    await render();
    expect([...container.querySelectorAll('[role="tab"]')].map((b) => b.textContent)).toEqual([
      'Praise 96',
      'Neutral 31',
      'Criticism 15',
    ]);
    expect(tab('negative').getAttribute('aria-selected')).toBe('true');
    expect(listMentions).toHaveBeenLastCalledWith(
      'b1',
      query,
      expect.objectContaining({ sentiment: 'negative', sort: 'newest' }),
      0,
    );
    expect(quotes()).toEqual(['Sizing runs narrow.']);
    expect(container.textContent).toContain('Gemini · best shoes for wide feet · Dec 18');
    // The whole prompt, wrapped, never cut on a narrow page (owner, 24 Dec 2026).
    const source = container.querySelector('[data-slot="what-ai-says-source"]')!;
    expect(source.className).toContain('break-words');
    expect(source.className).not.toContain('truncate');
  });

  it('sends a criticism to the Action Center with Fix', async () => {
    const criticism = row('r1', 'Sizing runs narrow.');
    listMentions.mockResolvedValue({ rows: [criticism] });
    await render();
    act(() => container.querySelector<HTMLButtonElement>('[data-slot="says-fix"]')!.click());
    expect(send).toHaveBeenCalledWith([criticism]);
  });

  it('quotes at most five per group, with no Fix on praise, and opens the rest', async () => {
    listMentions.mockResolvedValue({
      rows: Array.from({ length: 7 }, (_, i) => row(`p${i}`, `Great ${i}`)),
    });
    const onSeeAll = await render({ mentions: 142, positive: 96, negative: 0 });
    expect(tab('positive').getAttribute('aria-selected')).toBe('true');
    expect(quotes()).toHaveLength(5);
    expect(container.querySelector('[data-slot="says-fix"]')).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[data-slot="says-see-all"]')!.click());
    expect(onSeeAll).toHaveBeenCalledWith('positive');
  });

  it('switches group and says so when a group is empty', async () => {
    listMentions.mockResolvedValue({ rows: [] });
    await render();
    await act(async () => tab('neutral').click());
    expect(listMentions).toHaveBeenLastCalledWith(
      'b1',
      query,
      expect.objectContaining({ sentiment: 'neutral' }),
      0,
    );
    expect(container.querySelector('[data-slot="says-empty"]')?.textContent).toBe(
      'No neutral answer in this period.',
    );
  });

  // Emptied and filled again on every range, it moved everything under it twice.
  it('keeps the last quotes, dimmed, under new filters, and shows a range picked again at once', async () => {
    const busy = () => container.querySelector('[aria-busy="true"]');
    listMentions.mockResolvedValue({ rows: [row('r1', 'Sizing runs narrow.')] });
    await render();
    expect(busy()).toBeNull();
    let answer!: (list: { rows: MentionRow[] }) => void;
    listMentions.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render(undefined, undefined, '7d');
    expect(quotes()).toEqual(['Sizing runs narrow.']);
    expect(busy()).not.toBeNull();
    await act(async () => answer({ rows: [row('r2', 'Laces fray.')] }));
    expect(quotes()).toEqual(['Laces fray.']);
    expect(busy()).toBeNull();

    listMentions.mockReturnValue(new Promise(() => {}));
    await render(undefined, undefined, '30d');
    expect(quotes()).toEqual(['Sizing runs narrow.']);
    expect(busy()).toBeNull();
    // Another group's quotes never show under this one's name.
    await act(async () => tab('positive').click());
    expect(quotes()).toEqual([]);
  });

  it('holds a place for as many quotes as are coming', async () => {
    listMentions.mockReturnValue(new Promise(() => {}));
    await render();
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(5);
    expect(container.querySelector('[data-slot="says-see-all"]')).not.toBeNull();
  });
});
