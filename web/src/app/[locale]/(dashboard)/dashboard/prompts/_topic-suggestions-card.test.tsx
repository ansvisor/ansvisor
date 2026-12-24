import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { TopicSuggestionsCard } from './_topic-suggestions-card';

/**
 * Topic Suggestions by role: generating ideas costs AI, so Generate and
 * Refresh are an admin's or a manager's (2026-10-29); anyone else reads the
 * ideas and who can generate them.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({
  getTopicSuggestions: vi.fn(),
  refreshTopicSuggestions: vi.fn(),
  acceptTopicSuggestion: vi.fn(),
  dismissTopicSuggestion: vi.fn(),
}));
vi.mock('@/lib/actions/topic-suggestions', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

let container: HTMLDivElement;
let root: Root;
// The workspace's plan: active unless a test says it's read-only.
let isLocked = false;
const openUpgrade = vi.fn();
const onAccepted = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  isLocked = false;
  // The card remembers being open; each test starts it collapsed.
  try {
    localStorage.clear();
  } catch {
    // No storage: the card starts collapsed anyway.
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

type Idea = { id: string; name: string; source?: string; sourceData?: unknown };

async function render(canManage: boolean, ideas: Idea[] = []) {
  await mount(canManage, ideas);
  // Collapsed at first: opening it reads the ideas.
  await act(async () => container.querySelector<HTMLElement>('[aria-expanded]')!.click());
  await act(async () => {});
}

/** The card as the tab renders it, closed; `ready` once the tab's own data is in. */
async function mount(canManage: boolean, ideas: Idea[], ready = false) {
  actions.getTopicSuggestions.mockResolvedValue({
    ok: true,
    suggestions: ideas.map((idea) => ({
      source: 'llm',
      sourceData: null,
      ...idea,
      brand_id: 'b1',
      status: 'new',
      reason: null,
    })),
  });
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <TopicSuggestionsCard
            brandId="b1"
            canManage={canManage}
            onAccepted={onAccepted}
            ready={ready}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

/** Each button by its name: an icon's aria-label, else its words. */
const labels = () =>
  [...container.querySelectorAll('button')].map(
    (b) => b.getAttribute('aria-label') ?? b.textContent,
  );
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!;

describe('TopicSuggestionsCard by role', () => {
  it('offers an admin or a manager Generate Suggestions and Refresh', async () => {
    await render(true);
    expect(labels()).toContain('Generate Suggestions');
    expect(labels()).toContain('Refresh topic suggestions');
    expect(container.textContent).not.toContain('Ask an admin or a manager');
  });

  it('tells an analyst or an agency partner who generates them, with no way to start it', async () => {
    await render(false);
    expect(labels()).not.toContain('Generate Suggestions');
    expect(labels()).not.toContain('Refresh topic suggestions');
    expect(container.textContent).toContain(
      'Ask an admin or a manager to generate topic suggestions.',
    );
    expect(actions.refreshTopicSuggestions).not.toHaveBeenCalled();
  });

  it('shows an analyst the ideas, without accepting or dismissing them', async () => {
    await render(false, [{ id: 't1', name: 'Office coffee' }]);
    expect(container.textContent).toContain('Office coffee');
    expect(container.querySelectorAll('li button')).toHaveLength(0);
  });
});

describe('TopicSuggestionsCard — categories from the catalog (AC plan P-8)', () => {
  it('marks a category no topic covers as Product catalog, with its products in stock', async () => {
    await render(true, [
      {
        id: 't1',
        name: 'Tents',
        source: 'catalog',
        sourceData: { category: 'Camping > Tents', categoryId: 'c-tents', products: 9, inStock: 7 },
      },
      { id: 't2', name: 'Office coffee' },
    ]);
    const [catalog, idea] = [...container.querySelectorAll('li')];
    expect(catalog.textContent).toContain('Tents');
    expect(catalog.textContent).toContain('Product catalog');
    expect(catalog.textContent).toContain(
      "From your catalog's “Camping > Tents” category: 7 products in stock, and no topic covers it yet.",
    );
    expect(idea.textContent).not.toContain('Product catalog');
    // Added and dismissed as any idea.
    expect(catalog.querySelectorAll('button')).toHaveLength(2);
    // Cream and gold, as the Suggestions tab marks the catalog.
    const badge = catalog.querySelector('[data-source="catalog"]')!;
    expect(badge.className).toContain('border-gold/35');
    expect(badge.className).toContain('bg-gold/12');
    expect(badge.querySelector('svg')!.getAttribute('class')).toContain('text-gold-foreground');
  });
});

describe("TopicSuggestionsCard — topics from the brand's Search Console and GA4", () => {
  const fromData = [
    {
      id: 't1',
      name: 'Cold brew',
      source: 'gsc',
      sourceData: { query: 'cold brew ratio', impressions: 1240 },
    },
    {
      id: 't2',
      name: 'Latte art',
      source: 'ga',
      sourceData: { page: '/guides/latte-art', title: 'How to pour latte art', sessions: 320 },
    },
    {
      id: 't3',
      name: 'Milk frothers',
      source: 'ga',
      sourceData: { page: '/guides/milk-frothers', sessions: 1 },
    },
    { id: 't4', name: 'Office coffee' },
  ];

  it('marks a topic from Search Console in green, with its search and impressions', async () => {
    await render(true, fromData);
    const row = container.querySelectorAll('li')[0];
    const badge = row.querySelector('[data-source="gsc"]')!;
    expect(badge.textContent).toBe('Search Console');
    expect(badge.className).toContain('bg-emerald-50');
    expect(badge.className).toContain('dark:bg-emerald-950/40');
    expect(badge.getAttribute('title')).toContain('Google Search Console');
    expect(badge.querySelector('svg')!.getAttribute('class')).toContain('text-emerald-600');
    expect(row.textContent).toContain(
      'Searches for “cold brew ratio” showed your site 1,240 times on Google in the last 28 days, and no topic covers them yet.',
    );
  });

  it("marks a topic from GA4 in orange, with its page's title and visits", async () => {
    await render(true, fromData);
    const [, titled, untitled, idea] = [...container.querySelectorAll('li')];
    const badge = titled.querySelector('[data-source="ga"]')!;
    expect(badge.textContent).toBe('Google Analytics (GA4)');
    expect(badge.className).toContain('bg-orange-50');
    expect(badge.className).toContain('dark:text-orange-200');
    expect(badge.querySelector('svg')!.getAttribute('class')).toContain('text-orange-600');
    expect(titled.textContent).toContain(
      'Your page “How to pour latte art” had 320 visits in the last 28 days, and no topic covers its subject yet.',
    );
    // A page that couldn't be read is named by its address.
    expect(untitled.textContent).toContain('Your page “/guides/milk-frothers” had 1 visit');
    expect(idea.querySelector('[data-source]')).toBeNull();
  });
});

/**
 * The card as the owner's mockup draws it (2026-11-30): a header that folds,
 * with the ideas' count and Refresh as an icon; the ideas in two columns, each
 * with + (add) and × (dismiss); "N more suggestions" past the first six.
 */
describe("TopicSuggestionsCard — the mockup's layout", () => {
  const ideas = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `s${i + 1}`, name: `Idea ${i + 1}` }));
  const rows = () => [...container.querySelectorAll('li')];
  const tip = () => document.querySelector('[data-slot="tooltip-content"]');

  it('shows the ideas in a two-column grid, each with its name, + and ×', async () => {
    await render(true, ideas(3));
    const grid = container.querySelector('ul[data-slot="topic-suggestions-grid"]')!;
    expect(grid.className).toContain('grid');
    expect(grid.className).toContain('sm:grid-cols-2');
    expect(rows().map((li) => li.textContent)).toEqual(['Idea 1', 'Idea 2', 'Idea 3']);
    for (const li of rows()) {
      expect([...li.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
        'Add to tracked topics',
        'Dismiss suggestion',
      ]);
    }
  });

  it('counts the ideas in the header, open or folded', async () => {
    await render(true, ideas(3));
    const header = container.querySelector<HTMLElement>('[aria-expanded]')!;
    const count = () => header.querySelector('[data-slot="badge"]')?.textContent;
    expect(count()).toBe('3');
    await act(async () => header.click());
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.querySelector('[data-topic-ideas-strip]')?.textContent).toContain(
      '3 new topic ideas',
    );
    expect(rows()).toHaveLength(0);
  });

  it('adds an idea with + and tells the tab, which reads its topics again', async () => {
    actions.acceptTopicSuggestion.mockResolvedValue(undefined);
    await render(true, ideas(2));
    await act(async () => rows()[0].querySelector('button')!.click());
    await act(async () => {});
    expect(actions.acceptTopicSuggestion).toHaveBeenCalledExactlyOnceWith('s1');
    expect(onAccepted).toHaveBeenCalledTimes(1);
    expect(rows().map((li) => li.textContent)).toEqual(['Idea 2']);
  });

  it('dismisses an idea with ×', async () => {
    actions.dismissTopicSuggestion.mockResolvedValue(undefined);
    await render(true, ideas(2));
    await act(async () => rows()[1].querySelectorAll('button')[1].click());
    expect(actions.dismissTopicSuggestion).toHaveBeenCalledExactlyOnceWith('s2');
    expect(rows().map((li) => li.textContent)).toEqual(['Idea 1']);
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('refreshes from the icon, named Refresh on hover', async () => {
    actions.refreshTopicSuggestions.mockResolvedValue([
      { id: 'n1', name: 'Fresh idea', source: 'llm', sourceData: null, reason: null },
    ]);
    await render(true, ideas(1));
    const refresh = button('Refresh topic suggestions');
    expect(refresh.textContent).toBe('');
    await act(async () => {
      const wrapper = refresh.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
      wrapper.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      wrapper.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      wrapper.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(tip()?.textContent).toBe('Refresh');
    await act(async () => refresh.click());
    expect(actions.refreshTopicSuggestions).toHaveBeenCalledExactlyOnceWith('b1');
    expect(rows().map((li) => li.textContent)).toEqual(['Fresh idea']);
  });

  it('shows six ideas, then "N more suggestions" for the rest, and folds them back', async () => {
    await render(true, ideas(9));
    expect(rows()).toHaveLength(6);
    await act(async () => button('3 more suggestions').click());
    expect(rows()).toHaveLength(9);
    await act(async () => button('Show fewer').click());
    expect(rows()).toHaveLength(6);
  });

  it('has no "more" line with six ideas or fewer', async () => {
    await render(true, ideas(6));
    expect(rows()).toHaveLength(6);
    expect(container.textContent).not.toContain('more suggestion');
  });

  it('opens the upgrade dialog from +, × and Refresh on a read-only workspace', async () => {
    isLocked = true;
    await render(true, ideas(1));
    const [add, dismiss] = rows()[0].querySelectorAll('button');
    await act(async () => add.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding topics needs a plan');
    await act(async () => dismiss.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Dismissing suggestions needs a plan');
    await act(async () => button('Refresh topic suggestions').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Suggesting topics needs a plan');
    expect(actions.acceptTopicSuggestion).not.toHaveBeenCalled();
    expect(actions.dismissTopicSuggestion).not.toHaveBeenCalled();
    expect(actions.refreshTopicSuggestions).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(1);
  });
});

describe('TopicSuggestionsCard — the open strip (topic suggestions mockup, 2026-12-11)', () => {
  const strip = () => container.querySelector('[data-topic-ideas-strip]');
  const link = () => container.querySelector<HTMLAnchorElement>('a[href*="discover-topics"]');

  it('reads nothing until the tab has its data, then names the ideas, measured first', async () => {
    const four = [
      { id: 'a', name: 'Organic cotton' },
      { id: 'b', name: 'School uniforms', source: 'catalog' },
      { id: 'c', name: 'Raincoats', source: 'fanout' },
      { id: 'd', name: 'Size guide' },
    ];
    await mount(true, four, false);
    expect(actions.getTopicSuggestions).not.toHaveBeenCalled();
    expect(strip()).toBeNull();

    await mount(true, four, true);
    expect(actions.getTopicSuggestions).toHaveBeenCalledWith('b1');
    expect(strip()?.textContent).toBe('4 new topic ideas· School uniforms, Raincoats, +2');
    expect(link()?.getAttribute('href')).toBe('/dashboard/prompts/suggestions#discover-topics');
    expect(link()?.textContent).toBe('Go to suggestions');
  });

  it('names one idea without a "+"', async () => {
    await mount(true, [{ id: 'a', name: 'Raincoats' }], true);
    expect(strip()?.textContent).toBe('1 new topic idea· Raincoats');
  });

  it("gives an analyst the names, not the link: the ideas' card is a manager's", async () => {
    await mount(false, [{ id: 'a', name: 'Raincoats' }], true);
    expect(strip()).not.toBeNull();
    expect(link()).toBeNull();
  });

  it('is the closed line as before without ideas', async () => {
    await mount(true, [], true);
    expect(strip()).toBeNull();
    expect(container.textContent).toContain('Topic Suggestions');
  });
});
