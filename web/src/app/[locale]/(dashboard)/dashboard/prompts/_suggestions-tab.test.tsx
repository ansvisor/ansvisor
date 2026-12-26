import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../../../messages/en.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SuggestionSourceStates } from '@/lib/actions/integrations';

/**
 * Prompt Suggestions while it loads: "From N sources" is in its place from
 * the first frame (Ansvisor Cloud), grey until read, so neither the read of
 * the sources nor the suggestions' own read moves anything. Self-hosted,
 * which sources show depends on the read, so it waits for it. And the two
 * views, kept in the address (owner, 27 Dec 2026).
 */

const env = vi.hoisted(() => ({ cloud: true }));
vi.mock('@/config/plans', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/plans')>()),
  isCloud: () => env.cloud,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
const integrations = vi.hoisted(() => ({ getSuggestionSourceStates: vi.fn() }));
vi.mock('@/lib/actions/integrations', () => ({}));
vi.mock('@/lib/prompt-tab-reads', () => integrations);
// The list has tests of its own; here, where it sits and when it can load.
type SuggestionsCardProps = React.ComponentProps<
  typeof import('./_suggestions-card').SuggestionsCard
>;
const card = vi.hoisted(() => ({ mounts: 0 }));
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => viewer }));
vi.mock('@/hooks/use-feature-gate', () => ({ useFeatureGate: () => ({ canUse: () => true }) }));
vi.mock('./_discover-topics', () => ({
  useTopicIdeas: () => ({ ideas: [], loaded: true }),
  NewTopicsView: () => null,
}));
vi.mock('./_suggestions-card', async () => {
  const { useEffect } = await import('react');
  return {
    SuggestionsCard: ({ sources, newTopics }: SuggestionsCardProps) => {
      useEffect(() => {
        card.mounts += 1;
      }, []);
      return (
        <div data-testid="suggestions-card" data-view={newTopics?.view}>
          {sources}
          <button data-to="prompts" onClick={() => newTopics?.onChange('prompts')} />
          <button data-to="topics" onClick={() => newTopics?.onChange('topics')} />
        </div>
      );
    },
  };
});

const { SuggestionsTab } = await import('./_suggestions-tab');
const { DataSources } = await import('./_data-sources-panel');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const source = (over: Partial<SuggestionSourceStates['gsc']> = {}) => ({
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-10-01T00:00:00.000Z',
  ...over,
});
const allConnected: SuggestionSourceStates = {
  gsc: source(),
  ga: source(),
  dataForSeo: { configured: true },
} as SuggestionSourceStates;

/** The component under test, with the app's English messages. */
const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
    {ui}
  </NextIntlClientProvider>
);

let container: HTMLDivElement;
let root: Root;

const panel = () => container.querySelector<HTMLElement>('[data-data-sources]');
const trigger = () => container.querySelector<HTMLButtonElement>('[data-sources-trigger]')!;
/** The sources' cards wait behind it. */
async function openDetails() {
  await act(async () => trigger().click());
}
const statuses = () =>
  [...document.querySelectorAll<HTMLElement>('[data-source-status]')].map((el) => ({
    state: el.dataset.sourceStatus,
    text: el.textContent,
    tall: el.className.includes('min-h-8'),
  }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  env.cloud = true;
  card.mounts = 0;
  localStorage.clear();
  viewer.canManage = true;
  window.history.replaceState(null, '', '/');
  integrations.getSuggestionSourceStates.mockReset().mockResolvedValue(allConnected);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Prompt Suggestions while it loads', () => {
  it('shows the sources in place, grey, before they or the suggestions are read', async () => {
    const read = deferred<SuggestionSourceStates>();
    integrations.getSuggestionSourceStates.mockReturnValue(read.promise);
    await act(async () => root.render(withIntl(<SuggestionsTab brandId="b1" />)));

    const first = panel();
    expect(first).not.toBeNull();
    expect(trigger().disabled).toBe(true);
    expect(trigger().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(card.mounts).toBe(1);

    await act(async () => read.resolve(allConnected));
    expect(panel()).toBe(first);
    expect(trigger().textContent).toBe('From 4 sources');
    await openDetails();
    expect(statuses()).toEqual([
      { state: 'feeding', text: 'Enabled', tall: true },
      { state: 'feeding', text: 'Enabled', tall: true },
      { state: 'feeding', text: 'Connected', tall: true },
      { state: 'feeding', text: 'Connected', tall: true },
    ]);
    expect(card.mounts).toBe(1);
  });

  it('gives Connect the same line as a status, so a source to connect moves nothing either', async () => {
    integrations.getSuggestionSourceStates.mockResolvedValue({
      ...allConnected,
      gsc: source({ connected: false }),
      ga: source({ mapped: false }),
    });
    await act(async () => root.render(withIntl(<SuggestionsTab brandId="b1" />)));
    await openDetails();
    expect(statuses()).toEqual([
      { state: 'feeding', text: 'Enabled', tall: true },
      { state: 'feeding', text: 'Enabled', tall: true },
      { state: 'not_connected', text: 'Connect', tall: true },
      { state: 'connected_unmapped', text: 'Map property', tall: true },
    ]);
  });

  it('keeps the sources where they are, without statuses, when the read fails', async () => {
    const read = deferred<SuggestionSourceStates>();
    integrations.getSuggestionSourceStates.mockReturnValue(
      read.promise.then(() => Promise.reject(new Error('timeout'))),
    );
    await act(async () => root.render(withIntl(<SuggestionsTab brandId="b1" />)));
    const first = panel();
    await act(async () => read.resolve(allConnected));
    expect(panel()).toBe(first);
    await openDetails();
    expect(statuses().map((s) => s.state)).toEqual(['feeding', 'unknown', 'unknown', 'unknown']);
  });
});

describe('Prompt Suggestions › Prompts | New topics', () => {
  const view = () =>
    container.querySelector<HTMLElement>('[data-testid="suggestions-card"]')!.dataset.view;
  const show = () => act(async () => root.render(withIntl(<SuggestionsTab brandId="b1" />)));

  it('opens on the prompts, and keeps New topics in the address', async () => {
    await show();
    expect(view()).toBe('prompts');
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-to="topics"]')!.click(),
    );
    expect(view()).toBe('topics');
    expect(window.location.hash).toBe('#discover-topics');
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-to="prompts"]')!.click(),
    );
    expect(view()).toBe('prompts');
    expect(window.location.hash).toBe('');
  });

  it("opens on New topics from the Topics tab's and Today's link", async () => {
    window.history.replaceState(null, '', '#discover-topics');
    await show();
    expect(view()).toBe('topics');
  });

  it('has no switch for someone the ideas are not for', async () => {
    viewer.canManage = false;
    await show();
    expect(view()).toBeUndefined();
  });
});

describe('DataSources self-hosted', () => {
  it('waits for the read, which says which sources this install has', async () => {
    env.cloud = false;
    await act(async () => root.render(withIntl(<DataSources states={undefined} />)));
    expect(panel()).toBeNull();

    await act(async () =>
      root.render(
        withIntl(
          <DataSources
            states={
              {
                gsc: source({ configured: false }),
                ga: source({ configured: false }),
                dataForSeo: { configured: false },
              } as SuggestionSourceStates
            }
          />,
        ),
      ),
    );
    expect(panel()).toBeNull();

    await act(async () => root.render(withIntl(<DataSources states={null} />)));
    expect(panel()).toBeNull();
  });
});
