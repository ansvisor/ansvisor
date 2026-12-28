import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import {
  NAV_ACTIVE,
  NAV_GROUP_HINT,
  NAV_GROUP_TITLE,
  NAV_ITEM,
} from '@/components/layout/nav-item-classes';

/**
 * The dashboard drawn behind the onboarding wizard: its menu is the one the
 * wizard leads to, Ads only with Ads on, drawn as today's sidebar draws it
 * (owner, 12 Dec 2026).
 */

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span data-image={alt} />,
}));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }));

const { DashboardPreview } = await import('./dashboard-preview');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { AdsProvider } = await import('@/components/providers/ads-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(chatAgentic: boolean, ads = false, brandName = 'Acme Coffee', domain = '') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ChatAgenticProvider enabled={chatAgentic}>
          <AdsProvider enabled={ads}>
            <DashboardPreview
              brandName={brandName}
              domain={domain}
              topics={[]}
              promptCount={0}
              competitors={[]}
            />
          </AdsProvider>
        </ChatAgenticProvider>
      </NextIntlClientProvider>,
    );
  });
}

const items = () => [...container.querySelectorAll<HTMLElement>('aside [data-preview-item]')];
const menu = () => items().map((item) => item.querySelector('span.truncate')?.textContent);
const classes = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/);

describe('DashboardPreview', () => {
  it('shows the menu the wizard leads to: ANALYTICS, EXECUTION, with Workspace and Chat on top', async () => {
    await render(true, true);
    expect(menu()).toEqual([
      'Visibility',
      'Prompts',
      'Competitors',
      'AI Traffic & Revenue',
      'Ads',
      'Dashboards',
      'Reports',
      'Action Center',
      'Content',
      'Audit',
    ]);
    // The new Chat is a mode beside the logo, as on the real menu, not an item.
    expect(container.querySelector('aside [data-preview-modes]')).not.toBeNull();
    const titles = [...container.querySelectorAll('aside [data-nav-group]')].map(
      (title) => title.textContent,
    );
    expect(titles).toEqual(['Analytics & Data', 'Execution']);
    expect(menu()).not.toContain('Agent Center');
  });

  it('keeps Chat an item, with no modes, with the new Chat off', async () => {
    await render(false);
    expect(menu()[0]).toBe('Chat');
    expect(menu()).toContain('Action Center');
    expect(container.querySelector('aside [data-preview-modes]')).toBeNull();
  });

  it('has Ads after AI Referral Traffic only with Ads on (ADS_ENABLED)', async () => {
    await render(true);
    expect(menu()).not.toContain('Ads');
    await render(true, true);
    expect(menu().indexOf('Ads')).toBe(menu().indexOf('AI Traffic & Revenue') + 1);
    // With its New pill, as on the real menu.
    expect(items()[menu().indexOf('Ads')].querySelector('[data-slot="new-pill"]')).not.toBeNull();
  });

  it('marks Prompts, where Tracked Prompts is, as the page the wizard leads to', async () => {
    await render(true);
    const marked = [...container.querySelectorAll('aside [aria-current="page"]')];
    expect(marked.map((item) => item.textContent)).toEqual(['Prompts']);
    expect(classes(marked[0])).toEqual(expect.arrayContaining(NAV_ACTIVE.split(' ')));
  });

  it('draws the menu with the real sidebar’s width, item, title and hint classes', async () => {
    await render(true);
    const aside = container.querySelector('aside');
    expect(classes(aside)).toEqual(
      expect.arrayContaining(['menu-surface', 'w-60', 'border-e', 'bg-sidebar']),
    );
    // The page you're on swaps the weight for NAV_ACTIVE's, as on the real menu.
    for (const item of items().filter((item) => !item.hasAttribute('aria-current'))) {
      expect(classes(item)).toEqual(expect.arrayContaining(NAV_ITEM.split(' ')));
      expect(classes(item)).toContain('text-muted-foreground');
    }
    const title = container.querySelector('aside [data-nav-group]');
    expect(classes(title)).toEqual(expect.arrayContaining(NAV_GROUP_TITLE.split(' ')));
    const hint = container.querySelector('aside [data-nav-group-hint]');
    expect(hint?.textContent).toBe('Track · measure · discover');
    expect(classes(hint)).toEqual(expect.arrayContaining(NAV_GROUP_HINT.split(' ')));
    expect(container.querySelector('aside [data-preview-foot]')?.textContent).toBe(
      'GuideChatIntegrationsMCP',
    );
  });

  it("lights the brand, as the menu's switcher does, once its website is in", async () => {
    const row = () => container.querySelector('aside [data-preview-brand] > div')!;
    await render(true);
    expect(row().classList).toContain('brand-shine');
    await act(async () => row().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(row().getAttribute('data-brand-shine')).toBeNull();

    await render(true, false, 'Acme Coffee', 'acme.example');
    await act(async () => row().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(row().getAttribute('data-brand-shine')).toBe('play');
  });

  it('shows the logo alone and the brand switcher with no outline, as today', async () => {
    await render(true);
    // The product's name no longer stands beside the logo: the switcher names the brand.
    expect(container.querySelector('aside')?.textContent).not.toContain('Ansvisor');
    const brand = container.querySelector('aside [data-preview-brand]');
    expect(brand?.textContent).toContain('Acme Coffee');
    expect(brand?.querySelector('.border')).toBeNull();
  });

  it('pads the page as the dashboard does, its title at Visibility’s size, its tabs under it', async () => {
    await render(true);
    const main = container.querySelector('main');
    expect(classes(main)).toContain('p-6');
    expect(classes(main?.firstElementChild?.firstElementChild ?? null)).toEqual(
      expect.arrayContaining(['text-2xl', 'font-bold', 'tracking-tight']),
    );
    expect(main?.textContent).toContain('Overview');
    expect(main?.textContent).toContain('Citations');
  });
});
