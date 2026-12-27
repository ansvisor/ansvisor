import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Affected } from '@/lib/action-center/affected';
import type { ActionTargets } from '@/lib/action-center/topic-targets';
import { AffectedTab } from './affected-tab';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const base: Affected = {
  prompts: [],
  pages: [],
  promptTotal: 0,
  pageTotal: 0,
  platforms: [],
  lostPages: [],
  competitors: [],
  topics: [],
  sources: [],
  sourceTotal: 0,
};

const headers = () => [...container.querySelectorAll('th')].map((th) => th.textContent);

describe('AffectedTab', () => {
  it('shows a lost citation row with its demand, page and what is cited instead', () => {
    render(
      <AffectedTab
        affected={{
          ...base,
          promptTotal: 1,
          prompts: [
            {
              id: 'p1',
              text: 'Which tools track AI search?',
              platforms: ['chatgpt-web'],
              lostPages: ['https://acme.example/blog/best-tools'],
              citedInstead: ['https://www.profound.com/features'],
              leaders: [],
              topics: [],
            },
          ],
        }}
        demand={
          new Map([
            [
              'p1',
              {
                bars: 4,
                level: 'high',
                total: 5300,
                keywords: [{ keyword: 'ai search tracking', searches: 5300 }],
                split: false,
                feeds: [],
                feedsTotal: 0,
                locationCode: null,
              },
            ],
          ])
        }
      />,
    );
    // Its Demand bars, as on Tracked Prompts, not estimated AI searches
    // (owner, 2026-12-14): the Google searches wait in the card they open.
    expect(headers()).toEqual(['Prompt', 'Demand', 'Lost on', 'Your lost page', 'Cited instead']);
    const cells = [...container.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells[1]).toBe('');
    expect(
      container
        .querySelector('td[data-demand="high"] [data-demand-bars="4"]')
        ?.getAttribute('aria-label'),
    ).toBe('Demand: 4 of 5');
    expect(container.textContent).not.toMatch(/\d+[,–]\d+|AI searches|Estimate/);
    expect(cells[3]).toContain('/blog/best-tools');
    expect(cells[4]).toContain('profound.com');
    // The prompt opens its page; its chart icon, the Positions panel.
    const links = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('/dashboard/prompts/p1');
    expect(links).toContain('/dashboard/prompts?tab=all&positions=p1');
  });

  it('leaves out columns nothing fills', () => {
    render(
      <AffectedTab
        affected={{
          ...base,
          promptTotal: 1,
          prompts: [
            {
              id: null,
              text: 'A prompt',
              platforms: [],
              lostPages: [],
              citedInstead: [],
              leaders: [],
              topics: [],
            },
          ],
        }}
        demand={null}
      />,
    );
    expect(headers()).toEqual(['Prompt']);
  });

  it('says how many there are when it lists only the first ones', () => {
    render(
      <AffectedTab
        affected={{
          ...base,
          promptTotal: 60,
          prompts: [
            {
              id: 'p1',
              text: 'One',
              platforms: [],
              lostPages: [],
              citedInstead: [],
              leaders: [],
              topics: [],
            },
          ],
        }}
        demand={null}
      />,
    );
    expect(container.textContent).toContain('60 prompts');
    expect(container.textContent).toContain('Showing 1 of 60');
  });

  it('lists the cited sites, and their prompts as examples without a count', () => {
    render(
      <AffectedTab
        affected={{
          ...base,
          sources: ['reviews.example', 'forum.example'],
          sourceTotal: 2,
          prompts: [
            {
              id: 'p1',
              text: 'One',
              platforms: [],
              lostPages: [],
              citedInstead: [],
              leaders: [],
              topics: [],
            },
          ],
        }}
        demand={null}
      />,
    );
    expect(container.textContent).toContain('Sites');
    expect(container.textContent).toContain('reviews.example');
    expect(container.textContent).toContain('Example prompts');
    expect(container.textContent).not.toContain('1 prompt');
  });
});

describe("a topic action's targets", () => {
  const prompt = (id: string, text: string, seen: number) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${id.padStart(12, '0')}`,
    text,
    platforms: [
      { platform: 'chatgpt-web', seen, days: 7 },
      { platform: 'gemini-web', seen: 0, days: 6 },
    ],
    answers: 13,
    seen,
    citedInstead: seen ? [] : ['rival.example'],
    pages: [],
  });
  const targets: ActionTargets = {
    from: '2026-12-04',
    to: '2026-12-10',
    platforms: ['chatgpt-web', 'gemini-web'],
    topics: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'First topic',
        prompts: ['1', '2', '3', '4', '5', '6', '7'].map((n) => prompt(n, `Question ${n}`, 0)),
        answers: 91,
        seen: 0,
        pages: [],
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Second topic',
        prompts: [prompt('8', 'Question 8', 2)],
        answers: 13,
        seen: 2,
        pages: ['https://site.example/guide/flat'],
      },
    ],
    promptCount: 8,
    answers: 104,
    seen: 2,
    otherPages: ['https://site.example/compare'],
  };

  it('opens each topic into its prompts, days seen per platform, who is cited and its pages', () => {
    render(
      <AffectedTab
        affected={{ ...base, topics: ['First topic', 'Second topic'] }}
        demand={null}
        targets={targets}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Last 7 days (Dec 4–Dec 10)');
    expect(text).toContain("2 platforms · 8 prompts · 104 answers · you're in 2");
    expect(text).toContain('1 · First topic');
    expect(text).toContain('2 · Second topic');
    expect(headers()).toContain('ChatGPT');
    expect(headers()).toContain('Cited in your place');
    // Five prompts a topic, then the rest on request.
    expect(text).toContain('Question 5');
    expect(text).not.toContain('Question 6');
    const more = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === '+2 prompts',
    );
    act(() => more!.click());
    expect(container.textContent).toContain('Question 7');
    expect(text).toContain('0/7');
    expect(text).toContain('rival.example');
    expect(text).toContain('No page is linked to these prompts yet.');
    expect(container.querySelector('a[href="https://site.example/guide/flat"]')?.textContent).toBe(
      '/guide/flat',
    );
    expect(text).toContain('Other pages this action names');
    // The topic names aren't listed a second time.
    expect(text).not.toContain('Topics');
  });

  it('lists the topic names alone until the targets are read', () => {
    render(<AffectedTab affected={{ ...base, topics: ['First topic'] }} demand={null} />);
    expect(container.textContent).toContain('Topics');
    expect(container.textContent).toContain('First topic');
    expect(container.querySelector('table')).toBeNull();
  });
});
