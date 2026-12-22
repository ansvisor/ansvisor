import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { InsightsOpportunities } from '@/lib/actions/tracking';
import { FIRST_LIST_POLL_MS, FIRST_LIST_POLLS, useOpportunities } from './_use-opportunities';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const read = vi.hoisted(() => vi.fn());
vi.mock('@/lib/visibility-reads', () => ({ getInsightsOpportunities: read }));

const pending: InsightsOpportunities = {
  suggestions: [],
  trackedTopicIds: [],
  contentUsage: null,
  firstListPending: true,
};
const written: InsightsOpportunities = {
  ...pending,
  firstListPending: false,
  suggestions: [
    { id: 's1', text: 'Best x', topicId: 't1', topicName: 'X', estVolume: 100, relevance: 0.9 },
  ],
};

let container: HTMLDivElement;
let root: Root;

/** What the hook gives, rendered so the test can read it. */
function Probe() {
  const opportunities = useOpportunities('b1');
  return <output>{opportunities ? JSON.stringify(opportunities) : ''}</output>;
}
const shown = (): InsightsOpportunities | undefined => {
  const text = container.querySelector('output')?.textContent;
  return text ? JSON.parse(text) : undefined;
};

const render = (isLocked = false) =>
  act(async () =>
    root.render(
      <UpgradeDialogContext.Provider
        value={{ isLocked, reason: 'ended', adminName: null, openUpgrade: () => {} }}
      >
        <Probe />
      </UpgradeDialogContext.Provider>,
    ),
  );
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('useOpportunities', () => {
  it('reads again while the first list is written, and stops once it shows', async () => {
    read.mockResolvedValueOnce(pending).mockResolvedValueOnce(pending).mockResolvedValue(written);
    await render();
    expect(read).toHaveBeenCalledExactlyOnceWith('b1');
    expect(shown()?.firstListPending).toBe(true);

    await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(2);
    await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(3);
    expect(shown()).toEqual(written);

    for (let i = 0; i < 4; i++) await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it(`gives up after ${FIRST_LIST_POLLS} reads: the night writes a list that never came`, async () => {
    read.mockResolvedValue(pending);
    await render();
    for (let i = 0; i < FIRST_LIST_POLLS + 5; i++) await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(1 + FIRST_LIST_POLLS);
  });

  it("doesn't wait for a brand that had a list, a read-only workspace or the demo brand", async () => {
    read.mockResolvedValue({ ...pending, firstListPending: false });
    await render();
    for (let i = 0; i < 3; i++) await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(1);

    read.mockClear().mockResolvedValue(pending);
    act(() => root.unmount());
    root = createRoot(container);
    await render(true);
    for (let i = 0; i < 3; i++) await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("doesn't read while the tab is out of view", async () => {
    read.mockResolvedValue(pending);
    await render();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    for (let i = 0; i < 3; i++) await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
    await wait(FIRST_LIST_POLL_MS);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
