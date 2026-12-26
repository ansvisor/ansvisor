import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { trackSuggestions } from '@/lib/actions/prompt-suggestions';
import { sendTopicOpportunityToActionCenter } from '@/lib/actions/topic';
import { getLocationQuota } from '@/lib/visibility-reads';
import { Opportunities } from './_opportunities';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/actions/prompt-suggestions', () => ({ trackSuggestions: vi.fn() }));
vi.mock('@/lib/actions/topic', () => ({ sendTopicOpportunityToActionCenter: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => ({ getLocationQuota: vi.fn() }));
vi.mock('@/lib/actions/content', () => ({
  generateOpportunitiesOnDemand: vi.fn(),
  getGenerationJobStatus: vi.fn(),
  getOpportunity: vi.fn(),
}));
vi.mock('@/lib/actions/content-drafts', () => ({
  createContentDraft: vi.fn(),
  importContentPage: vi.fn(),
  startAgentWriting: vi.fn(),
  getContentDraft: vi.fn(),
}));
// The viewer: a manager unless a test says otherwise.
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: viewer.canManage }),
}));

let container: HTMLDivElement;
let root: Root;

// The plan's prompt locations: unlimited unless a test says otherwise.
const unlimited = {
  maxPrompts: -1,
  used: 12,
  planId: 'self_hosted' as const,
  planName: 'Self-hosted',
  region: 'US',
};

