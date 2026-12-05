import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * Ads' early access (owner, 2026-12-05): ChatGPT Ads first, the other
 * platforms only named "Coming later", and Contact us, which asks the server
 * once and then thanks; the demo brand gets the plan dialog.
 */

class AdsApiError extends Error {
  code: string | null;
  constructor(code: string | null) {
    super('ads');
    this.code = code;
  }
}
const api = vi.hoisted(() => ({ requestAdsEarlyAccess: vi.fn() }));
vi.mock('@/lib/ads/api', () => ({ ...api, AdsApiError }));
const openUpgrade = vi.fn();
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeDialog: () => ({ openUpgrade }),
}));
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
  api.requestAdsEarlyAccess.mockReset().mockResolvedValue({ logged: true });
  openUpgrade.mockReset();
  toastError.mockReset();
  useBrandStore.setState({ brands: [], activeBrandId: 'b1' });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = () =>
  act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AdsEarlyAccess />
      </NextIntlClientProvider>,
    );
  });
const contact = () =>
  container.querySelector<HTMLButtonElement>('[data-action="ads.earlyAccess.contact"]');
const click = () =>
  act(async () => {
    contact()!.click();
  });

describe('AdsEarlyAccess', () => {
  it('offers ChatGPT Ads first and only names the other platforms', async () => {
    await render();
    expect(container.textContent).toContain('Win the buyers ChatGPT is already talking to');
    expect(container.textContent).toContain('ChatGPT AdsAds in ChatGPT conversationsFirst');
    const later = [...container.querySelectorAll('[data-platform]')].map((row) => row.textContent);
    expect(later).toEqual([
      'Google AdsComing later',
      'Microsoft AdvertisingComing later',
      'Meta AdsComing later',
      'LinkedIn AdsComing later',
    ]);
    expect(container.querySelectorAll('button')).toHaveLength(1);
  });

  it('sends the request for the brand, then thanks instead of the button', async () => {
    await render();
    await click();
    expect(api.requestAdsEarlyAccess).toHaveBeenCalledWith('b1');
    expect(contact()).toBeNull();
    expect(container.querySelector('[data-slot="ads-early-access-done"]')?.textContent).toBe(
      "Thanks. We'll e-mail you to set up Ads together.",
    );
  });

  it('opens the plan dialog on the demo brand, and says when it failed', async () => {
    api.requestAdsEarlyAccess.mockRejectedValueOnce(new AdsApiError('demo_brand'));
    await render();
    await click();
    expect(openUpgrade).toHaveBeenCalledOnce();
    expect(contact()).not.toBeNull();
    api.requestAdsEarlyAccess.mockRejectedValueOnce(new AdsApiError('failed'));
    await click();
    expect(toastError).toHaveBeenCalledWith("Your message didn't go through. Try again.");
  });
});
