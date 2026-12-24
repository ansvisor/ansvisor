import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { Brand } from '@/types';

/**
 * Settings › Brands (2026-12-01): the brands list in Settings, each row
 * opening the brand's settings, with Add brand and the plan's brand limit as
 * the brands page had them.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const store = vi.hoisted(() => ({ setBrands: vi.fn(), setActiveBrand: vi.fn() }));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));

const { BrandsSection } = await import('./brands-section');
type Props = Parameters<typeof BrandsSection>[0];

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = (id: string, name: string, over: Partial<Brand> = {}): Brand => ({
  id,
  organizationId: 'org-1',
  name,
  slug: id,
  region: 'US',
  language: 'en',
  shoppingModeEnabled: false,
  isActive: true,
  domains: [{ id: `${id}-d`, brandId: id, domain: `${id}.example`, isPrimary: true }],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...over,
});

const base: Props = {
  brands: [
    brand('b1', 'Acme'),
    brand('b2', 'Globex', { isActive: false, region: 'TR', language: 'tr' }),
  ],
  canManage: true,
  counted: 2,
  maxBrands: 5,
  canAddBrand: true,
  needsUpgrade: false,
  brandAddOn: false,
  promptCounts: { b1: 60 },
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(props: Partial<Props> = {}, isLocked = false) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <BrandsSection {...base} {...props} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    ),
  );
}

const hrefs = () => [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
const row = (id: string) => container.querySelector<HTMLElement>(`[data-brand-row="${id}"]`)!;
const cells = (id: string) => [...row(id).querySelectorAll('td')].map((td) => td.textContent);

describe('Settings › Brands', () => {
  it("lists each brand with its domain, market, prompts and status, opening the brand's settings", async () => {
    await render();
    expect(container.textContent).toContain('Brands');
    expect(cells('b1')[0]).toContain('Acme');
    expect(cells('b1').slice(1)).toEqual([
      'b1.example',
      'United States · English',
      '60',
      'Tracking',
      'Open',
    ]);
    // A count that couldn't be read shows a dash, not 0.
    expect(cells('b2').slice(1)).toEqual([
      'b2.example',
      'Türkiye · Turkish',
      '—',
      'Paused',
      'Open',
    ]);
    const links = [...row('b1').querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/dashboard/settings/brands/b1',
      '/dashboard/settings/brands/b1',
    ]);
    expect(links[1].getAttribute('aria-label')).toBe("Open Acme's settings");
  });

  it('says Stopped by Ansvisor for a brand staff stopped (00624)', async () => {
    await render({
      brands: [
        brand('b1', 'Acme'),
        brand('b2', 'Globex', { isActive: false, staffStoppedAt: '2026-12-14T10:00:00Z' }),
      ],
    });
    expect(cells('b1')).toContain('Tracking');
    expect(cells('b2')).toContain('Stopped by Ansvisor');
    expect(cells('b2')).not.toContain('Paused');
  });

  it('picks the brand it opens, and keeps the list in the app', async () => {
    await render();
    expect(store.setBrands).toHaveBeenCalledWith(base.brands);
    const open = row('b2').querySelector('a')!;
    open.addEventListener('click', (e) => e.preventDefault());
    await act(async () => open.click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('b2');
  });

  it("says how many of the plan's brands are used, and nothing on a plan with no limit", async () => {
    await render();
    const line = () => container.querySelector('[data-slot="brands-plan-line"]')?.textContent;
    expect(line()).toBe('2 of 5 brands on your plan.');
    await render({ counted: 1, maxBrands: 1 });
    expect(line()).toBe('1 of 1 brand on your plan.');
    await render({ maxBrands: -1 });
    expect(line()).toBeUndefined();
  });

  it('offers Add Brand to admins and managers only', async () => {
    await render();
    expect(hrefs()).toContain('/dashboard/brands/new');
    await render({ canManage: false });
    expect(hrefs()).not.toContain('/dashboard/brands/new');
  });

  it("leads to more brands at the plan's limit: Growth's add-on, else Billing, nothing self-hosted", async () => {
    const full = { canAddBrand: false, needsUpgrade: true };
    await render({ ...full, brandAddOn: true });
    expect(hrefs()).not.toContain('/dashboard/brands/new');
    expect(container.textContent).toContain('Add a brand to your plan');
    await render(full);
    expect(hrefs()).toContain('/dashboard/settings/billing');
    await render({ canAddBrand: false, needsUpgrade: false });
    expect(container.textContent).not.toContain('Add Brand');
  });

  it('opens the upgrade dialog from Add Brand on a read-only workspace', async () => {
    await render({}, true);
    const add = container.querySelector<HTMLAnchorElement>('a[href="/dashboard/brands/new"]')!;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => add.dispatchEvent(click));
    expect(click.defaultPrevented).toBe(true);
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Adding brands needs a plan');
  });

  it('says there are no brands yet, with Add Brand for who can add one', async () => {
    await render({ brands: [] });
    expect(container.textContent).toContain('No brands yet');
    expect(container.querySelector('table')).toBeNull();
  });
});