beforeEach(() => {
  viewer.canManage = true;
  vi.mocked(getLocationQuota).mockReset().mockResolvedValue(unlimited);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const suggestion = (id: string, topic: string | null, estVolume: number) => ({
  id,
  text: `Prompt ${id}`,
  topicId: topic ? `t-${topic}` : null,
  topicName: topic,
  estVolume,
  relevance: 0.9,
});

describe('Opportunities — no guessed AI searches (owner, 2026-12-14)', () => {
  it("ranks by the suggestions' guessed searches without showing them", async () => {
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={[
              suggestion('s1', 'Espresso', 800),
              suggestion('s2', 'Espresso', 400),
              suggestion('s3', null, 350),
            ]}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
    expect(container.querySelector('button[aria-label*="a month, estimated"]')).toBeNull();
    expect(container.textContent).toContain('2 prompts');
    expect(container.textContent).not.toContain('/mo');
    expect(container.textContent).not.toContain('~');
    // The topic, with the bigger guess, still comes first.
    expect(container.textContent!.indexOf('Espresso')).toBeLessThan(
      container.textContent!.indexOf('Prompt s3'),
    );
  });
});

describe("Opportunities' Track and Suggest content by role", () => {
  const render = (suggestions: ReturnType<typeof suggestion>[]) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={suggestions}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
  const labels = () => [...container.querySelectorAll('button')].map((b) => b.textContent);
  const prompt = [suggestion('s3', null, 350)];
  const topic = [suggestion('s1', 'Espresso', 800), suggestion('s2', 'Espresso', 400)];

  it('offers an admin or a manager Track and Suggest content', async () => {
    await render(prompt);
    expect(labels()).toContain('Track');
    expect(labels()).toContain('Suggest content');
    expect(container.textContent).not.toContain('Ask an admin or a manager');
  });

  it('leaves both out for an analyst or an agency partner, who read who can', async () => {
    viewer.canManage = false;
    await render(prompt);
    expect(labels()).not.toContain('Track');
    expect(labels()).not.toContain('Suggest content');
    expect(container.textContent).toContain(
      'Ask an admin or a manager to track these prompts or suggest content for them.',
    );
  });

  it("keeps a topic's Send action for an analyst, without Track", async () => {
    viewer.canManage = false;
    await render(topic);
    expect(labels()).toContain('Send action');
    expect(labels()).not.toContain('Review & track');
    expect(container.textContent).toContain('Ask an admin or a manager to add prompts.');
  });
});

describe('Opportunities on a read-only workspace (plan not active)', () => {
  const openUpgrade = vi.fn();
  const render = (isLocked: boolean) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
          >
            <Opportunities
              brandId="b1"
              suggestions={[suggestion('s1', 'Espresso', 800), suggestion('s2', 'Espresso', 400)]}
              trackedTopicIds={[]}
              topics={null}
              entities={null}
              contentUsage={null}
              onTracked={() => {}}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      ),
    );
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    ) as HTMLButtonElement;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    vi.mocked(trackSuggestions).mockResolvedValue({ trackedIds: ['s1', 's2'], skippedIds: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the upgrade dialog from a topic’s Review & track and Send action, and runs neither', async () => {
    await render(true);
    await act(async () => button('Review & track').click());
    // Nothing opens to review: the plan comes first.
    expect(button('Track 2 prompts')).toBeUndefined();
    expect(openUpgrade).toHaveBeenLastCalledWith('Tracking prompts needs a plan');
    await act(async () => button('Send action').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Sending actions needs a plan');
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(trackSuggestions).not.toHaveBeenCalled();
    expect(sendTopicOpportunityToActionCenter).not.toHaveBeenCalled();
    // No tab is opened for a Track that doesn't run.
    expect(window.open).not.toHaveBeenCalled();
  });

  it('tracks on an active plan', async () => {
    await render(false);
    await act(async () => button('Review & track').click());
    await act(async () => button('Track 2 prompts').click());
    expect(trackSuggestions).toHaveBeenCalledWith(
      ['s1', 's2'],
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(openUpgrade).not.toHaveBeenCalled();
    // No blank tab: the page stays, and the toast opens Tracked Prompts when asked.
    expect(window.open).not.toHaveBeenCalled();
  });
});

/**
 * Track on a brand without topics: prompts are grouped under topics, so it
 * asks for one first, with a way to the Topics tab, and tracks nothing.
 */
describe('Opportunities on a brand without topics', () => {
  const render = () =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={[suggestion('s1', 'Espresso', 800), suggestion('s2', 'Espresso', 400)]}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    );
  const addTopicLink = () =>
    [...document.querySelectorAll('a')].find((a) => a.textContent === 'Add a topic');

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    vi.mocked(trackSuggestions).mockResolvedValue({
      trackedIds: [],
      skippedIds: [],
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for a topic first, with a way to the Topics tab, and keeps the topic on the card', async () => {
    await render();
    await act(async () => button('Review & track')!.click());
    await act(async () => button('Track 2 prompts')!.click());
    expect(document.body.textContent).toContain('Add a topic first');
    expect(addTopicLink()?.getAttribute('href')).toBe('/dashboard/prompts/topics?new=1');
    expect(button('Review & track')).toBeDefined();
  });
});

/**
 * Review before tracking: a topic opens inline with its suggested prompts,
 * ticked, and what tracking them uses of the plan's prompt locations (one
 * each, at the brand's location); Track N sends only the ticked ones.
 */
