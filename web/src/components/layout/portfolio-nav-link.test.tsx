import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Portfolio's menu item (development plan, item 06): first in the menu for an
 * account that can see two brands or more, the sample brand not counted.
 */

const route = vi.hoisted(() => ({ pathname: '/dashboard/insights' }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => route.pathname,
  Link: ({
    href,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: () => void;
  }) => (
    <a
      href={href}
      {...rest}
      onClick={(event) => {
        event.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
}));

const { useBrandStore } = await import('@/stores/use-brand-store');
const { PortfolioNavLink } = await import('./portfolio-nav-link');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type StoreBrand = ReturnType<typeof useBrandStore.getState>['brands'][number];
const brand = (id: string, isDemo = false) => ({ id, name: id, isDemo }) as unknown as StoreBrand;

let container: HTMLDivElement;
let root: Root;

async function render(props: React.ComponentProps<typeof PortfolioNavLink> = {}) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PortfolioNavLink {...props} />
      </NextIntlClientProvider>,
    ),
  );
}

const link = () => container.querySelector<HTMLAnchorElement>('a[data-nav-item]');

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  route.pathname = '/dashboard/insights';
  useBrandStore.setState({ brands: [brand('orkide'), brand('sedir'), brand('demo', true)] });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PortfolioNavLink', () => {
  it('opens Portfolio, first in the menu, for an account with two brands', async () => {
    await render();
    expect(link()?.getAttribute('href')).toBe('/dashboard/portfolio');
    expect(link()?.textContent).toBe('Portfolio');
    expect(link()?.getAttribute('aria-current')).toBeNull();
  });

  it("is the current page's item on Portfolio", async () => {
    route.pathname = '/dashboard/portfolio';
    await render();
    expect(link()?.getAttribute('aria-current')).toBe('page');
  });

  it('is an icon named Portfolio in the collapsed menu', async () => {
    await render({ compact: true });
    expect(link()?.textContent).toBe('');
    expect(link()?.getAttribute('aria-label')).toBe('Portfolio');
  });

  it('closes the mobile menu when picked', async () => {
    const onNavigate = vi.fn();
    await render({ mobile: true, onNavigate });
    await act(async () => link()!.click());
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('is on no menu with one brand of its own, the sample brand not counted', async () => {
    useBrandStore.setState({ brands: [brand('orkide'), brand('demo', true)] });
    await render();
    expect(container.innerHTML).toBe('');
  });
});
