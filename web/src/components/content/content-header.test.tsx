import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Content's header (the redesign, as the Action Center's): one title for the
 * area on each of its pages, the page named for screen readers and its line
 * under the title; then one row, Content's tabs on the left and the page's
 * actions on the right.
 */

const nav = vi.hoisted(() => ({ pathname: '/dashboard/content/plan' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/use-feature-gate', () => ({ useFeatureGate: () => ({ canUse: () => true }) }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => (
    <div data-testid="header">{children}</div>
  ),
}));

// The brand store keeps its state in localStorage, which this jsdom lacks.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { ContentHeader } = await import('./content-header');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  nav.pathname = '/dashboard/content/plan';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(node: ReactNode) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

const row = () => container.querySelector<HTMLElement>('[data-slot="content-tabs-row"]')!;

describe('ContentHeader', () => {
  it('titles the area Content, the page named for screen readers, its line under it', async () => {
    await render(
      <ContentHeader page="Plan" subtitle="What to create, optimize or protect next." />,
    );
    const h1 = container.querySelector('[data-testid="header"] h1')!;
    expect(h1.textContent).toBe('Content: Plan');
    expect(h1.querySelector('.sr-only')?.textContent).toBe(': Plan');
    expect(h1.nextElementSibling?.textContent).toBe('What to create, optimize or protect next.');
  });

  it('puts Content’s tabs on the left of one row and the page’s actions on its right', async () => {
    await render(
      <ContentHeader
        page="Plan"
        subtitle="Line"
        actions={
          <>
            <button type="button" aria-label="Export" />
            <button type="button">New content</button>
          </>
        }
      />,
    );
    const [left, right] = [...row().children];
    const tabs = left.querySelector('nav')!;
    expect(tabs.getAttribute('aria-label')).toBe('Content pages');
    expect(
      [...tabs.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('aria-current')]),
    ).toEqual([
      ['Opportunities', null],
      ['Plan', 'page'],
      ['Calendar', null],
      ['Editor', null],
      ['FAQs', null],
      ['Library', null],
    ]);
    expect(right.getAttribute('data-slot')).toBe('content-actions');
    expect(
      [...right.querySelectorAll('button')].map(
        (b) => b.textContent || b.getAttribute('aria-label'),
      ),
    ).toEqual(['Export', 'New content']);
    // The header comes first, then the row.
    expect(
      container.querySelector('[data-testid="header"]')!.compareDocumentPosition(row()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('draws no actions box without actions, and no line without one', async () => {
    await render(<ContentHeader page="Editor" />);
    expect(row().querySelector('[data-slot="content-actions"]')).toBeNull();
    expect(container.querySelector('h1')!.nextElementSibling).toBeNull();
  });

  it('shows no tabs on a page under one, as SectionTabs shows none there', async () => {
    nav.pathname = '/dashboard/content/editor/abc';
    await render(<ContentHeader page="Editor" />);
    expect(row().querySelector('nav')).toBeNull();
  });
});