describe('Opportunities — review a topic before tracking it', () => {
  const topic = [
    suggestion('s1', 'Espresso', 800),
    suggestion('s2', 'Espresso', 400),
    suggestion('s3', 'Espresso', 200),
  ];
  const render = (suggestions: ReturnType<typeof suggestion>[] = topic) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={suggestions}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    );
  const boxes = () => [...container.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')];
  const ticked = () =>
    boxes()
      .filter((b) => b.getAttribute('aria-checked') === 'true')
      .map((b) => container.querySelector(`label[for="${b.id}"]`)?.textContent);
  const limited = (maxPrompts: number, used: number) =>
    vi.mocked(getLocationQuota).mockResolvedValue({
      maxPrompts,
      used,
      planId: 'starter',
      planName: 'Starter',
      region: 'US',
    });

  beforeEach(() => {
    vi.mocked(trackSuggestions).mockReset().mockResolvedValue({ trackedIds: [], skippedIds: [] });
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('expands and collapses from Review & track and from the title, wired for assistive tech', async () => {
    await render();
    const review = button('Review & track')!;
    const title = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Espresso'),
    )!;
    expect(review.getAttribute('aria-expanded')).toBe('false');
    expect(boxes()).toHaveLength(0);

    await act(async () => review.click());
    const panelId = review.getAttribute('aria-controls')!;
    expect(document.getElementById(panelId)).not.toBeNull();
    expect(review.getAttribute('aria-expanded')).toBe('true');
    expect(title.getAttribute('aria-expanded')).toBe('true');
    expect(title.getAttribute('aria-controls')).toBe(panelId);
    // Each prompt by its text alone, with no guessed searches.
    expect(document.getElementById(panelId)!.textContent).toContain('Prompt s1');
    expect(document.getElementById(panelId)!.textContent).not.toContain('/mo');

    await act(async () => title.click());
    expect(document.getElementById(panelId)).toBeNull();
    await act(async () => title.click());
    expect(boxes()).toHaveLength(3);
    await act(async () => button('Cancel')!.click());
    expect(boxes()).toHaveLength(0);
  });

  it('ticks every prompt by default, and tracks only the ticked ones', async () => {
    await render();
    await act(async () => button('Review & track')!.click());
    expect(ticked()).toEqual(['Prompt s1', 'Prompt s2', 'Prompt s3']);
    expect(button('Track 3 prompts')).toBeDefined();

    await act(async () => boxes()[1].click());
    expect(button('Track 2 prompts')).toBeDefined();
    await act(async () => button('Track 2 prompts')!.click());
    expect(trackSuggestions).toHaveBeenCalledWith(
      ['s1', 's3'],
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
  });

  it('turns Track off when nothing is ticked', async () => {
    await render();
    await act(async () => button('Review & track')!.click());
    for (const box of boxes()) await act(async () => box.click());
    expect(button('Track 0 prompts')!.disabled).toBe(true);
  });

  it('shows the room left in the header and what tracking uses, at the brand’s location', async () => {
    limited(50, 44);
    await render();
    expect(container.textContent).toContain('44 of 50 prompt locations used · 6 left');
    await act(async () => button('Review & track')!.click());
    expect(container.textContent).toContain(
      'Uses 3 of your 6 prompt locations left · in 🇺🇸 United States',
    );
    expect(container.textContent).not.toContain('Room for');
  });

  it('hides the room on an unlimited plan, and when it can’t be read', async () => {
    vi.mocked(getLocationQuota).mockResolvedValue(unlimited);
    await render();
    expect(container.textContent).not.toContain('prompt locations used');
    vi.mocked(getLocationQuota).mockRejectedValue(new Error('down'));
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(container.textContent).not.toContain('prompt locations used');
  });

  it('ticks the highest-volume prompts that fit, and says the rest wait or need slots', async () => {
    limited(50, 48);
    await render();
    await act(async () => button('Review & track')!.click());
    expect(ticked()).toEqual(['Prompt s1', 'Prompt s2']);
    expect(container.textContent).toContain(
      'Room for 2 now. Tick more and they wait for a free slot, or add slots.',
    );
    const addSlots = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Add slots',
    );
    expect(addSlots?.getAttribute('href')).toBe('/dashboard/settings/billing#plan-add-ons');

    // The rest can still be ticked: they wait, the plan full.
    await act(async () => boxes()[2].click());
    await act(async () => button('Track 3 prompts')!.click());
    expect(trackSuggestions).toHaveBeenCalledWith(
      ['s1', 's2', 's3'],
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
  });

  it('keeps a lone prompt’s direct Track, with what it uses', async () => {
    limited(50, 10);
    await render([suggestion('s9', null, 350)]);
    expect(button('Review & track')).toBeUndefined();
    expect(container.textContent).toContain('uses 1 prompt location');
    await act(async () => button('Track')!.click());
    expect(trackSuggestions).toHaveBeenCalledWith(
      ['s9'],
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(boxes()).toHaveLength(0);
  });
});

describe('Opportunities — Review & track waits for the room', () => {
  it('stays off while the prompt locations load, then opens with the ones that fit ticked', async () => {
    let resolve!: (q: Awaited<ReturnType<typeof getLocationQuota>>) => void;
    vi.mocked(getLocationQuota).mockReturnValue(new Promise((r) => (resolve = r)));
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={[suggestion('s1', 'Espresso', 800), suggestion('s2', 'Espresso', 400)]}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
    const review = () =>
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent === 'Review & track',
      )!;
    const title = () =>
      [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.startsWith('Espresso'),
      )!;
    expect(review().disabled).toBe(true);
    expect(title().disabled).toBe(true);
    await act(async () =>
      resolve({ maxPrompts: 50, used: 49, planId: 'starter', planName: 'Starter', region: 'US' }),
    );
    expect(review().disabled).toBe(false);
    await act(async () => review().click());
    const ticked = [
      ...container.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]'),
    ].filter((b) => b.getAttribute('aria-checked') === 'true');
    expect(ticked).toHaveLength(1);
  });
});

/** trackSuggestions takes at most 25 ids a call: a bigger topic goes in batches. */
describe('Opportunities — a topic of more than 25 prompts', () => {
  const many = Array.from({ length: 30 }, (_, i) => suggestion(`s${i + 1}`, 'Espresso', 1000 - i));
  const ids = many.map((s) => s.id);
  const render = (onTracked = vi.fn()) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={many}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={onTracked}
          />
        </NextIntlClientProvider>,
      ),
    );
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    )!;

  let warning: MockInstance<typeof toast.warning>;

  beforeEach(() => {
    warning = vi.spyOn(toast, 'warning');
    vi.mocked(trackSuggestions).mockReset();
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the ticked ids 25 at a time and counts the batches together', async () => {
    vi.mocked(trackSuggestions)
      .mockResolvedValueOnce({ trackedIds: ids.slice(0, 25), skippedIds: [] })
      .mockResolvedValueOnce({
        trackedIds: ids.slice(25, 29),
        waitingIds: ids.slice(27, 29),
        skippedIds: ids.slice(29),
      });
    const onTracked = vi.fn();
    await render(onTracked);
    await act(async () => button('Review & track').click());
    await act(async () => button('Track 30 prompts').click());
    expect(trackSuggestions).toHaveBeenNthCalledWith(
      1,
      ids.slice(0, 25),
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(trackSuggestions).toHaveBeenNthCalledWith(
      2,
      ids.slice(25),
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    // 29 added, 2 of them waiting: 27 are tracked and take room on the plan.
    expect(onTracked).toHaveBeenCalledWith(27);
    expect(warning).toHaveBeenCalledWith('27 added, 2 waiting · plan full', expect.anything());
  });

  it('stops at a batch that fails and reports what the earlier ones did', async () => {
    vi.mocked(trackSuggestions).mockResolvedValueOnce({
      trackedIds: ids.slice(0, 10),
      skippedIds: [],
      error: 'full',
      code: 'plan_limit',
    });
    const onTracked = vi.fn();
    await render(onTracked);
    await act(async () => button('Review & track').click());
    await act(async () => button('Track 30 prompts').click());
    expect(trackSuggestions).toHaveBeenCalledTimes(1);
    expect(onTracked).toHaveBeenCalledWith(10);
    expect(warning).toHaveBeenCalledWith(
      "Tracked 10 of 30: your plan's prompt locations are full.",
      expect.anything(),
    );
  });
});

