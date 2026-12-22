import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { ThankYouPage } from '@/lib/thank-you-pages';
import { ThankYouPages } from './_thank-you-pages';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

const actions = vi.hoisted(() => ({
  getThankYouPages: vi.fn(),
  saveThankYouPage: vi.fn(),
  deleteThankYouPage: vi.fn(),
}));
vi.mock('@/lib/actions/thank-you-pages', () => ({
  getThankYouPages: (...args: unknown[]) => actions.getThankYouPages(...args),
  saveThankYouPage: (...args: unknown[]) => actions.saveThankYouPage(...args),
  deleteThankYouPage: (...args: unknown[]) => actions.deleteThankYouPage(...args),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Brand settings › Tracking › Conversions from AI visits › Thank-you pages
 * (00616): the brand's pages with their last 30 days, added, changed and
 * removed by admins and managers, read-only workspaces sent to the upgrade
 * dialog.
 */

const PAGES: ThankYouPage[] = [
  {
    id: 'p1',
    urlContains: '/te%C5%9Fekk%C3%BCrler',
    goal: 'order',
    value: null,
    currency: null,
    conversions: 12,
  },
  {
    id: 'p2',
    urlContains: '/welcome',
    goal: 'signup',
    value: 120,
    currency: 'EUR',
    conversions: 3,
  },
];

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  role.canManage = true;
  actions.getThankYouPages.mockReset().mockResolvedValue(PAGES);
  actions.saveThankYouPage.mockReset();
  actions.deleteThankYouPage.mockReset();
  openUpgrade.mockReset();
  Object.values(toast).forEach((fn) => fn.mockReset());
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
          <ThankYouPages brandId="b1" />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const rows = () => [...container.querySelectorAll('[data-slot="thank-you-page"]')];
const button = (name: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent === name,
  );
const click = async (el: Element | undefined) => {
  if (!el) throw new Error('nothing to click');
  await act(async () => (el as HTMLElement).click());
};
const type = async (el: Element | null, value: string) => {
  if (!el) throw new Error('nothing to type in');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const addForm = () => container.querySelector('[data-slot="thank-you-add"]');

describe('ThankYouPages', () => {
  it('lists the pages with their goal, fixed value and last 30 days', async () => {
    await render();
    expect(actions.getThankYouPages).toHaveBeenCalledWith('b1');
    expect(container.textContent).toContain('Thank-you pages');
    expect(container.textContent).toContain('No code');
    const [order, signup] = rows();
    expect(order.textContent).toContain('/teşekkürler');
    expect(order.textContent).toContain('Order');
    expect(order.textContent).toContain('—');
    expect(order.textContent).toContain('12');
    expect(signup.textContent).toContain('/welcome');
    expect(signup.textContent).toContain('€120');
  });

  it('says an order page without a fixed value has no amount, behind an (i)', async () => {
    await render();
    const [order, signup] = rows();
    expect(order.querySelector('[data-slot="no-amount"]')?.textContent).toBe('No amount');
    expect(order.querySelector('[aria-label="Where order amounts come from"]')).not.toBeNull();
    expect(signup.querySelector('[data-slot="no-amount"]')).toBeNull();
  });

  it('adds a page and shows it with its count', async () => {
    actions.saveThankYouPage.mockResolvedValue({
      page: {
        id: 'p3',
        urlContains: '/thank-you',
        goal: 'signup',
        value: null,
        currency: null,
        conversions: 5,
      },
      counted: true,
    });
    await render();
    await type(addForm()!.querySelector('input[placeholder="/thank-you"]'), '/thank-you');
    await act(async () => {
      addForm()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(actions.saveThankYouPage).toHaveBeenCalledWith({
      brandId: 'b1',
      id: null,
      urlContains: '/thank-you',
      goal: 'signup',
      value: '',
      currency: 'USD',
    });
    expect(rows()).toHaveLength(3);
    expect(rows()[2].textContent).toContain('/thank-you');
    expect(toast.success).toHaveBeenCalledWith(
      'Thank-you page added. AI visits from the last 30 days count too.',
    );
  });

  it('says why a page wasn’t saved, and when the past wasn’t counted', async () => {
    actions.saveThankYouPage.mockResolvedValueOnce({ error: 'duplicate' });
    await render();
    await type(addForm()!.querySelector('input[placeholder="/thank-you"]'), '/welcome');
    await act(async () => {
      addForm()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(toast.error).toHaveBeenCalledWith('That address is on the list already.');
    expect(rows()).toHaveLength(2);

    actions.saveThankYouPage.mockResolvedValueOnce({
      page: { ...PAGES[1], conversions: 0 },
      counted: false,
    });
    await click(button('Edit /welcome'));
    await click(button('Save'));
    expect(actions.saveThankYouPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'p2', urlContains: '/welcome', value: '120', currency: 'EUR' }),
    );
    expect(toast.warning).toHaveBeenCalled();
    // The count it had stays.
    expect(rows()[1].textContent).toContain('3');
  });

  it('removes a page after a confirm', async () => {
    actions.deleteThankYouPage.mockResolvedValue({ ok: true });
    await render();
    await click(button('Delete /welcome'));
    expect(container.textContent).toContain('Delete it and its conversions?');
    expect(actions.deleteThankYouPage).not.toHaveBeenCalled();
    await click(button('Delete', rows()[1]));
    expect(actions.deleteThankYouPage).toHaveBeenCalledWith({ brandId: 'b1', id: 'p2' });
    expect(rows()).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith('Thank-you page deleted, with its conversions.');
  });

  it('opens the upgrade dialog in a read-only workspace instead of changing anything', async () => {
    await render(true);
    await click(button('Edit /welcome'));
    expect(openUpgrade).toHaveBeenCalledWith('Changing thank-you pages needs a plan');
    expect(container.querySelector('[data-editing]')).toBeNull();
    await act(async () => {
      addForm()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(actions.saveThankYouPage).not.toHaveBeenCalled();
  });

  it('is read-only for members who don’t manage the brand', async () => {
    role.canManage = false;
    await render();
    expect(rows()).toHaveLength(2);
    expect(button('Edit /welcome')).toBeUndefined();
    expect(addForm()).toBeNull();
  });

  it('says when there are none, and when they can’t be read', async () => {
    actions.getThankYouPages.mockResolvedValueOnce([]);
    await render();
    expect(container.textContent).toContain('No thank-you pages yet.');

    act(() => root.unmount());
    root = createRoot(container);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    actions.getThankYouPages.mockRejectedValueOnce(new Error('boom'));
    await render();
    expect(container.textContent).toContain("Couldn't load the thank-you pages.");
    expect(addForm()).toBeNull();
    error.mockRestore();
  });
});
