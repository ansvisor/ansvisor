import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { BrandSwitcher } from './brand-switcher';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { DemoBrandContext, type DemoBrandState } from '@/components/providers/demo-brand-provider';
import { PlanProvider } from '@/components/providers/plan-provider';

const push = vi.fn();
const refresh = vi.fn();
const nav = vi.hoisted(() => ({ pathname: '/dashboard/content' }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => nav.pathname,
  Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const brand = (id: string, name: string, isDemo = false) => ({
  id,
  name,
  logoUrl: undefined,
  isActive: true,
  isDemo,
  domains: [
    { id: `${id}-d`, brandId: id, domain: `${name.toLowerCase()}.example`, isPrimary: true },
  ],
});
const store = vi.hoisted(() => ({
  brands: [] as ReturnType<typeof brand>[],
  loaded: true,
  activeBrandId: null as string | null,
  setActiveBrand: vi.fn(),
  addBrand: vi.fn(),
  removeBrand: vi.fn(),
}));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => store }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const setDemoHidden = vi.hoisted(() => vi.fn());
vi.mock('@/lib/demo/demo-client', () => ({ setDemoHidden }));
const explore = vi.fn(async () => {});
vi.mock('@/hooks/use-explore-demo', () => ({
  useExploreDemo: () => ({ explore, opening: false, setupDialog: { setup: null } }),
}));
vi.mock('@/components/demo/demo-setup-dialog', () => ({ DemoSetupDialog: () => null }));
const getBrandById = vi.hoisted(() => vi.fn());
const getBrandRoom = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({ getBrandById, getBrandRoom }));
// Pitch projects (00677): none offered unless a test says so.
const pitchRoom = vi.hoisted(() => ({ get: vi.fn(async () => null as unknown) }));
vi.mock('@/lib/actions/pitch-projects', () => ({ getPitchRoom: pitchRoom.get }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onNavigate = vi.fn();
const openUpgrade = vi.fn();

const noDemo: DemoBrandState = {
  isDemo: false,
  demoBrand: null,
  offer: 'first_month',
  neverSubscribed: false,
};

async function render(
  collapsed = false,
  isLocked = false,
  demo: Partial<DemoBrandState> = {},
  subscriptionActive = true,
) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <PlanProvider planId="starter" subscriptionActive={subscriptionActive}>
          <DemoBrandContext.Provider value={{ ...noDemo, ...demo }}>
            <UpgradeDialogContext.Provider
              value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
            >
              <BrandSwitcher collapsed={collapsed} onNavigate={onNavigate} />
            </UpgradeDialogContext.Provider>
          </DemoBrandContext.Provider>
        </PlanProvider>
      </NextIntlClientProvider>,
    ),
  );
}
const trigger = () => container.querySelector<HTMLButtonElement>('[aria-label="Switch brand"]')!;
const settings = () =>
  container.querySelector<HTMLAnchorElement>('[aria-label="Visit Brand Setting"]');
async function openMenu() {
  await act(async () => {
    trigger().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger().click();
  });
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  store.brands = [brand('b1', 'Acme'), brand('b2', 'Globex')];
  store.activeBrandId = 'b1';
  store.loaded = true;
  push.mockReset();
  onNavigate.mockReset();
  openUpgrade.mockReset();
  store.setActiveBrand.mockReset();
  store.addBrand.mockReset();
  store.removeBrand.mockReset();
  refresh.mockReset();
  setDemoHidden.mockReset();
  getBrandById.mockReset();
  getBrandRoom.mockReset().mockResolvedValue({ full: false });
  toastError.mockReset();
  nav.pathname = '/dashboard/content';
  role.canManage = true;
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
  vi.unstubAllEnvs();
});

