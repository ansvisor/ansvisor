import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Brand } from '@/types';

/**
 * The demo brand's band: that it is sample data, and the way to the same for
 * the workspace's own brand. Only on the demo brand, and alone there.
 */

// An in-memory localStorage for the brand store, before it loads: the test environment has none.
vi.hoisted(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, String(value)),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
});

const refresh = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  usePathname: () => '/dashboard/action-center',
  useRouter: () => ({ push: vi.fn(), refresh }),
}));
const ensureDemoBrand = vi.fn();
vi.mock('@/lib/demo/demo-client', () => ({
  ensureDemoBrand: () => ensureDemoBrand(),
  prepareDemoBrand: vi.fn(async () => ({ ok: false, status: 0 })),
  demoPreparation: () => null,
}));

const { PlanProvider } = await import('@/components/providers/plan-provider');
const { RoleProvider } = await import('@/components/providers/role-provider');
const { DemoBrandProvider } = await import('@/components/providers/demo-brand-provider');
const { UpgradeDialogProvider } = await import('@/components/providers/upgrade-dialog-provider');
const { useBrandStore } = await import('@/stores/use-brand-store');
const { ReadOnlyBanner } = await import('./read-only-banner');
const { DemoBanner, resetDemoFreshness } = await import('./demo-banner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

function brand(id: string, isDemo = false): Brand {
  return {
    id,
    organizationId: 'org1',
    name: isDemo ? 'Brewline Coffee' : 'Acme Coffee',
    slug: id,
    shoppingModeEnabled: false,
    isActive: true,
    isDemo,
    domains: [],
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
  };
}

async function render({
  selected = 'demo',
  active = false,
  status = null,
  everSubscribed = false,
  ownBrand = true,
}: {
  selected?: 'own' | 'demo';
  active?: boolean;
  status?: string | null;
  everSubscribed?: boolean;
  /** The workspace has its own brand besides the demo. */
  ownBrand?: boolean;
} = {}) {
  useBrandStore.setState({
    brands: ownBrand ? [brand('own'), brand('demo', true)] : [brand('demo', true)],
    activeBrandId: selected,
    loaded: true,
  });
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlanProvider planId="starter" subscriptionActive={active} subscriptionStatus={status}>
          <RoleProvider role="admin">
            <DemoBrandProvider everSubscribed={everSubscribed}>
              <UpgradeDialogProvider>
                <ReadOnlyBanner />
                <DemoBanner />
              </UpgradeDialogProvider>
            </DemoBrandProvider>
          </RoleProvider>
        </PlanProvider>
      </NextIntlClientProvider>,
    );
  });
}

const bands = () => container.querySelectorAll('[role="status"]');
const band = () => container.querySelector('[data-slot="demo-band"]');
const bandButton = () => band()?.querySelector('button');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ valid: false })),
  );
  ensureDemoBrand.mockResolvedValue({ ok: true, brandId: 'demo', version: 1, rebuilt: false });
  resetDemoFreshness();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('DemoBanner', () => {
  it('says it is sample data, alone, and offers the trial to a new workspace for its own brand', async () => {
    await render();
    expect(bands()).toHaveLength(1);
    expect(band()?.textContent).toContain('This is sample data. Try it on Acme Coffee.');
    expect(band()?.textContent).toContain('7 days free · then 50% off your first month');
    expect([...band()!.querySelectorAll('strong')].map((b) => b.textContent)).toEqual([
      'Acme Coffee',
    ]);
    expect(bandButton()?.textContent).toBe('Start free trial');
    await act(async () => {
      bandButton()!.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Use Ansvisor for Acme Coffee',
    );
  });

  it('says it generally before the workspace has a brand of its own', async () => {
    await render({ ownBrand: false });
    expect(band()?.textContent).toContain('This is sample data. Try it on your own brand.');
    expect(band()?.textContent).toContain('7 days free · then 50% off your first month');
    expect(band()!.querySelector('strong')).toBeNull();
    await act(async () => {
      bandButton()!.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Use Ansvisor for your own brand',
    );
  });

  it('offers 50% off the first month once the plan ended, and no trial', async () => {
    await render({ status: 'canceled', everSubscribed: true });
    expect(bands()).toHaveLength(1);
    expect(band()?.textContent).toContain('This is sample data. Try it on Acme Coffee.');
    expect(band()?.textContent).toContain('50% off your first month');
    expect(band()?.textContent).not.toContain('free');
    expect(bandButton()?.textContent).toBe('Get 50% off');
    await act(async () => {
      bandButton()!.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Use Ansvisor for Acme Coffee',
    );
  });

  it('says only the trial, or neither, with the first-month offer off', async () => {
    vi.stubEnv('NEXT_PUBLIC_FIRST_MONTH_OFFER', 'off');
    await render();
    expect(band()?.textContent).toContain('7 days free');
    expect(band()?.textContent).not.toContain('50%');
    expect(bandButton()?.textContent).toBe('Start free trial');
    await render({ status: 'canceled', everSubscribed: true });
    expect(band()?.textContent).toContain('Pick a plan to use it for your own brand.');
    expect(band()?.textContent).not.toContain('50%');
    expect(bandButton()?.textContent).toBe('See plans');
    await act(async () => {
      bandButton()!.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Use Ansvisor for Acme Coffee',
    );
  });

  it('points back to the own brand, by name, while the plan is active', async () => {
    await render({ active: true, status: 'active', everSubscribed: true });
    expect(band()?.textContent).toContain('This is sample data. Nothing here runs or uses AI.');
    expect(band()?.textContent).not.toContain('free');
    expect(bandButton()?.textContent).toBe('Switch to Acme Coffee');
    await act(async () => {
      bandButton()!.click();
    });
    expect(useBrandStore.getState().activeBrandId).toBe('own');
    expect(band()).toBeNull();
  });

  it('offers no switch while the workspace has no brand of its own yet (the sample brand chosen first)', async () => {
    await render({ ownBrand: false });
    expect(band()?.textContent).not.toContain('Switch');
    expect([...band()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Start free trial',
    ]);
    // With a plan on and setup put off: still no brand to switch to.
    await render({ active: true, status: 'trialing', everSubscribed: true, ownBrand: false });
    expect(band()?.textContent).toContain('Nothing here runs or uses AI.');
    expect(bandButton()).toBeNull();
  });

  it("shows nothing on the workspace's own brand, where the read-only band is", async () => {
    await render({ selected: 'own', status: 'canceled', everSubscribed: true });
    expect(band()).toBeNull();
    expect(bands()).toHaveLength(1);
    expect(bands()[0].textContent).toContain('Your plan ended, so tracking stopped');
  });

  it('brings the demo up to date once, and reads the pages again when it was rebuilt', async () => {
    ensureDemoBrand.mockResolvedValue({ ok: true, brandId: 'demo', version: 2, rebuilt: true });
    await render();
    expect(ensureDemoBrand).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await render();
    expect(ensureDemoBrand).toHaveBeenCalledTimes(1);
  });

  it('keeps quiet when the demo could not be brought up to date', async () => {
    ensureDemoBrand.mockResolvedValue({ ok: false, status: 403 });
    await render();
    expect(refresh).not.toHaveBeenCalled();
    expect(band()).not.toBeNull();
  });
});
