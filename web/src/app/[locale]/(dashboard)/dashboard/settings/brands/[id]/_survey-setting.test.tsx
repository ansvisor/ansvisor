import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { Brand } from '@/types';
import { SurveySetting } from './_survey-setting';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

const updateBrand = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({
  updateBrand: (...args: unknown[]) => updateBrand(...args),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Brand settings › Conversions from AI visits › Thank-you survey (00613):
 * off by default, saved at once by admins and managers; a read-only
 * workspace opens the upgrade dialog instead.
 */

const brand = (over: Partial<Brand> = {}): Brand => ({
  id: 'b1',
  organizationId: 'o1',
  name: 'Acme',
  slug: 'acme',
  trackingCode: 'abc123',
  shoppingModeEnabled: false,
  industry: 'Technology',
  isActive: true,
  domains: [],
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  conversionsEnabled: true,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onUpdate = vi.fn();
const openUpgrade = vi.fn();

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  updateBrand.mockReset().mockResolvedValue({});
  onUpdate.mockReset();
  openUpgrade.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
  role.canManage = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(over: Partial<Brand> = {}, isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <SurveySetting brand={brand(over)} onUpdate={onUpdate} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const checkbox = () => container.querySelector<HTMLElement>('#survey-on')!;
const click = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    (el as HTMLElement).click();
  });
};
const text = () => container.textContent ?? '';

describe('SurveySetting', () => {
  it('is off by default and says what it asks', async () => {
    await render();
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
    expect(text()).toContain('Thank-you survey');
    expect(text()).toContain('How did you hear about us?');
    expect(text()).not.toContain('once in 90 days');
    expect(text()).not.toContain('data-s');
  });

  it('turns it on, saves it at once and says to copy the tag again', async () => {
    await render();
    await click(checkbox());
    expect(updateBrand).toHaveBeenCalledWith('b1', { surveyEnabled: true });
    expect(onUpdate).toHaveBeenCalledWith({ surveyEnabled: true });
    expect(toast.success).toHaveBeenCalledWith(
      'The survey is on. Copy the tag below again, and it shows after the next order or form.',
    );
    expect(checkbox().getAttribute('aria-checked')).toBe('true');
    expect(text()).toContain('once in 90 days per browser');
    // The snippet asks only on a tag with data-s="1".
    expect(text()).toContain('For the survey, copy the tag below again: it now has data-s="1".');
  });

  it('turns it off, and says the tag goes back too', async () => {
    await render({ surveyEnabled: true });
    expect(checkbox().getAttribute('aria-checked')).toBe('true');
    await click(checkbox());
    expect(updateBrand).toHaveBeenCalledWith('b1', { surveyEnabled: false });
    expect(toast.success).toHaveBeenCalledWith(
      'The survey is off. Copy the tag below again: until then the snippet still asks after each conversion.',
    );
  });

  it('goes back when the save fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    updateBrand.mockRejectedValue(new Error('nope'));
    await render();
    await click(checkbox());
    expect(toast.error).toHaveBeenCalledWith("Couldn't save it. Try again.");
    expect(onUpdate).not.toHaveBeenCalled();
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
    error.mockRestore();
  });

  it('is read-only for members who can’t manage the brand', async () => {
    role.canManage = false;
    await render();
    expect(checkbox().hasAttribute('disabled') || checkbox().dataset.disabled !== undefined).toBe(
      true,
    );
    expect(text()).toContain('Only admins and managers can change this.');
    await click(checkbox());
    expect(updateBrand).not.toHaveBeenCalled();
  });

  it('opens the upgrade dialog in a read-only workspace instead of saving', async () => {
    await render({}, true);
    await click(checkbox());
    expect(openUpgrade).toHaveBeenCalled();
    expect(updateBrand).not.toHaveBeenCalled();
  });
});
