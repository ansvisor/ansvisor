import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { Brand } from '@/types';

/**
 * Brand settings › Brand logo: Admins and Managers set the client's logo
 * on a plan with white label; others see it; Starter names Growth; a
 * the card isn't shown where white label isn't offered.
 */

const actions = vi.hoisted(() => ({
  getBrandClientLogo: vi.fn(),
  prepareBrandClientLogoUpload: vi.fn(),
  setBrandClientLogo: vi.fn(),
}));
vi.mock('@/lib/actions/white-label', () => actions);
const uploadLogo = vi.hoisted(() => vi.fn());
vi.mock('@/lib/white-label/logo-upload', () => ({ uploadLogo }));
const plan = vi.hoisted(() => ({ isCloud: true }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan }));
// Whether this install offers white label: the cloud and a self-host do today.
const offered = vi.hoisted(() => ({ value: true }));
vi.mock('@/lib/white-label/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/white-label/kit')>()),
  whiteLabelOffered: () => offered.value,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const updateBrand = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({ updateBrand }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const onUpdate = vi.hoisted(() => vi.fn());

const { ClientLogoCard } = await import('./_client-logo-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = { id: 'brand-1', name: 'Northwind', logoUrl: null } as unknown as Brand;
const signed = 'https://store.example/sign/logo.png';

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  plan.isCloud = true;
  offered.value = true;
  role.canManage = true;
  updateBrand.mockResolvedValue({ logoUrl: 'https://cdn.example/logo.png', updatedAt: 'now' });
  actions.getBrandClientLogo.mockResolvedValue({
    ok: true,
    view: { available: true, requiredPlan: 'growth', canEdit: true, logoUrl: null },
  });
  actions.setBrandClientLogo.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ClientLogoCard brand={brand} onUpdate={onUpdate} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === text);

describe('ClientLogoCard', () => {
  it('names the brand the cover is prepared for', async () => {
    await render();
    expect(container.textContent).toContain(
      'Your brand\'s logo, shown on report covers beside "Prepared for Northwind".',
    );
    expect(actions.getBrandClientLogo).toHaveBeenCalledWith('brand-1');
  });

  it('uploads a picked logo for the brand and sets it', async () => {
    uploadLogo.mockResolvedValueOnce({ ok: true, path: 'org/brands/brand-1/id.png' });
    await render();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'logo.png', { type: 'image/png' })],
      configurable: true,
    });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(actions.setBrandClientLogo).toHaveBeenCalledWith('brand-1', 'org/brands/brand-1/id.png');
    expect(toast.success).toHaveBeenCalledWith('Brand logo saved.');
  });

  it('removes the logo', async () => {
    actions.getBrandClientLogo.mockResolvedValue({
      ok: true,
      view: { available: true, requiredPlan: 'growth', canEdit: true, logoUrl: signed },
    });
    await render();
    expect(container.querySelector('img')?.getAttribute('src')).toBe(signed);
    await act(async () => button('Remove')!.click());
    expect(actions.setBrandClientLogo).toHaveBeenCalledWith('brand-1', null);
  });

  it('opens the upgrade dialog instead on a read-only workspace', async () => {
    actions.getBrandClientLogo.mockResolvedValue({
      ok: true,
      view: { available: true, requiredPlan: 'growth', canEdit: true, logoUrl: signed },
    });
    await render(true);
    await act(async () => button('Remove')!.click());
    expect(openUpgrade).toHaveBeenCalledWith('Changing the brand logo needs a plan');
    expect(actions.setBrandClientLogo).not.toHaveBeenCalled();
  });

  it('shows an analyst the logo without a way to change it', async () => {
    actions.getBrandClientLogo.mockResolvedValue({
      ok: true,
      view: { available: true, requiredPlan: 'growth', canEdit: false, logoUrl: signed },
    });
    await render();
    expect(button('Replace')).toBeUndefined();
    expect(container.textContent).toContain('Only admins and managers change the brand logo.');
  });

  it('names Growth on Starter', async () => {
    actions.getBrandClientLogo.mockResolvedValue({
      ok: true,
      view: { available: false, requiredPlan: 'growth', canEdit: true, logoUrl: null },
    });
    await render();
    expect(container.textContent).toContain(
      'Uploading a brand logo comes with white label, on the Growth plan.',
    );
    expect(container.querySelector('input[type="file"]')).toBeNull();
  });

  it('shows its logo on white paper in both themes, as the report cover it goes on', async () => {
    await render();
    const paper = container.querySelector('[data-testid="logo-paper"]')!;
    expect(paper.className).toContain('bg-white');
    expect(paper.className).not.toMatch(/\bbg-muted|dark:/);
  });

  it('is titled Brand logo', async () => {
    await render();
    expect(container.querySelector('[data-slot="card-title"]')?.textContent).toBe('Brand logo');
  });

  it('saves a pasted logo URL into the same brand column, and tells the store', async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>('#logo-url')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(input, ' https://cdn.example/logo.png ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button('Save URL')!.click());
    expect(updateBrand).toHaveBeenCalledWith('brand-1', {
      logoUrl: 'https://cdn.example/logo.png',
    });
    expect(onUpdate).toHaveBeenCalledWith({
      logoUrl: 'https://cdn.example/logo.png',
      updatedAt: 'now',
    });
    expect(toast.success).toHaveBeenCalledWith('Logo URL saved.');
  });

  it('refuses a URL that does not start with http(s)://', async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>('#logo-url')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(input, 'logo.png');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.textContent).toContain('URL must start with https:// or http://');
    expect(button('Save URL')!.disabled).toBe(true);
  });

  it('keeps the URL field where white label is not offered, with no upload', async () => {
    offered.value = false;
    await render();
    expect(container.querySelector('#logo-url')).not.toBeNull();
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(actions.getBrandClientLogo).not.toHaveBeenCalled();
  });

  it('leaves the URL to admins and managers', async () => {
    role.canManage = false;
    await render();
    expect(container.querySelector<HTMLInputElement>('#logo-url')!.disabled).toBe(true);
  });
});