/**
 * The Overview's first moves: Review & track there asks the card for its
 * item, which comes into view and, a topic, opens for review; what is
 * tracked is handed back so it leaves the moves too.
 */
describe('Opportunities asked for an item by the first moves', () => {
  const render = (
    openRequest: { key: string; n: number } | null,
    onHandled: (ids: string[]) => void = () => {},
  ) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={[suggestion('s1', 'Espresso', 800), suggestion('s2', 'Espresso', 400)]}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
            onHandled={onHandled}
            openRequest={openRequest}
          />
        </NextIntlClientProvider>,
      ),
    );
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === name,
    );

  // jsdom has no scrolling: a stand-in that records the call.
  const scrolled = vi.fn();
  const scrollIntoView = Element.prototype.scrollIntoView;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(trackSuggestions).mockResolvedValue({ trackedIds: ['s1', 's2'], skippedIds: [] });
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('brings the topic into view and opens it for review, once per request', async () => {
    await render(null);
    expect(button('Track 2 prompts')).toBeUndefined();

    await render({ key: 't-Espresso', n: 1 });
    expect(button('Track 2 prompts')).not.toBeUndefined();
    expect(scrolled).toHaveBeenCalledTimes(1);

    // Closed again, the same request doesn't open it again; a new one does.
    await act(async () => button('Cancel')!.click());
    await render({ key: 't-Espresso', n: 1 });
    expect(button('Track 2 prompts')).toBeUndefined();
    await render({ key: 't-Espresso', n: 2 });
    expect(button('Track 2 prompts')).not.toBeUndefined();
  });

  it('leaves alone a request made before it was shown', async () => {
    await render({ key: 't-Espresso', n: 3 });
    expect(button('Track 2 prompts')).toBeUndefined();
  });

  it('hands back what it tracked', async () => {
    const onHandled = vi.fn();
    await render(null, onHandled);
    await act(async () => button('Review & track')!.click());
    await act(async () => button('Track 2 prompts')!.click());
    expect(onHandled).toHaveBeenCalledWith(['s1', 's2']);
  });
});

