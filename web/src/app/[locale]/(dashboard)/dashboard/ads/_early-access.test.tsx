import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * Ads' early access (owner, 2026-12-05, reopened 2027-01-02): what Ads brings
 * in ChatGPT, an example, and a button that asks for it. No other ad platform
 * is named.
 */

const ask = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/purchase-requests', () => ({ requestEarlyAccess: ask }));
const openUpgrade = vi.fn();
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ openUpgrade, guard: (fn: unknown) => fn }),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { AdsEarlyAccess } = await import('./_early-access');
const { useBrandStore } = await import('@/stores/use-brand-store');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  ask.mockResolvedValue({ ok: true, email: 'ana@shop.test' });
  role.canManage = true;
  useBrandStore.setState({ brands: [], activeBrandId: 'b1' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (asked = false) =>
  act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AdsEarlyAccess asked={asked} />
      </NextIntlClientProvider>,
    );
  });
const button = () => container.querySelector<HTMLButtonElement>('[data-action="earlyAccess.ask"]');
const click = () =>
  act(async () => {
    button()!.click();
  });

it('shows what Ads brings with an example, and names no other ad platform', async () => {
  await render();
  expect(container.textContent).toContain('Win the buyers ChatGPT is already talking to');
  expect(container.textContent).toContain('Suggest a waterproof 4-person tentPay');
  expect(container.textContent).not.toMatch(/Google|Meta|LinkedIn|Microsoft|later/i);
  expect(container.querySelectorAll('button')).toHaveLength(1);
});

it('asks for the brand, then says it arrived instead of the button', async () => {
  await render();
  await click();
  expect(ask).toHaveBeenCalledWith('b1', 'ads_access');
  expect(button()).toBeNull();
  expect(container.textContent).toContain('Your request reached us');
});

it('says so at once when the workspace asked before, and whom to ask without the right', async () => {
  await render(true);
  expect(button()).toBeNull();
  expect(container.textContent).toContain('Your request reached us');
  role.canManage = false;
  act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(button()).toBeNull();
  expect(container.textContent).toContain('Ask an admin or a manager');
});

it('opens the plan dialog on a demo brand or a lapsed plan, and says when it failed', async () => {
  ask.mockResolvedValueOnce({ ok: false, failure: 'subscription' });
  await render();
  await click();
  expect(openUpgrade).toHaveBeenCalledOnce();
  expect(button()).not.toBeNull();
  ask.mockResolvedValueOnce({ ok: false, failure: 'failed' });
  await click();
  expect(toastError).toHaveBeenCalledWith("Your request didn't go through. Try again.");
});
