import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '@/../messages/en.json';
import { forgetKept } from '@/lib/kept-reads';
import type { CreatorRow, CreatorsPage } from '@/lib/actions/creators';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reads = vi.hoisted(() => ({
  getCreators: vi.fn(),
  getCreatorDetail: vi.fn(),
  getCreatorResults: vi.fn(),
}));
const writes = vi.hoisted(() => ({
  setCreatorFollowed: vi.fn(),
  updateCreator: vi.fn(),
  joinCreator: vi.fn(),
}));
const choices = vi.hoisted(() => ({
  getNotificationPreferences: vi.fn(),
  saveNotificationPreferences: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/visibility-reads', () => reads);
vi.mock('@/lib/actions/creators', () => writes);
vi.mock('@/lib/actions/notification-preferences', () => choices);
vi.mock('@/hooks/use-first-run', () => ({ useFirstRun: () => null }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/card-image', () => ({
  CardImage: () => null,
  CardImageScope: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: <T,>(fn: T) => fn }),
}));
vi.mock('@/stores/use-brand-store', () => {
  const state = { activeBrandId: 'b1', getActiveBrand: () => ({ name: 'Brewline' }) };
  return { useBrandStore: <T,>(pick: (s: typeof state) => T) => pick(state) };
});

const { default: InfluencersPage } = await import('./page');

const row = (over: Partial<CreatorRow>): CreatorRow =>
  ({
    key: 'youtube:@daily',
    channel: 'youtube',
    channelName: 'YouTube',
    kind: 'person',
    label: 'Coffee Daily',
    url: 'https://www.youtube.com/@daily',
    answers: 20,
    named: 4,
    prompts: 3,
    models: ['chatgpt'],
    topic: 'Espresso',
    rivals: [{ name: 'Northbound', answers: 15 }],
    trend: 25,
    week: 5,
    weekBefore: 2,
    tellsBrand: false,
    joined: [],
    follow: null,
    ...over,
  }) as CreatorRow;

const forum = row({
  key: 'reddit:r/coffee',
  channel: 'reddit',
  channelName: 'Reddit',
  kind: 'community',
  label: 'r/coffee',
  url: 'https://www.reddit.com/r/coffee/',
  answers: 9,
  named: 9,
  rivals: [],
  trend: 0,
});
const pageOf = (creators: CreatorRow[], over: Partial<CreatorsPage> = {}): CreatorsPage => ({
  creators,
  channels: {
    open: [
      { id: 'youtube', name: 'YouTube', answers: 20 },
      { id: 'reddit', name: 'Reddit', answers: 9 },
    ],
    more: [],
    none: ['Twitch'],
  },
  canEdit: true,
  naming: 0,
  monday: null,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const render = () =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <InfluencersPage />
      </NextIntlClientProvider>,
    ),
  );
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const button = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === text);
const listed = () =>
  [...document.querySelectorAll<HTMLElement>('[role=row][data-creator]')].map(
    (el) => el.dataset.creator,
  );