/**
 * A list of suggestions makes no topic: a topic its suggestions name that the
 * brand doesn't have yet can still be sent, and sending makes it.
 */
describe('Opportunities with a topic not saved yet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendTopicOpportunityToActionCenter).mockResolvedValue({
      actionId: 'a1',
      actionNo: 7,
      created: true,
    });
  });

  it('keeps Send action on, and sends it without a topic id', async () => {
    const unsaved = (id: string, volume: number) => ({
      ...suggestion(id, 'Espresso', volume),
      topicId: null,
    });
    await act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Opportunities
            brandId="b1"
            suggestions={[unsaved('s1', 800), unsaved('s2', 400)]}
            trackedTopicIds={[]}
            topics={null}
            entities={null}
            contentUsage={null}
            onTracked={() => {}}
          />
        </NextIntlClientProvider>,
      ),
    );
    const send = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Send action',
    );
    expect(send?.disabled).toBe(false);
    await act(async () => send!.click());
    expect(sendTopicOpportunityToActionCenter).toHaveBeenCalledWith('b1', null, ['s1', 's2']);
  });
});

describe("Opportunities while the brand's first suggestions are written", () => {
  const render = (firstListPending: boolean, isLocked = false) =>
    act(async () =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <UpgradeDialogContext.Provider
            value={{ isLocked, reason: 'ended', adminName: null, openUpgrade: () => {} }}
          >
            <Opportunities
              brandId="b1"
              suggestions={[]}
              trackedTopicIds={[]}
              topics={null}
              entities={null}
              contentUsage={null}
              onTracked={() => {}}
              firstListPending={firstListPending}
            />
          </UpgradeDialogContext.Provider>
        </NextIntlClientProvider>,
      ),
    );
  const status = () => container.querySelector('[role="status"]');

  it('says they are being written, with no link that would write them again', async () => {
    await render(true);
    expect(status()?.textContent).toContain('Writing your first suggestions');
    expect(status()?.textContent).toContain('a few minutes after your first results come in');
    expect(container.textContent).not.toContain('No prompt suggestions yet');
    expect(container.querySelector('a')).toBeNull();
  });

  it('keeps the plain empty card for a brand that had a list, and where nothing runs', async () => {
    await render(false);
    expect(status()).toBeNull();
    expect(container.textContent).toContain('No prompt suggestions yet');
    expect(container.textContent).toContain('Open suggestions');
    // A read-only workspace or the demo brand: no list is being written.
    await render(true, true);
    expect(status()).toBeNull();
    expect(container.textContent).toContain('No prompt suggestions yet');
  });
});
