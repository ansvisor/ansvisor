import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { TopicMapData } from '@/lib/topics/map';

/**
 * Topics › Map (#3476): prompts, topics and the sites AI cites, joined by
 * lines. A topic or a site is picked with a click or Enter, which names it
 * below with Open; Esc clears it. Hover or focus shows its counts.
 */

const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));

const { TopicMap } = await import('./_topic-map');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const data = (over: Partial<TopicMapData> = {}): TopicMapData => ({
  topics: [
    { id: 't1', name: 'CRM software', mentions: 9, citations: 20, visibility: 61, promptCount: 4 },
    {
      id: 't2',
      name: 'Email marketing',
      mentions: 3,
      citations: 8,
      visibility: 22,
      promptCount: 2,
    },
  ],
  totalTopics: 2,
  prompts: [
    { id: 'p1', text: 'best crm for startups', topicId: 't1', mentions: 5 },
    { id: 'p2', text: 'crm with invoicing', topicId: 't1', mentions: 1 },
    { id: 'p3', text: 'email tool for shops', topicId: 't2', mentions: 2 },
  ],
  links: [
    { topicId: 't1', domain: 'acme.example', citations: 12 },
    { topicId: 't1', domain: 'rival.example', citations: 8 },
    { topicId: 't2', domain: 'rival.example', citations: 5 },
    { topicId: 't2', domain: 'forum.example', citations: 3 },
  ],
  siteKinds: { 'acme.example': 'you', 'rival.example': 'competitor', 'forum.example': 'other' },
  siteTotals: {},
  ...over,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  push.mockClear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function render(d: TopicMapData = data()) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TopicMap data={d} />
      </NextIntlClientProvider>,
    );
  });
}

const node = (label: string) =>
  [...container.querySelectorAll<SVGGElement>('g[aria-label]')].find((g) =>
    g.getAttribute('aria-label')!.startsWith(label),
  )!;
const detail = () => container.querySelector('[data-slot="topic-map-detail"]')!.textContent;
const opacityOf = (label: string) => node(label).getAttribute('class')!.includes('opacity-20');
const press = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;

describe('TopicMap', () => {
  it('draws the three columns with labels named for screen readers', async () => {
    await render();
    expect(container.textContent).toContain('Sites AI cites');
    expect(node('CRM software').getAttribute('aria-label')).toBe(
      'CRM software: 9 mentions, 20 citations',
    );
    expect(node('acme.example').getAttribute('aria-label')).toBe(
      'acme.example, Your site: 12 citations',
    );
    // Each topic's most mentioned prompt, until a topic is picked.
    expect(node('best crm for startups')).toBeTruthy();
    expect(node('crm with invoicing')).toBeUndefined();
    expect(detail()).toContain('Pick a topic');
    // A line per prompt and per topic-site citation.
    expect(container.querySelectorAll('svg[role="group"] > g[aria-hidden] path')).toHaveLength(
      2 + 4,
    );
  });

  it('picks a topic with a click: its prompts and sites come forward, with Open', async () => {
    await render();
    await act(async () =>
      node('CRM software').dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
    expect(node('CRM software').getAttribute('aria-pressed')).toBe('true');
    expect(node('crm with invoicing')).toBeTruthy();
    expect(opacityOf('forum.example')).toBe(true);
    expect(opacityOf('acme.example')).toBe(false);
    expect(detail()).toContain('9 mentions · 20 citations · 4 prompts · 2 sites');
    expect(detail()).not.toContain("your site isn't cited");
    await act(async () => button('Open').click());
    expect(push).toHaveBeenCalledWith('/dashboard/prompts/topics/t1');
  });

  it("says when a topic's sites leave out the brand's own", async () => {
    await render();
    await press(node('Email marketing'), 'Enter');
    expect(detail()).toContain("your site isn't cited");
  });

  it('picks a site with the keyboard, and Esc clears it', async () => {
    await render();
    await press(node('rival.example'), 'Enter');
    expect(detail()).toContain('Competitor site · 13 citations in 2 topics');
    expect(opacityOf('CRM software')).toBe(false);
    await act(async () => button('Open').click());
    expect(push).toHaveBeenCalledWith('/dashboard/citations?q=rival.example');
    await press(window as unknown as Element, 'Escape');
    expect(detail()).toContain('Pick a topic');
    expect(opacityOf('forum.example')).toBe(false);
  });

  it('shows the counts on hover', async () => {
    await render();
    await act(async () =>
      node('Email marketing').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })),
    );
    const tip = container.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toContain('Email marketing');
    expect(tip?.textContent).toContain('Visibility22');
  });

  it('notes when topics are left out, and says when there are none', async () => {
    await render(data({ totalTopics: 34 }));
    expect(container.textContent).toContain(
      'Showing the top 20 of 34 topics and up to 10 sites per topic.',
    );
    await render(data({ topics: [], totalTopics: 0, prompts: [], links: [] }));
    expect(container.querySelector('[data-slot="topic-map-empty"]')?.textContent).toBe(
      'No topics with answers in this period yet.',
    );
  });
});
