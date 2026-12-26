import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReads } from '@/lib/read-cache';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { DiscoverTopicsCard, useTopicIdeas } from './_discover-topics';

/**
 * "Discover new areas" on Prompts › Suggestions (topic suggestions mockup,
 * 2026-12-11): the measured ideas first, two shown and "Show N more" the
 * rest; "Get prompt ideas" writes five, all ticked, a store's buying ones
 * marked, and saves nothing; "Add topic and N prompts" sends the ticked
 * texts as edited; × hides the card.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({
  getTopicSuggestions: vi.fn(),
  refreshTopicSuggestions: vi.fn(),
  dismissTopicSuggestion: vi.fn(),
  writeIdeaPrompts: vi.fn(),
  addIdeaWithPrompts: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/actions/topic-suggestions', () => ({
  refreshTopicSuggestions: actions.refreshTopicSuggestions,
  dismissTopicSuggestion: actions.dismissTopicSuggestion,
}));
vi.mock('@/lib/prompt-tab-reads', () => ({
  getTopicSuggestions: actions.getTopicSuggestions,
}));
vi.mock('@/lib/actions/discover-topics', () => ({
  writeIdeaPrompts: actions.writeIdeaPrompts,
  addIdeaWithPrompts: actions.addIdeaWithPrompts,
}));
vi.mock('@/lib/actions/prompt', () => ({
  getLocationQuota: async () => ({ maxPrompts: 20, used: 10 }),
}));
vi.mock('@/components/prompts/waiting-for-spot', () => ({
  useWaitingForSpotToast: () => () => false,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('sonner', () => ({ toast: actions.toast }));

let container: HTMLDivElement;
let root: Root;
const onAdded = vi.fn();

const EVIDENCE = {
  llm: () => null,
  catalog: (id: string, name: string) => ({
    category: name,
    categoryId: `c-${id}`,
    products: 50,
    inStock: 42,
  }),
  fanout: (_id: string, name: string) => ({ query: `${name.toLowerCase()} for kids`, answers: 6 }),
  gsc: (_id: string, name: string) => ({ query: `${name.toLowerCase()} uk`, impressions: 1240 }),
  ga: (_id: string, name: string) => ({
    page: `/guides/${name.toLowerCase().replace(/ /g, '-')}`,
    sessions: 320,
  }),
};

const idea = (id: string, name: string, source: keyof typeof EVIDENCE = 'llm') => ({
  id,
  brandId: 'b1',
  name,
  reason: null,
  source,
  sourceData: EVIDENCE[source](id, name),
  status: 'new',
  generatedAt: '2026-12-11T00:00:00Z',
});

const TEN = [
  idea('i1', 'Organic cotton'),
  idea('i2', 'Size guide'),
  idea('i3', 'School uniforms', 'catalog'),
  idea('i4', 'Kids swimwear', 'catalog'),
  ...['Pyjamas', 'Winter coats', 'Party outfits', 'Baby gifts', 'Raincoats', 'Sneakers'].map(
    (name, i) => idea(`j${i}`, name),
  ),
];

const FIVE = [
  { text: 'best school uniform brands for primary school', buying: false },
  { text: 'where to buy affordable school uniforms online', buying: true },
  { text: 'what to look for in a school uniform', buying: false },
  { text: 'stain resistant school shirt recommendations', buying: true },
  { text: 'which size school uniform should i choose', buying: false },
];

function Harness() {
  const ideas = useTopicIdeas('b1', true);
  return <DiscoverTopicsCard brandId="b1" ideas={ideas} onAdded={onAdded} />;
}

function NotAllowed() {
  const ideas = useTopicIdeas('b1', false);
  return <DiscoverTopicsCard brandId="b1" ideas={ideas} />;
}

async function render(ideas = TEN) {
  actions.getTopicSuggestions.mockResolvedValue({ ok: true, suggestions: ideas });
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade: vi.fn() }}
        >
          <Harness />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const card = () => container.querySelector('[data-slot="discover-topics"]');
const findTopics = () =>
  container.querySelector<HTMLButtonElement>('[data-action="discover.findTopics"]');
const ideaNames = () =>
  [...container.querySelectorAll('[data-discover-idea] p.font-semibold')].map((p) => p.textContent);
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => (el as HTMLElement).click());
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  actions.writeIdeaPrompts.mockResolvedValue({ ok: true, prompts: FIVE });
  actions.addIdeaWithPrompts.mockResolvedValue({
    ok: true,
    topic: { id: 'topic-new', name: 'School uniforms' },
    added: 4,
    waiting: 0,
  });
  actions.dismissTopicSuggestion.mockResolvedValue({ success: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// Each test opens the page fresh: nothing kept from the one before.
afterEach(() => forgetReads());

describe('DiscoverTopicsCard', () => {
  it('shows the catalog ideas first, two of ten, then all and back', async () => {
    await render();

    expect(card()?.textContent).toContain('Discover new growth areas');
    expect(card()?.textContent).toContain('10 ideas');
    expect(ideaNames()).toEqual(['School uniforms', 'Kids swimwear']);
    expect(card()?.textContent).toContain('From your catalog');
    expect(card()?.textContent).toContain(
      '42 products in stock in your “School uniforms” category',
    );

    await click(button('Show 8 more'));
    expect(ideaNames()).toHaveLength(10);
    expect(ideaNames().slice(2, 4)).toEqual(['Organic cotton', 'Size guide']);
    expect(card()?.textContent).toContain('AI research');

    await click(button('Show less'));
    expect(ideaNames()).toHaveLength(2);
  });

  it('goes to two columns by its own width, and puts the buttons after the words (owner, 24 Dec 2026)', async () => {
    await render();
    expect(card()?.classList.contains('@container')).toBe(true);
    const list = card()!.querySelector('ul')!;
    expect(list.className).toContain('@3xl:grid-cols-2');
    expect(list.className).not.toContain('md:grid-cols-2');
    const row = list.querySelector('li[data-discover-idea]')!;
    // The text, then one group with Get prompt ideas and ×, which wraps under it.
    expect(row.className).toContain('flex-wrap');
    expect(row.children).toHaveLength(2);
    expect(row.children[1].textContent).toContain('Get prompt ideas');
  });

  it('puts ideas from AI searches after the catalog, with the search', async () => {
    await render([idea('l1', 'Size guide'), idea('f1', 'Raincoats', 'fanout'), ...TEN.slice(2, 3)]);
    expect(ideaNames()).toEqual(['School uniforms', 'Raincoats']);
    const row = container.querySelector('[data-discover-idea="f1"]')!;
    expect(row.textContent).toContain('From AI searches');
    expect(row.textContent).toContain(
      'AI searched “raincoats for kids” 6 times while answering your prompts.',
    );
  });

  it("marks Search Console's and GA4's ideas in their colours, with their numbers", async () => {
    await render([
      idea('f1', 'Raincoats', 'fanout'),
      idea('a1', 'Latte art', 'ga'),
      idea('g1', 'Cold brew', 'gsc'),
    ]);
    expect(ideaNames()).toEqual(['Cold brew', 'Latte art']);
    const gsc = container.querySelector('[data-discover-idea="g1"]')!;
    expect(gsc.querySelector('[data-source="gsc"]')?.textContent).toBe('Search Console');
    expect(gsc.querySelector('[data-source="gsc"]')?.className).toContain('emerald');
    expect(gsc.textContent).toContain(
      'Searches for “cold brew uk” showed your site 1,240 times on Google in the last 28 days',
    );
    const ga = container.querySelector('[data-discover-idea="a1"]')!;
    expect(ga.querySelector('[data-source="ga"]')?.className).toContain('orange');
    expect(ga.textContent).toContain('Your page “/guides/latte-art” had 320 visits');
  });

  it('reads the ideas with the tab, its frame in place meanwhile', async () => {
    actions.getTopicSuggestions.mockReturnValueOnce(new Promise(() => {}));
    await render();
    expect(actions.getTopicSuggestions).toHaveBeenCalledWith('b1');
    // The frame holds the card's place, so it never drops in late and moves
    // the list below (owner, 11 Dec 2026).
    expect(card()?.getAttribute('data-state')).toBe('loading');
    expect(card()?.getAttribute('aria-busy')).toBe('true');
    expect(card()?.querySelectorAll('li [data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(findTopics()?.disabled).toBe(true);
  });

  it('is a slim line with Find New Topics without ideas, and finds new ones', async () => {
    await render([]);
    expect(card()?.getAttribute('data-state')).toBe('slim');
    expect(card()?.textContent).toContain("Find topics your prompts don't cover yet.");
    actions.refreshTopicSuggestions.mockResolvedValue(TEN);
    await click(findTopics());
    expect(actions.refreshTopicSuggestions).toHaveBeenCalledWith('b1');
    expect(card()?.getAttribute('data-state')).toBeNull();
    expect(ideaNames()).toHaveLength(2);
  });

  it('shows nothing to someone the ideas are not for', async () => {
    actions.getTopicSuggestions.mockResolvedValue({ ok: true, suggestions: TEN });
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <NotAllowed />
        </NextIntlClientProvider>,
      );
    });
    expect(card()).toBeNull();
  });

  it('labels Find New Topics, in place of the old ↻', async () => {
    await render();
    expect(findTopics()?.title).toBe('Get new topic ideas');
    expect(card()?.querySelector('button[aria-label="Get new topic ideas"]')).toBeNull();
  });

  it('writes five prompts, all ticked with the buying ones marked, and Cancel saves nothing', async () => {
    await render();
    await click(container.querySelector('[data-discover-idea="i3"] button'));

    expect(actions.writeIdeaPrompts).toHaveBeenCalledWith('b1', 'i3', 5);
    const open = container.querySelector('[data-discover-open="i3"]')!;
    expect(open.textContent).toContain('New topic');
    expect(open.textContent).toContain('5 prompts');
    expect(open.querySelectorAll('[data-discover-prompt]')).toHaveLength(5);
    expect(open.querySelectorAll('[aria-checked="true"]')).toHaveLength(5);
    const buying = [...open.querySelectorAll('[data-discover-prompt]')].filter((li) =>
      li.textContent?.includes('Buying'),
    );
    expect(buying.map((li) => li.getAttribute('data-discover-prompt'))).toEqual(['1', '3']);
    expect(button('Add topic and 5 prompts')).toBeTruthy();

    await click(button('Cancel'));
    expect(container.querySelector('[data-discover-open]')).toBeNull();
    expect(ideaNames()).toEqual(['School uniforms', 'Kids swimwear']);
    expect(actions.addIdeaWithPrompts).not.toHaveBeenCalled();
  });

  it('writes again for 10 or 25 picked, the five first (owner, 2026-12-22)', async () => {
    await render();
    await click(container.querySelector('[data-discover-idea="i3"] button'));
    const counts = () => [
      ...container.querySelectorAll<HTMLButtonElement>('[data-slot="discover-count"] button'),
    ];
    expect(counts().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['5', 'true'],
      ['10', 'false'],
      ['25', 'false'],
    ]);
    await click(counts()[2]);
    expect(actions.writeIdeaPrompts).toHaveBeenLastCalledWith('b1', 'i3', 25);
    expect(actions.writeIdeaPrompts).toHaveBeenCalledTimes(2);
    expect(counts()[2].getAttribute('aria-pressed')).toBe('true');
  });

  it('adds the topic with the ticked prompts as edited, then drops the idea', async () => {
    await render();
    await click(container.querySelector('[data-discover-idea="i3"] button'));
    const open = container.querySelector('[data-discover-open="i3"]')!;

    await click(open.querySelector('[data-discover-prompt="2"] [data-slot="checkbox"]'));
    const input = open.querySelector<HTMLInputElement>('[data-discover-prompt="0"] input')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'best school uniform brands in 2027');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button('Add topic and 4 prompts'));

    expect(actions.addIdeaWithPrompts).toHaveBeenCalledWith(
      'b1',
      'i3',
      ['best school uniform brands in 2027', FIVE[1].text, FIVE[3].text, FIVE[4].text],
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(container.querySelector('[data-discover-added]')?.textContent).toContain(
      '“School uniforms” and 4 prompts added. First answers come within 24 hours.',
    );
    expect(container.querySelector('[data-discover-added] a')?.getAttribute('href')).toBe(
      '/dashboard/prompts/topics/topic-new',
    );
    expect(onAdded).toHaveBeenCalled();
    expect(ideaNames()).not.toContain('School uniforms');
    expect(card()?.textContent).toContain('9 ideas');
  });

  it('keeps the idea when nothing could be added', async () => {
    actions.addIdeaWithPrompts.mockResolvedValue({ ok: false, error: 'failed' });
    await render();
    await click(container.querySelector('[data-discover-idea="i3"] button'));
    await click(button('Add topic and 5 prompts'));

    expect(actions.toast.error).toHaveBeenCalledWith(
      'Couldn’t add them, so nothing was saved. Try again.'.replace('’', "'"),
    );
    expect(container.querySelector('[data-discover-open="i3"]')).toBeTruthy();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('hides with ×, remembered for the brand', async () => {
    await render();
    await click(
      container.querySelector('[data-slot="discover-topics"] button[aria-label^="Hide"]'),
    );
    expect(card()?.getAttribute('data-state')).toBe('slim');
    expect(ideaNames()).toEqual([]);
    expect(localStorage.getItem('aeo:discover-topics-hidden:b1')).toBe('1');
  });

  it('dismisses an idea with its ×', async () => {
    await render();
    await click(container.querySelector('[data-discover-idea="i3"] button[aria-label]'));
    expect(actions.dismissTopicSuggestion).toHaveBeenCalledWith('i3');
    expect(ideaNames()).toEqual(['Kids swimwear', 'Organic cotton']);
  });
});