describe('BrandSwitcher', () => {
  it("links the selected brand's settings beside the switcher, not inside it", async () => {
    await render();
    expect(trigger().textContent).toContain('Acme');
    const link = settings()!;
    expect(link.getAttribute('href')).toBe('/dashboard/settings/brands/b1');
    expect(trigger().contains(link)).toBe(false);
    // jsdom can't follow a link: keep the click, not the navigation.
    link.addEventListener('click', (e) => e.preventDefault());
    await act(async () => link.click());
    expect(onNavigate).toHaveBeenCalled();
  });

  it('lists all brands (Portfolio), the brands, then all brands, a new one and the demo brand', async () => {
    await render();
    const items = await openMenu();
    expect(items).toHaveLength(6);
    expect(items[0].textContent).toBe('All brands2 brands · Portfolio');
    expect(items[1].textContent).toContain('acme.example');
    expect(items[2].textContent).toContain('globex.example');
    expect(items.slice(3).map((i) => i.textContent?.trim())).toEqual([
      'Show My All Brands',
      'Add Brand',
      'Show the demo brand',
    ]);
    await act(async () => items[3].click());
    expect(push).toHaveBeenCalledWith('/dashboard/settings/brands');
    expect(onNavigate).toHaveBeenCalled();
  });

  it("switches brands in place, or to the same page of a brand's own pages", async () => {
    await render();
    let items = await openMenu();
    await act(async () => items[2].click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('b2');
    expect(push).not.toHaveBeenCalled();

    act(() => root.unmount());
    document.body.replaceChildren(container);
    root = createRoot(container);
    nav.pathname = '/dashboard/settings/brands/b1';
    await render();
    items = await openMenu();
    await act(async () => items[2].click());
    expect(push).toHaveBeenCalledWith('/dashboard/settings/brands/b2');
  });

  it('adds a brand on its own page', async () => {
    await render();
    const items = await openMenu();
    await act(async () => items[4].click());
    expect(push).toHaveBeenCalledWith('/dashboard/brands/new');
  });

  it("says a full plan's brand limit before the form, with the way to more (UX-09)", async () => {
    getBrandRoom.mockResolvedValue({
      full: true,
      max: 1,
      planName: 'Starter',
      upgrade: 'billing',
    });
    await render();
    await act(async () => (await openMenu())[4].click());
    expect(getBrandRoom).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Your plan's brands are full");
    expect(dialog.textContent).toContain('Your Starter plan includes 1 brand');
    const upgrade = [...dialog.querySelectorAll('a')].find((a) => a.textContent === 'Upgrade plan');
    expect(upgrade?.getAttribute('href')).toBe('/dashboard/settings?tab=billing');
  });

  it('offers Growth a brand added to its plan, and opens the form when the check fails', async () => {
    getBrandRoom.mockResolvedValue({ full: true, max: 4, planName: 'Growth', upgrade: 'add_on' });
    await render();
    await act(async () => (await openMenu())[4].click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Your Growth plan includes 4 brands');
    const addOn = [...dialog.querySelectorAll('a')].find(
      (a) => a.textContent === 'Add a brand to your plan',
    );
    expect(addOn?.getAttribute('href')).toBe('/dashboard/settings/billing#plan-add-ons');

    // A failed check never blocks: the form opens and creating the brand still checks.
    act(() => root.unmount());
    document.body.replaceChildren(container);
    root = createRoot(container);
    getBrandRoom.mockRejectedValue(new Error('offline'));
    await render();
    await act(async () => (await openMenu())[4].click());
    expect(push).toHaveBeenCalledWith('/dashboard/brands/new');
  });

  it('adds no brand on a read-only workspace: Add Brand opens the upgrade dialog', async () => {
    await render(false, true);
    const items = await openMenu();
    await act(async () => items[4].click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Adding brands needs a plan');
    expect(push).not.toHaveBeenCalled();
    // The mobile menu closes first, so the dialog isn't left behind it.
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate.mock.invocationCallOrder[0]).toBeLessThan(
      openUpgrade.mock.invocationCallOrder[0],
    );
    // All brands is reading: it stays open.
    await act(async () => (await openMenu())[3].click());
    expect(push).toHaveBeenCalledWith('/dashboard/settings/brands');

    // With no brand yet, the menu is the Add Brand button.
    act(() => root.unmount());
    document.body.replaceChildren(container);
    root = createRoot(container);
    store.brands = [];
    push.mockReset();
    await render(false, true);
    onNavigate.mockReset();
    await act(async () => container.querySelector('button')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding brands needs a plan');
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });

  // brands: admin/manager insert — the others would hit the wizard's first error.
  it('offers Add Brand to admins and managers only', async () => {
    role.canManage = false;
    await render();
    const items = await openMenu();
    expect(items.map((i) => i.textContent?.trim()).slice(3)).toEqual(['Show My All Brands']);

    act(() => root.unmount());
    document.body.replaceChildren(container);
    root = createRoot(container);
    store.brands = [];
    await render();
    expect(container.textContent).toBe('');
  });

  // A new browser: no brand listed yet isn't no brand at all.
  it('offers no Add Brand before the brands are loaded', async () => {
    store.brands = [];
    store.loaded = false;
    await render();
    expect(container.textContent).toBe('');
  });

  // Development plan, item 06: Portfolio, for an account with two brands or more.
  it('lights your brand when the pointer comes onto it, but not All brands on Portfolio', async () => {
    await render();
    expect(trigger().classList).toContain('brand-shine');
    await act(async () =>
      trigger().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })),
    );
    expect(trigger().getAttribute('data-brand-shine')).toBe('play');

    act(() => root.unmount());
    root = createRoot(container);
    nav.pathname = '/dashboard/portfolio';
    await render();
    await act(async () =>
      trigger().dispatchEvent(new MouseEvent('pointerover', { bubbles: true })),
    );
    expect(trigger().getAttribute('data-brand-shine')).toBeNull();
  });

  it('opens Portfolio from All brands', async () => {
    await render();
    await act(async () => (await openMenu())[0].click());
    expect(push).toHaveBeenCalledWith('/dashboard/portfolio');
    expect(onNavigate).toHaveBeenCalled();
  });

  it('is named All brands on Portfolio, and opens a brand picked there on its Visibility', async () => {
    nav.pathname = '/dashboard/portfolio';
    await render();
    expect(trigger().textContent).toBe('All brands');
    const items = await openMenu();
    // All brands is the one checked, not the brand selected before.
    expect(items[0].querySelector('svg.text-primary')).not.toBeNull();
    expect(items[1].querySelector('svg.text-primary')).toBeNull();
    await act(async () => items[2].click());
    expect(store.setActiveBrand).toHaveBeenCalledWith('b2');
    expect(push).toHaveBeenCalledWith('/dashboard/insights');
  });

  it('offers no All brands with one brand of its own: the demo brand is not one', async () => {
    store.brands = [brand('b1', 'Acme'), brand('demo', 'Brewline Coffee', true)];
    await render();
    const items = await openMenu();
    expect(items.some((i) => i.textContent?.startsWith('All brands'))).toBe(false);
  });

  it('has no room for the settings link when the sidebar is collapsed', async () => {
    await render(true);
    expect(trigger()).not.toBeNull();
    expect(settings()).toBeNull();
  });
});

