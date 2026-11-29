import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { QueryFanoutData } from '@/lib/actions/fanout';

/**
 * Track on the Query Fan-out tab adds the sub-query as a tracked prompt; on
 * a read-only workspace (plan not active) it opens the upgrade dialog
 * instead, and the intents aren't asked for.
 */

const actions = vi.hoisted(() => ({
  getQueryFanout: vi.fn(),
  trackFanoutQuery: vi.fn(),
  classifyFanoutIntents: vi.fn(async () => ({})),
}));
vi.mock('@/lib/actions/fanout', () => actions);
// The plan's prompt locations left, read once for the tab (UX-01).
const quota = vi.hoisted(() => ({ getLocationQuota: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => quota);
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Track is for admins and managers.
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));

const { QueryFanoutTab } = await import('./_fanout-tab');
const { toast } = await import('sonner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const data: QueryFanoutData = {
  subQueries: [
    {
      query: 'best coffee beans',
      engines: ['chatgpt-web'],
      timesSearched: 3,
      sourcedPrompts: [{ id: 'p1', text: 'Best coffee subscription?' }],
      tracked: false,
      trackedPromptId: null,
    },
  ],
  totalObserved: 1,
  promptCoverage: [
    {
      id: 'p1',
      text: 'Best coffee subscription?',
      totalRuns: 3,
      runsWithFanout: 3,
      platforms: ['chatgpt-web'],
      fanoutPlatforms: ['chatgpt-web'],
    },
  ],
  engines: [],
  truncated: false,
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();
const onAddTopic = vi.fn();

async function render(isLocked: boolean) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <QueryFanoutTab
            brandId="b1"
            range={null}
            rangeLabel="last 7 days"
            onAddTopic={onAddTopic}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  // The High frequency view lists each sub-query with its Track button.
  const view = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === 'High frequency',
  )!;
  await act(async () => view.click());
}

const track = () =>
  container.querySelector<HTMLButtonElement>(
    '[aria-label="Track “best coffee beans” as a prompt"]',
  )!;

beforeEach(() => {
  vi.clearAllMocks();
  actions.getQueryFanout.mockResolvedValue(data);
  actions.trackFanoutQuery.mockResolvedValue({ promptId: 'p2' });
  quota.getLocationQuota.mockResolvedValue({ maxPrompts: 50, used: 40 });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Track on the Query Fan-out tab', () => {
  it('opens the upgrade dialog, tracking nothing, on a read-only workspace', async () => {
    await render(true);
    await act(async () => track().click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Tracking prompts needs a plan');
    expect(actions.trackFanoutQuery).not.toHaveBeenCalled();
    expect(actions.classifyFanoutIntents).not.toHaveBeenCalled();
  });

  it('tracks the sub-query on an active plan', async () => {
    await render(false);
    await act(async () => track().click());
    expect(actions.trackFanoutQuery).toHaveBeenCalledWith('b1', 'best coffee beans');
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(actions.classifyFanoutIntents).toHaveBeenCalledWith(['best coffee beans']);
  });

  it('asks for a topic first on a brand without one, and opens Add Topic in place', async () => {
    actions.trackFanoutQuery.mockResolvedValue({
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    await render(false);
    await act(async () => track().click());
    expect(document.body.textContent).toContain('Add a topic first');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // The page's Topics tab, switched to in place: a button, not a link.
    const addTopic = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add a topic',
    )!;
    await act(async () => addTopic.click());
    expect(onAddTopic).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Add a topic first');
  });
});

describe('What a Track uses on the Query Fan-out tab (UX-01)', () => {
  const room = () => container.querySelector('[data-prompt-room]')?.textContent;

  it('says each one uses a prompt location and how many are left, read once for the tab', async () => {
    await render(false);
    expect(room()).toBe('Each one you track uses a prompt location · 10 left on your plan');
    expect(track().title).toBe('');
    expect(quota.getLocationQuota).toHaveBeenCalledTimes(1);
    expect(quota.getLocationQuota).toHaveBeenCalledWith('b1');
  });

  it('says before the click that a full plan saves it waiting, and still tracks it', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 50, used: 50 });
    await render(false);
    expect(room()).toBe(
      "Your plan's prompt locations are all in use: what you track now is saved waiting for a spot.",
    );
    expect(track().title).toBe(
      "Your plan's prompt locations are all in use, so this is saved waiting for a spot.",
    );
    await act(async () => track().click());
    expect(actions.trackFanoutQuery).toHaveBeenCalledWith('b1', 'best coffee beans');
  });

  it('leaves the line out on an unlimited plan or an unread quota', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: -1, used: 900 });
    await render(false);
    expect(room()).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(container);
    quota.getLocationQuota.mockRejectedValue(new Error('down'));
    await render(false);
    expect(room()).toBeUndefined();
  });
});

describe('intentKey', () => {
  it('keys a sub-query as the server caches its intent', async () => {
    const { intentKey } = await import('./_fanout-tab');
    expect(intentKey('  Best   CRM\ttools ')).toBe('best crm tools');
    expect(intentKey('x'.repeat(600))).toHaveLength(512);
  });
});
