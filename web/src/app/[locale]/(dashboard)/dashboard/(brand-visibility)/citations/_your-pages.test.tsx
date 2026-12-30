import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { OwnCitedPages } from '@/lib/citations/own-pages';
import { DEFAULT_CITATIONS_FILTERS } from '@/components/citations/filter-bar';
import { emptyHeaders, prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';

const { getOwnCitedPages } = vi.hoisted(() => ({ getOwnCitedPages: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => ({ getOwnCitedPages }));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => null }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => void) => fn }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
// New content, opened on the page to improve.
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ preset }: { preset: { kind: string; url: string } }) => (
      <div data-dialog={preset.kind}>{preset.url}</div>
    ),
}));

const { YourPagesCard } = await import('./_your-pages');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const page = (path: string, answers: number, prompts: number) => ({
  url: `https://acme.example${path}`,
  answers,
  prompts,
});
const pair = (n: number): OwnCitedPages['pairs'][number] => ({
  main: { url: `https://acme.example/guide-${n}`, answers: 145 },
  other: { url: `https://acme.example/list-${n}`, answers: 117 },
  answers: 252,
  together: n === 1 ? 29 : 0,
  promptCount: n === 1 ? 52 : 1,
  prompts: [{ id: `p${n}`, text: `boots question ${n}`, answers: 50, main: 36, other: 20 }],
});
const normal: OwnCitedPages = {
  answers: 1000,
  pageCount: 12,
  topThree: 512,
  pages: [page('/guide', 282, 75), page('/list', 174, 81), page('/', 105, 300)],
  pairCount: 7,
  promptCount: 58,
  pairs: [1, 2, 3, 4, 5, 6, 7].map(pair),
};
const none = { pairCount: 0, promptCount: 0, pairs: [] };

let container: HTMLDivElement;
let root: Root;
const render = async (preset: '7d' | '30d' = '30d') =>
  act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <YourPagesCard
          brandId="b1"
          filters={{ datePreset: preset }}
          picks={{ ...DEFAULT_CITATIONS_FILTERS, datePreset: preset }}
        />
      </NextIntlClientProvider>,
    );
  });
const text = () => container.textContent ?? '';
const rows = () => [...container.querySelectorAll('[data-own-pair]')];
const button = (label: string, within: Element = container) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === label)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());

beforeEach(() => {
  getOwnCitedPages.mockReset().mockResolvedValue(normal);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('Your pages', () => {
  it('gives the share of the three most cited together, when there are more', async () => {
    const line = () => container.querySelector('[data-slot=your-pages-top-three]')?.textContent;
    await render();
    expect(line()).toBe('Your three most cited pages are in 51% of these answers.');
    getOwnCitedPages.mockResolvedValue({ ...normal, pageCount: 3 });
    await render('7d');
    expect(line()).toBeUndefined();
  });

  it('lists the top pages with their share and prompts, the home page by name', async () => {
    await render();
    expect(text()).toContain('Which of your pages are in the 1,000 answers that cite you?');
    const pages = [...container.querySelectorAll('[data-own-page]')].map((p) => p.textContent);
    expect(pages).toEqual([
      '/guide28.2% 75 prompts',
      '/list17.4% 81 prompts',
      'acme.example (home page)10.5% 300 prompts',
    ]);
    expect(container.querySelector('[data-slot="your-pages-dependent"]')).toBeNull();
    expect(unnamedControls(container)).toEqual([]);
    expect(prohibitedLabels(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
  });

  it('groups the pages that take turns by pair, and opens a pair on its prompts', async () => {
    await render();
    expect(text()).toContain('7 pairs · 58 prompts');
    expect(rows()).toHaveLength(5);
    expect(rows()[0].textContent).toContain('/guide-158%/list-146%together 12%');
    expect(rows()[1].textContent).toContain('never together');
    expect(text()).not.toContain('boots question 1');
    await click(button('52 prompts'));
    expect(rows()[0].textContent).toContain('boots question 136 / 20 answers');
    expect(rows()[0].textContent).toContain('And 51 more prompts');
    await click(button('Show 2 more pairs'));
    expect(rows()).toHaveLength(7);
  });

  it('opens New content on the page cited less', async () => {
    await render();
    await click(button('Improve', rows()[0]));
    const dialog = container.querySelector('[data-dialog="page"]');
    expect(dialog?.textContent).toBe('https://acme.example/list-1');
  });

  it('says calmly when one page carries 40% or more, with its prompts', async () => {
    getOwnCitedPages.mockResolvedValue({
      ...normal,
      ...none,
      pages: [page('/guide', 580, 18), page('/list', 150, 9)],
    });
    await render();
    const notice = container.querySelector('[data-slot="your-pages-dependent"]')!;
    expect(notice.textContent).toContain('58% of the answers citing you cite one page.');
    expect(notice.querySelector('a')?.textContent).toBe('See 18 prompts');
    expect(notice.querySelector('a')?.getAttribute('href')).toBe(
      '/dashboard/citations/url?u=https%3A%2F%2Facme.example%2Fguide&preset=30d',
    );
    expect(text()).toContain('No two of your pages stand in for each other');
  });

  it('compares nothing with under 50 answers', async () => {
    getOwnCitedPages.mockResolvedValue({ ...normal, answers: 14 });
    await render();
    expect(text()).toContain('Only 14 answers cited your site in this period.');
    expect(text()).toContain('at least 50');
    expect(container.querySelector('[data-own-page]')).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it('names the site when the pages are on several', async () => {
    getOwnCitedPages.mockResolvedValue({
      ...normal,
      ...none,
      pages: [page('/guide', 282, 75), { ...page('', 90, 4), url: 'https://blog.acme.example/x' }],
    });
    await render();
    expect(text()).toContain('acme.example/guide');
    expect(text()).toContain('blog.acme.example/x');
  });

  it('holds its place while it reads, then keeps the last figures for new filters', async () => {
    let answer: (read: OwnCitedPages) => void = () => {};
    const waiting = () => new Promise<OwnCitedPages>((resolve) => (answer = resolve));
    getOwnCitedPages.mockImplementation(waiting);
    await render();
    expect(container.querySelector('[data-testid="your-pages-loading"]')).not.toBeNull();
    await act(async () => answer(normal));
    await render('7d');
    expect(container.querySelector('[aria-busy="true"]')?.textContent).toContain('/guide');
    await act(async () => answer({ ...normal, answers: 0 }));
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(text()).toContain('No answer cited your site in this period.');
  });

  it('offers Try again when the read failed, and is not there before the migration', async () => {
    getOwnCitedPages.mockRejectedValueOnce(new Error('timeout'));
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await click(container.querySelector('[role="alert"] button')!);
    expect(text()).toContain('/guide');
    getOwnCitedPages.mockResolvedValue(null);
    await render('7d');
    expect(container.querySelector('[data-slot="your-pages"]')).toBeNull();
  });
});