beforeEach(() => {
  forgetKept();
  window.history.replaceState(null, '', '/dashboard/influencers');
  [...Object.values(reads), ...Object.values(writes), ...Object.values(choices)].forEach((fn) =>
    fn.mockReset().mockResolvedValue(undefined),
  );
  Object.values(toast).forEach((fn) => fn.mockReset());
  reads.getCreators.mockResolvedValue(pageOf([row({}), forum]));
  reads.getCreatorDetail.mockResolvedValue({
    items: [
      {
        url: 'https://www.youtube.com/watch?v=abcdefghijk',
        title: 'Five machines',
        answers: 12,
        channelName: 'Coffee Daily',
        videoId: 'abcdefghijk',
      },
    ],
    itemCount: 1,
    prompts: [1, 2, 3, 4].map((n) => ({
      id: `p${n}`,
      text: `Question ${n}`,
      answers: 9 - n,
      named: 0,
      models: ['chatgpt'],
    })),
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Discover', () => {
  it('filters by who leads and by platform', async () => {
    await render();
    expect(listed()).toEqual(['youtube:@daily', 'reddit:r/coffee']);
    expect($('[data-creator-figure=gap]')!.textContent).toContain('1');
    await click($('[data-creator-figure=gap]'));
    expect(listed()).toEqual(['youtube:@daily']);
    // The platforms count the people the filter finds; one with nobody can't be pressed.
    const reddit = () => $<HTMLButtonElement>('[data-creator-channel=reddit]')!;
    expect(reddit().textContent).toBe('Reddit0');
    expect(reddit().disabled).toBe(true);
    await click($('[data-creator-figure=all]'));
    expect(reddit().textContent).toBe('Reddit1');
    await click(reddit());
    expect(listed()).toEqual(['reddit:r/coffee']);
    // A filter with nobody on that platform goes back to all of them.
    await click($('[data-creator-filter=gap]'));
    expect(listed()).toEqual(['youtube:@daily']);
    expect($<HTMLButtonElement>('[data-creator-filter=tells]')!.disabled).toBe(true);
  });

  it('has no Rising filter where there are no days before to compare with', async () => {
    reads.getCreators.mockResolvedValueOnce(pageOf([row({ trend: null })]));
    await render();
    expect($('[data-creator-filter=gap]')).not.toBeNull();
    expect($('[data-creator-filter=rising]')).toBeNull();
  });

  it('follows at once, and takes it back when it isn’t saved', async () => {
    await render();
    writes.setCreatorFollowed.mockRejectedValueOnce(new Error('no'));
    await click($('[data-creator-follow="youtube:@daily"]'));
    expect(writes.setCreatorFollowed).toHaveBeenCalledWith({
      brandId: 'b1',
      account: {
        key: 'youtube:@daily',
        label: 'Coffee Daily',
        url: 'https://www.youtube.com/@daily',
      },
      followed: true,
    });
    expect(toast.error).toHaveBeenCalled();
    expect($('[data-creator-follow="youtube:@daily"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('offers nothing to change to a person who only reads', async () => {
    reads.getCreators.mockResolvedValue(pageOf([row({})], { canEdit: false }));
    await render();
    expect($('[data-creator-follow]')).toBeNull();
    await click($('[data-creator-open]'));
    expect($('[data-creator-join]')).toBeNull();
  });

  it('says so when nothing is cited, and when it can’t be read', async () => {
    reads.getCreators.mockResolvedValue(pageOf([]));
    await render();
    expect(container.textContent).toContain('Nobody to show yet');
    act(() => root.unmount());
    root = createRoot(container);
    forgetKept();
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    reads.getCreators.mockRejectedValueOnce(new Error('down'));
    await render();
    expect($('[role=alert]')!.textContent).toContain("Couldn't load influencers.");
  });

  it('turns in the middle on the first visit, and opens at once on the next', async () => {
    reads.getCreators.mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect($('[data-slot=page-loading]')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    reads.getCreators.mockResolvedValueOnce(pageOf([row({})]));
    await render();
    act(() => root.unmount());
    root = createRoot(container);
    reads.getCreators.mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect($('[data-slot=page-loading]')).toBeNull();
    expect($('[data-creator-open]')).not.toBeNull();
  });
});

describe('the Monday summary and the channel names', () => {
  const star = row({ follow: { stage: 'following', note: '', liveOn: null } });
  const following = () =>
    window.history.replaceState(null, '', '/dashboard/influencers?tab=following');

  it('turns the line on for this brand, keeping the person’s other choices', async () => {
    following();
    reads.getCreators.mockResolvedValue(pageOf([star], { monday: false }));
    choices.getNotificationPreferences.mockResolvedValue({
      choices: { all: { ai_usage: 'on' }, brands: { b1: { due_actions: 'weekly' } } },
    });
    await render();
    await click($('[data-creators-monday-on]'));
    expect(choices.saveNotificationPreferences).toHaveBeenCalledWith({
      all: { ai_usage: 'on' },
      brands: { b1: { due_actions: 'weekly', creators_week: 'weekly' } },
    });
    expect($('[data-slot=creators-monday] a')!.getAttribute('href')).toContain('tab=notifications');
  });

  it('isn’t offered where no such e-mail comes', async () => {
    following();
    reads.getCreators.mockResolvedValue(pageOf([star]));
    await render();
    expect($('[data-slot=creators-monday]')).toBeNull();
  });

  it('says the numbers can go down while channels are being read', async () => {
    reads.getCreators.mockResolvedValueOnce(pageOf([row({})], { naming: 12 }));
    await render();
    expect($('[data-slot=creators-naming]')!.textContent).toContain('12 YouTube videos belong');
    await click(button('Refresh'));
    expect($('[data-slot=creators-naming]')).toBeNull();
  });
});

describe('a person', () => {
  it('shows what is cited, every prompt on Show all, and no message to send', async () => {
    await render();
    await click($('[data-creator-open="youtube:@daily"]'));
    const dialog = $('[data-slot=creator-dialog]')!;
    expect(dialog.textContent).toContain('Northbound is in 15.');
    expect(dialog.querySelector('[data-creator-item] a')!.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=abcdefghijk',
    );
    expect(dialog.querySelectorAll('[data-creator-prompt]')).toHaveLength(3);
    await click(dialog.querySelector('[data-creator-prompts-all]'));
    expect(dialog.querySelectorAll('[data-creator-prompt]')).toHaveLength(4);
    expect(dialog.querySelector('textarea')).toBeNull();
  });

  it('reminds to mark a paid piece as an ad once followed', async () => {
    reads.getCreators.mockResolvedValue(
      pageOf([row({ follow: { stage: 'following', note: '', liveOn: null } })]),
    );
    await render();
    await click($('[data-creator-open="youtube:@daily"]'));
    expect($('[data-slot=creator-dialog]')!.textContent).toContain('marked as an ad');
  });

  it('points to the rules of a followed community, which has no account to join', async () => {
    reads.getCreators.mockResolvedValue(
      pageOf([
        row({
          key: 'reddit:r/coffee',
          kind: 'community',
          label: 'r/coffee',
          follow: { stage: 'following', note: '', liveOn: null },
        }),
      ]),
    );
    await render();
    await click($('[data-creator-open="reddit:r/coffee"]'));
    const dialog = $('[data-slot=creator-dialog]')!;
    expect(dialog.textContent).toContain("Read the community's rules first");
    expect(dialog.querySelector('[data-creator-join]')).toBeNull();
  });
});

describe('Contact and Results', () => {
  const followed = row({ follow: { stage: 'agreed', note: '', liveOn: null } });

  it('moves a person one step on', async () => {
    reads.getCreators.mockResolvedValue(pageOf([followed]));
    window.history.replaceState(null, '', '/dashboard/influencers?tab=contact');
    await render();
    await click(button("It's live"));
    expect(writes.updateCreator).toHaveBeenCalledWith({
      brandId: 'b1',
      key: 'youtube:@daily',
      change: { stage: 'live' },
    });
    expect($('[data-creator-column=live]')!.textContent).toContain('Coffee Daily');
  });

  const drag = async (type: string, target: Element) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { setData: () => {}, types: [] } });
    await act(async () => void target.dispatchEvent(event));
    return event;
  };
  const board = async (...creators: CreatorRow[]) => {
    reads.getCreators.mockResolvedValue(pageOf(creators));
    window.history.replaceState(null, '', '/dashboard/influencers?tab=contact');
    await render();
  };

  it('moves a dragged card to the column it is dropped on, backwards too', async () => {
    await board(followed);
    await drag('dragstart', $('[data-creator-card="youtube:@daily"]')!);
    const column = $('[data-creator-column=contacted]')!;
    expect((await drag('dragover', column)).defaultPrevented).toBe(true);
    await drag('drop', column);
    expect(writes.updateCreator).toHaveBeenCalledWith({
      brandId: 'b1',
      key: 'youtube:@daily',
      change: { stage: 'contacted' },
    });
    expect($('[data-creator-column=contacted]')!.textContent).toContain('Coffee Daily');
  });

  it('keeps the publish day of a card dragged back to Live', async () => {
    await board(row({ follow: { stage: 'agreed', note: '', liveOn: '2026-12-01' } }));
    await drag('dragstart', $('[data-creator-card="youtube:@daily"]')!);
    await drag('drop', $('[data-creator-column=live]')!);
    expect(writes.updateCreator).toHaveBeenCalledWith(
      expect.objectContaining({ change: { stage: 'live', liveOn: '2026-12-01' } }),
    );
  });

  it('takes no community past its two stages, and saves nothing on its own column', async () => {
    await board(
      row({
        key: 'reddit:r/coffee',
        kind: 'community',
        label: 'r/coffee',
        follow: { stage: 'contacted', note: '', liveOn: null },
      }),
    );
    await drag('dragstart', $('[data-creator-card="reddit:r/coffee"]')!);
    const agreed = $('[data-creator-column=agreed]')!;
    expect((await drag('dragover', agreed)).defaultPrevented).toBe(false);
    await drag('drop', agreed);
    await drag('drop', $('[data-creator-column=contacted]')!);
    expect(writes.updateCreator).not.toHaveBeenCalled();
  });

  it('compares only with enough answers on both sides', async () => {
    reads.getCreators.mockResolvedValue(
      pageOf([row({ follow: { stage: 'live', note: '', liveOn: '2026-12-01' } })]),
    );
    const result = {
      key: 'youtube:@daily',
      label: 'Coffee Daily',
      liveOn: '2026-12-01',
      days: 21,
      before: { answers: 50, named: 4 },
      after: { answers: 20, named: 7 },
    };
    reads.getCreatorResults.mockResolvedValue([result]);
    window.history.replaceState(null, '', '/dashboard/influencers?tab=results');
    await render();
    expect(container.textContent).toContain('your name went from 8% to 35%');
    act(() => root.unmount());
    root = createRoot(container);
    reads.getCreatorResults.mockResolvedValue([{ ...result, after: { answers: 9, named: 7 } }]);
    await render();
    expect(container.textContent).toContain('Too few answers yet to compare.');
  });
});
