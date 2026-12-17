// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromptTablePage } from '@/lib/prompt-table-page';
import { SEARCH_WAIT_MS, useServerTablePage, type ServerTableSource } from './_server-table';

const reads = vi.hoisted(() => ({ readPromptTablePage: vi.fn() }));
vi.mock('@/lib/prompts-reads', () => ({ readPromptTablePage: reads.readPromptTablePage }));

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
