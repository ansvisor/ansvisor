import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { Brand } from '@/types';

/** Settings › Brands › a brand: "Brands › <name>" back to the list, and the brand switcher. */

const push = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push }),
  Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const store = vi.hoisted(() => ({ brands: [] as Brand[], setActiveBrand: vi.fn() }));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));

const { BrandSettingsHeader } = await import('./_brand-settings-header');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = (id: string, name: string): Brand => ({
  id,
  organizationId: 'org-1',
  name,
  slug: id,
  shoppingModeEnabled: false,
  isActive: true,
  domains: [{ id: `${id}-d`, brandId: id, domain: `${id}.example`, isPrimary: true }],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  push.mockReset();
  store.setActiveBrand.mockReset();
  store.brands = [brand('b1', 'Acme'), brand('b2', 'Globex')];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render() {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BrandSettingsHeader brand={store.brands[0]} />
      </NextIntlClientProvider>,
    ),
  );
}

async function openSwitch() {
  const trigger = container.querySelector<HTMLButtonElement>('h1 button')!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

describe('the brand settings header', () => {
  it('shows "Brands › <name>", back to Settings › Brands, and the name', async () => {
    await render();
    const crumb = container.querySelector('[data-slot="brand-settings-breadcrumb"]')!;
    expect(crumb.textContent).toBe('BrandsAcme');
    expect(crumb.querySelector('a')!.getAttribute('href')).toBe('/dashboard/settings/brands');
    expect(crumb.querySelector('[aria-current="page"]')!.textContent).toBe('Acme');
    expect(container.querySelector('h1')!.textContent).toBe('Acme');
  });

  it('makes the title the switcher: the name, then a chevron, in one button', async () => {
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('h1 button')!;
    expect(trigger.textContent).toBe('Acme');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-label')).toBe('Acme, Switch brand');
    expect(trigger.querySelector('svg')).not.toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it("opens another brand's settings from the switcher, and picks it", async () => {
    await render();
    const items = await openSwitch();
    expect(items).toHaveLength(2);
    await act(async () => items[1].click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('b2');
    expect(push).toHaveBeenCalledWith('/dashboard/settings/brands/b2');
  });

  it('stays put when the same brand is picked', async () => {
    await render();
    const items = await openSwitch();
    await act(async () => items[0].click());
    expect(push).not.toHaveBeenCalled();
    expect(store.setActiveBrand).not.toHaveBeenCalled();
  });
});