describe('BrandSwitcher and the demo brand', () => {
  const labels = (items: HTMLElement[]) => items.map((i) => i.textContent?.trim());

  it('says the demo brand is one with sample data, in place of a domain', async () => {
    store.brands = [brand('b1', 'Acme'), brand('demo', 'Brewline Coffee', true)];
    await render(false, false, { demoBrand: { id: 'demo', hidden: false } });
    const items = await openMenu();
    expect(items[0].textContent).toContain('acme.example');
    expect(items[1].textContent).toContain('Brewline Coffee');
    expect(items[1].textContent).toContain('Demo · sample data');
    expect(items[1].textContent).not.toContain('brewline coffee.example');
  });

  it("says a brand isn't tracked yet in a workspace that never had a plan", async () => {
    store.brands = [brand('b1', 'Acme'), brand('demo', 'Brewline Coffee', true)];
    await render(false, true, { neverSubscribed: true }, false);
    const items = await openMenu();
    expect(items[0].textContent).toContain('Not tracked yet');
    expect(items[0].textContent).not.toContain('acme.example');
    expect(items[1].textContent).toContain('Demo · sample data');
  });

  it('hides the demo brand from the menu, for an admin or a manager', async () => {
    store.brands = [brand('b1', 'Acme'), brand('demo', 'Brewline Coffee', true)];
    store.activeBrandId = 'demo';
    setDemoHidden.mockResolvedValue({ ok: true, brandId: 'demo', hidden: true });
    await render(false, false, { demoBrand: { id: 'demo', hidden: false } });
    const items = await openMenu();
    expect(labels(items).at(-1)).toBe('Hide the demo brand');
    await act(async () => items.at(-1)!.click());
    expect(setDemoHidden).toHaveBeenCalledWith(true);
    expect(store.removeBrand).toHaveBeenCalledWith('demo');
    expect(refresh).toHaveBeenCalled();
  });

  it('shows a hidden demo brand again, and opens it', async () => {
    const demo = brand('demo', 'Brewline Coffee', true);
    setDemoHidden.mockResolvedValue({ ok: true, brandId: 'demo', hidden: false });
    getBrandById.mockResolvedValue(demo);
    await render(false, false, { demoBrand: { id: 'demo', hidden: true } });
    const items = await openMenu();
    expect(labels(items).at(-1)).toBe('Show the demo brand');
    await act(async () => items.at(-1)!.click());
    expect(setDemoHidden).toHaveBeenCalledWith(false);
    expect(store.addBrand).toHaveBeenCalledWith(demo);
    expect(store.setActiveBrand).toHaveBeenCalledWith('demo');
    expect(refresh).toHaveBeenCalled();
  });

  it('says so when the demo brand could not be changed', async () => {
    setDemoHidden.mockResolvedValue({ ok: false, status: 500 });
    await render(false, false, { demoBrand: { id: 'demo', hidden: true } });
    const items = await openMenu();
    await act(async () => items.at(-1)!.click());
    expect(toastError).toHaveBeenCalledWith("Couldn't change the demo brand. Try again.");
    expect(store.addBrand).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('offers neither without a demo brand, nor to other members', async () => {
    await render();
    let items = await openMenu();
    expect(labels(items)).not.toContain('Hide the demo brand');

    act(() => root.unmount());
    document.body.replaceChildren(container);
    root = createRoot(container);
    role.canManage = false;
    await render(false, false, { demoBrand: { id: 'demo', hidden: true } });
    items = await openMenu();
    expect(labels(items)).not.toContain('Show the demo brand');
  });
});

describe('BrandSwitcher in a workspace without a demo brand', () => {
  it('offers Show the demo brand to an admin or a manager, which makes and opens it', async () => {
    store.brands = [brand('b1', 'Acme')];
    await render(false, false, { demoBrand: null });
    const items = await openMenu();
    const show = items.find((i) => i.textContent?.trim() === 'Show the demo brand');
    expect(show).toBeDefined();
    await act(async () => show!.click());
    expect(explore).toHaveBeenCalledOnce();
  });

  it("doesn't offer it to a person who can't manage brands", async () => {
    store.brands = [brand('b1', 'Acme')];
    role.canManage = false;
    await render(false, false, { demoBrand: null });
    const items = await openMenu();
    expect(items.some((i) => i.textContent?.trim() === 'Show the demo brand')).toBe(false);
    role.canManage = true;
  });
});

describe('BrandSwitcher and pitch projects (00677)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
    pitchRoom.get.mockReset().mockResolvedValue(null);
  });
  afterEach(() => vi.useRealTimers());

  it('marks a pitch with its days left, and an ended one with its deletion day', async () => {
    store.brands = [
      Object.assign(brand('b1', 'Acme'), { pitchExpiresAt: '2026-12-28T10:00:00Z' }),
      Object.assign(brand('b2', 'Globex'), {
        isActive: false,
        pitchExpiresAt: '2026-12-20T10:00:00Z',
      }),
    ];
    await render();
    // Under the open brand's name, never cutting it short.
    expect(container.querySelector('[data-slot="pitch-active-badge"]')?.textContent).toBe(
      'Pitch · 5 days left',
    );
    const items = await openMenu();
    const text = items.map((item) => item.textContent);
    // (Each starts with its avatar's letter.)
    expect(text).toContain('AAcmePitch5 days left · acme.example');
    // Ended: its own badge, not Paused.
    expect(text).toContain('GGlobexPitch · endedEnded · deleted Jan 3');
  });

  it('offers a new pitch with what is left, on a plan that has them', async () => {
    pitchRoom.get.mockResolvedValue({
      limits: { atOnce: 3, perMonth: 10 },
      usage: { running: 2, startedThisMonth: 7 },
      refusal: null,
    });
    await render();
    await openMenu();
    const item = document.querySelector<HTMLElement>('[data-action="pitch.new"]');
    expect(item?.textContent).toBe('New pitch project2 of 3 running · 7 of 10 this month');
    await act(async () => item?.click());
    expect(push).toHaveBeenCalledWith('/dashboard/brands/new?pitch=1');
  });

  it('greys it out when all are running', async () => {
    pitchRoom.get.mockResolvedValue({
      limits: { atOnce: 3, perMonth: 10 },
      usage: { running: 3, startedThisMonth: 7 },
      refusal: 'running_full',
    });
    await render();
    await openMenu();
    const item = document.querySelector<HTMLElement>('[data-action="pitch.new"]');
    expect(item?.hasAttribute('data-disabled')).toBe(true);
    expect(item?.textContent).toContain('3 of 3 running · convert or let one end');
  });

  it('offers none on a plan without pitches', async () => {
    pitchRoom.get.mockResolvedValue({
      limits: { atOnce: 0, perMonth: 0 },
      usage: { running: 0, startedThisMonth: 0 },
      refusal: 'not_offered',
    });
    await render();
    await openMenu();
    expect(document.querySelector('[data-action="pitch.new"]')).toBeNull();
  });
});
