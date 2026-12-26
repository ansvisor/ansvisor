// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromptTablePage } from '@/lib/prompt-table-page';
import {
  expectsServerPaging,
  FULL_WAIT_MS,
  rememberServerPaging,
  SEARCH_WAIT_MS,
  tableQueryKey,
  useServerTablePage,
  type ServerTableSource,
} from './_server-table';

const reads = vi.hoisted(() => ({
  readPromptTablePage: vi.fn(),
  readPromptTexts: vi.fn(),
  readMatchingPrompts: vi.fn(),
}));
vi.mock('@/lib/prompts-reads', () => reads);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const source: ServerTableSource = { brandId: 'b1', options: { days: 30 }, version: 1 };
const query = {
  page: 0,
  pageSize: 100,
  search: '',
  status: 'all' as const,
  work: 'all' as const,
  tags: [],
  tagMatch: 'all' as const,
  stage: 'all' as const,
  performance: 'all' as const,
  sort: null,
  dir: 'desc' as const,
  board: false,
  volumes: true,
};

function pageOf(page: number, total = 250): PromptTablePage {
  return { page, pageSize: 100, total, rows: [] } as unknown as PromptTablePage;
}

// What the hook returned on the last render, read by the tests.
let result: ReturnType<typeof useServerTablePage> | null = null;
function Probe({ q }: { q: typeof query }) {
  const value = useServerTablePage(source, q);
  useEffect(() => {
    result = value;
  });
  return null;
}

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.useFakeTimers();
  reads.readPromptTablePage.mockReset();
  reads.readPromptTablePage.mockImplementation(async (_b, _o, q: typeof query) => pageOf(q.page));
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  result = null;
});

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useServerTablePage', () => {
  it('reads the page asked for, and the next one ahead', async () => {
    act(() => root.render(<Probe q={query} />));
    await settle();
    expect(result?.page?.page).toBe(0);
    expect(reads.readPromptTablePage.mock.calls.map((c) => c[2].page)).toEqual([0, 1]);

    // Next is already here: no new read for page 1.
    act(() => root.render(<Probe q={{ ...query, page: 1 }} />));
    await settle();
    expect(result?.page?.page).toBe(1);
    expect(reads.readPromptTablePage.mock.calls.map((c) => c[2].page)).toEqual([0, 1, 2]);
  });

  it('waits for typing to stop before it searches, and keeps the last page meanwhile', async () => {
    act(() => root.render(<Probe q={query} />));
    await settle();
    reads.readPromptTablePage.mockClear();
    act(() => root.render(<Probe q={{ ...query, search: 'sh' }} />));
    act(() => root.render(<Probe q={{ ...query, search: 'shoe' }} />));
    await settle(SEARCH_WAIT_MS - 10);
    expect(reads.readPromptTablePage).not.toHaveBeenCalled();
    expect(result?.page?.page).toBe(0);
    await settle(20);
    expect(reads.readPromptTablePage.mock.calls[0][2].search).toBe('shoe');
  });

  it('shows the page read with the summary without a read of its own', async () => {
    const seeded = { ...source, version: 2, seed: { key: tableQueryKey(query), page: pageOf(0) } };
    function Seeded() {
      const value = useServerTablePage(seeded, query);
      useEffect(() => {
        result = value;
      });
      return null;
    }
    act(() => root.render(<Seeded />));
    await settle();
    expect(result?.page?.page).toBe(0);
    // Only the next page, read ahead.
    expect(reads.readPromptTablePage.mock.calls.map((c) => c[2].page)).toEqual([1]);
  });

  it('shows the rows first when their volumes keep the page waiting', async () => {
    let answerFull: (page: PromptTablePage) => void = () => {};
    reads.readPromptTablePage.mockImplementation((_b, _o, q: typeof query) =>
      q.volumes
        ? new Promise((resolve) => (answerFull = resolve))
        : Promise.resolve({ ...pageOf(q.page), partial: true }),
    );
    act(() => root.render(<Probe q={query} />));
    await settle(FULL_WAIT_MS - 10);
    expect(reads.readPromptTablePage).toHaveBeenCalledTimes(1);
    await settle(20);
    expect(result?.page?.partial).toBe(true);
    await act(async () => answerFull(pageOf(0)));
    expect(result?.page?.partial).toBeUndefined();
  });

  it('waits for the volumes when the rows are sorted by Demand', async () => {
    reads.readPromptTablePage.mockImplementation(() => new Promise(() => {}));
    act(() => root.render(<Probe q={{ ...query, sort: 'volume' as unknown as null }} />));
    await settle(FULL_WAIT_MS * 2);
    expect(reads.readPromptTablePage).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows when the read with their volumes fails after them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const light = { ...pageOf(0), partial: true };
    const seeded = {
      ...source,
      version: 3,
      seed: { key: tableQueryKey({ ...query, volumes: false }), page: light },
    };
    reads.readPromptTablePage.mockRejectedValue(new Error('500'));
    function Seeded() {
      const value = useServerTablePage(seeded, query);
      useEffect(() => {
        result = value;
      });
      return null;
    }
    act(() => root.render(<Seeded />));
    await settle();
    expect(result?.failed).toBe(false);
    expect(result?.page).toMatchObject({ partial: false, volumesDegraded: true });
  });

  it('remembers which brands page on the server', () => {
    expect(expectsServerPaging('b9')).toBe(false);
    rememberServerPaging('b9', true);
    expect(expectsServerPaging('b9')).toBe(true);
    rememberServerPaging('b9', false);
    expect(expectsServerPaging('b9')).toBe(false);
  });

  it('says a failed read failed, and reads again on retry', async () => {
    reads.readPromptTablePage.mockRejectedValueOnce(new Error('500'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => root.render(<Probe q={query} />));
    await settle();
    expect(result?.failed).toBe(true);
    await act(async () => {
      result?.retry();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result?.failed).toBe(false);
    expect(result?.page?.page).toBe(0);
  });
});
