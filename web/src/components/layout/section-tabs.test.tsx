import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * An area's pages as tabs on its own pages (SectionTabs), read from the
 * menu's list in config/dashboard.ts: the left menu has one line per area.
 * Content uses it; the other areas' lists check what it leaves out.
 */

const nav = vi.hoisted(() => ({ pathname: '/dashboard/content' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => nav.pathname,
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// Every feature unless a test narrows the plan.
const gate = vi.hoisted(() => ({ features: null as string[] | null }));
vi.mock('@/hooks/use-feature-gate', () => ({
  useFeatureGate: () => ({
    canUse: (feature: string) => gate.features === null || gate.features.includes(feature),
  }),
}));

// The brand store keeps its state in localStorage, which this jsdom lacks.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const { SectionTabs, sectionItemOf } = await import('./section-tabs');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  nav.pathname = '/dashboard/content';
  gate.features = null;
  useBrandStore.setState({ brands: [], activeBrandId: null });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

interface Setup {
  section?: string;
  hidden?: string[];
  chatAgentic?: boolean;
}

async function render(
  path: string,
  { section = '/dashboard/content', hidden = [], chatAgentic = true }: Setup = {},
) {
  nav.pathname = path;
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChatAgenticProvider enabled={chatAgentic}>
          <MenuAccessProvider hidden={hidden} canManageMenus={false}>
            <SectionTabs section={section} />
          </MenuAccessProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

/** The tabs drawn: name, link and whether it is the page shown. */
const tabs = () =>
  [...container.querySelectorAll<HTMLAnchorElement>('nav a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
    a.getAttribute('aria-current'),
  ]);
const names = () => tabs().map(([name]) => name);

describe('SectionTabs', () => {
  it('shows Content’s five pages as tabs on each of them, the page shown marked', async () => {
    const pages = [
      ['Opportunities', '/dashboard/content'],
      ['Plan', '/dashboard/content/plan'],
      ['Calendar', '/dashboard/content/calendar'],
      ['Editor', '/dashboard/content/editor'],
      ['FAQs', '/dashboard/content/faqs'],
      ['Library', '/dashboard/content/library'],
    ] as const;
    for (const [shown, path] of pages) {
      await render(path);
      expect(container.querySelector('nav')?.getAttribute('aria-label'), path).toBe(
        'Content pages',
      );
      expect(tabs(), path).toEqual(
        pages.map(([name, href]) => [name, href, name === shown ? 'page' : null]),
      );
    }
  });

  it('marks the page with a trailing slash too', async () => {
    await render('/dashboard/content/plan/');
    expect(tabs().filter(([, , current]) => current === 'page')).toEqual([
      ['Plan', '/dashboard/content/plan', 'page'],
    ]);
  });

  it('shows nothing on a page under one: a draft open in the Editor, an opportunity', async () => {
    for (const path of ['/dashboard/content/editor/abc', '/dashboard/content/123']) {
      await render(path);
      expect(container.querySelector('nav'), path).toBeNull();
    }
  });

  it('leaves out the pages the person’s menu hides (menu access), and all with the area off', async () => {
    // Visibility's pages are sections of their own; Content's are all Content's.
    await render('/dashboard/insights', { section: '/dashboard/insights', hidden: ['mentions'] });
    expect(names()).toEqual(['Overview', 'Citations']);

    await render('/dashboard/content', { hidden: ['content'] });
    expect(container.querySelector('nav')).toBeNull();
  });

  it('leaves out the pages the plan, the brand or the new Chat don’t have', async () => {
    // Products: a brand that sells online, on a plan with Product Visibility.
    useBrandStore.setState({
      brands: [{ id: 'b1', shoppingModeEnabled: true, siteType: 'ecommerce' } as never],
      activeBrandId: 'b1',
    });
    await render('/dashboard/insights', { section: '/dashboard/insights' });
    expect(names()).toEqual(['Overview', 'Mentions', 'Citations', 'Products']);
    gate.features = ['basic_insights'];
    await render('/dashboard/insights', { section: '/dashboard/insights' });
    expect(names()).toEqual(['Overview', 'Mentions', 'Citations']);
    gate.features = null;
    useBrandStore.setState({ activeBrandId: null });
    await render('/dashboard/insights', { section: '/dashboard/insights' });
    expect(names()).not.toContain('Products');

    // Agents: the new Chat on, and a plan with agents.
    const ac = { section: '/dashboard/action-center' };
    await render('/dashboard/action-center/today', ac);
    expect(names()).toContain('Agents');
    await render('/dashboard/action-center/today', { ...ac, chatAgentic: false });
    expect(names()).not.toContain('Agents');
    gate.features = [];
    await render('/dashboard/action-center/today', ac);
    expect(names()).toEqual(['Playbook', 'Today', 'Actions', 'Signals']);
  });

  it('shows nothing with one page left, for an item without pages, or off the menu', async () => {
    await render('/dashboard/insights', {
      section: '/dashboard/insights',
      hidden: ['mentions', 'citations'],
    });
    expect(container.querySelector('nav')).toBeNull();
    await render('/dashboard/reports', { section: '/dashboard/reports' });
    expect(container.querySelector('nav')).toBeNull();
    await render('/dashboard/nowhere', { section: '/dashboard/nowhere' });
    expect(container.querySelector('nav')).toBeNull();
  });
});

describe('sectionItemOf', () => {
  it('finds the menu item at an area’s address, and nothing elsewhere', () => {
    expect(sectionItemOf('/dashboard/content')?.title).toBe('Content');
    expect(sectionItemOf('/dashboard/content/plan')).toBeUndefined();
  });
});
