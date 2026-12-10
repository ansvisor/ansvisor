import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';

/**
 * The app-wide band while the brand on screen is paused: that its numbers
 * stop where the pause began, Resume tracking for an admin (to the brand's
 * Tracking card), a note for others, and nothing for an active or demo brand.
 */

const brands = vi.hoisted(() => ({
  loaded: true,
  activeBrandId: 'b1',
  brands: [{ id: 'b1', name: 'Acme', isActive: false, isDemo: false }],
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (selector: (state: typeof brands) => unknown) => selector(brands),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { PausedBrandBanner } = await import('./paused-brand-banner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

function render(role: TeamRole = 'admin') {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RoleProvider role={role}>
          <PausedBrandBanner />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

const band = () => container.querySelector('[data-slot="paused-brand-band"]');
const resume = () =>
  container.querySelector<HTMLAnchorElement>('[data-action="paused-brand.resume"]');

beforeEach(() => {
  brands.loaded = true;
  brands.activeBrandId = 'b1';
  brands.brands = [{ id: 'b1', name: 'Acme', isActive: false, isDemo: false }];
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PausedBrandBanner', () => {
  it('says the paused brand gets no new answers, with Resume tracking for an admin', () => {
    render('admin');
    expect(band()?.textContent).toContain(
      'Tracking is paused for Acme. No new AI answers come in, so the numbers stop where the pause began.',
    );
    expect(resume()?.getAttribute('href')).toBe('/dashboard/settings/brands/b1#pause-tracking');
    expect(resume()?.textContent).toBe('Resume tracking');
    expect(band()?.textContent).not.toContain('ask an admin');
  });

  it('tells a member who can’t resume it to ask an admin', () => {
    render('analyst');
    expect(resume()).toBeNull();
    expect(band()?.textContent).toContain('To resume it, ask an admin of your workspace.');
  });

  it('shows nothing for an active brand, the demo brand or before brands load', () => {
    brands.brands = [{ id: 'b1', name: 'Acme', isActive: true, isDemo: false }];
    render();
    expect(band()).toBeNull();

    brands.brands = [{ id: 'b1', name: 'Demo', isActive: false, isDemo: true }];
    render();
    expect(band()).toBeNull();

    brands.brands = [{ id: 'b1', name: 'Acme', isActive: false, isDemo: false }];
    brands.loaded = false;
    render();
    expect(band()).toBeNull();
  });
});
