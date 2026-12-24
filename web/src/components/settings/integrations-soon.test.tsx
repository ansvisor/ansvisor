import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { SOON_INTEGRATIONS } from '@/config/integrations-soon';

const requests = vi.hoisted(() => ({
  readIntegrationRequests: vi.fn(),
  setIntegrationRequest: vi.fn(),
  sendIntegrationRequest: vi.fn(),
}));
vi.mock('@/lib/actions/integration-requests', () => requests);
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const openUpgrade = vi.hoisted(() => vi.fn());
const gate = vi.hoisted(() => ({ isLocked: false }));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({
    isLocked: gate.isLocked,
    openUpgrade,
    guard:
      <Args extends unknown[]>(fn: (...args: Args) => unknown, options: { action?: string } = {}) =>
      (...args: Args) =>
        gate.isLocked ? openUpgrade(options.action) : fn(...args),
  }),
}));

const { SoonIntegrations } = await import('./integrations-soon');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Coming soon (00571): I want this records a request through the server and
 * reads Requested; clicked again it takes it back. "Don't see yours?" sends a
 * short note. A self-hosted install follows the GitHub issues instead.
 */

const BRAND = '11111111-1111-4111-8111-111111111111';
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  gate.isLocked = false;
  requests.readIntegrationRequests.mockResolvedValue({ ok: true, keys: ['strapi'], sentToday: 0 });
  requests.setIntegrationRequest.mockImplementation(async (_key: string, wanted: boolean) => ({
    ok: true,
    requested: wanted,
  }));
  requests.sendIntegrationRequest.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render({ cloud = true, showOther = true } = {}) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SoonIntegrations
          items={SOON_INTEGRATIONS}
          cloud={cloud}
          brandId={BRAND}
          showOther={showOther}
        />
      </NextIntlClientProvider>,
    ),
  );
}
const card = (key: string) => container.querySelector<HTMLElement>(`[data-soon="${key}"]`)!;
const want = (key: string) => card(key).querySelector<HTMLButtonElement>('button')!;
const typeNote = async (text: string) => {
  const input = card('other').querySelector<HTMLInputElement>('input')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const submit = async () => {
  const form = card('other').querySelector('form')!;
  await act(async () => form.requestSubmit());
};

describe('SoonIntegrations', () => {
  it('lists every item of the config, dashed, with Soon, its group and its line', async () => {
    await render();
    const keys = [...container.querySelectorAll<HTMLElement>('[data-soon]')].map(
      (c) => c.dataset.soon,
    );
    expect(keys).toEqual([...SOON_INTEGRATIONS.map((item) => item.key), 'other']);
    expect(card('shopify').className).toContain('border-dashed');
    expect(card('shopify').textContent).toContain('Soon');
    expect(card('shopify').textContent).toContain('Store');
    expect(card('shopify').textContent).toContain(
      'Catalog sync, orders and AI-referred revenue per product.',
    );
    // Every item has its line in en.json.
    for (const item of SOON_INTEGRATIONS) {
      expect(card(item.key).textContent).not.toContain('settings.integrationCards');
    }
  });

  it('shows what the person asked for already as Requested', async () => {
    await render();
    expect(want('strapi').textContent).toBe('Requested');
    expect(want('strapi').getAttribute('aria-pressed')).toBe('true');
    expect(want('shopify').textContent).toBe('I want this');
    expect(want('shopify').getAttribute('aria-pressed')).toBe('false');
  });

  it('records I want this through the server, and takes it back on a second click', async () => {
    await render();
    await act(async () => want('shopify').click());
    expect(requests.setIntegrationRequest).toHaveBeenLastCalledWith('shopify', true, BRAND);
    expect(want('shopify').textContent).toBe('Requested');
    expect(want('shopify').getAttribute('aria-label')).toBe('Requested: Shopify');

    await act(async () => want('shopify').click());
    expect(requests.setIntegrationRequest).toHaveBeenLastCalledWith('shopify', false, BRAND);
    expect(want('shopify').textContent).toBe('I want this');
  });

  it("puts the button back and says so when the request isn't saved", async () => {
    requests.setIntegrationRequest.mockResolvedValueOnce({ ok: false, error: 'server' });
    await render();
    await act(async () => want('zapier').click());
    expect(want('zapier').textContent).toBe('I want this');
    expect(toast.error).toHaveBeenCalledWith("Couldn't save your request. Try again.");
  });

  it('opens the plan dialog on a read-only workspace, and on a refusal for the plan', async () => {
    gate.isLocked = true;
    await render();
    await act(async () => want('zapier').click());
    expect(openUpgrade).toHaveBeenCalledWith('Asking for an integration needs a plan');
    expect(requests.setIntegrationRequest).not.toHaveBeenCalled();

    gate.isLocked = false;
    await render();
    requests.setIntegrationRequest.mockRejectedValueOnce(
      Object.assign(new Error('read-only'), { digest: 'subscription_inactive' }),
    );
    await act(async () => want('zapier').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Asking for an integration needs a plan');
    expect(want('zapier').textContent).toBe('I want this');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('sends a "Don’t see yours?" note, then says thanks', async () => {
    await render();
    await typeNote('  Shopware   6 ');
    await submit();
    expect(requests.sendIntegrationRequest).toHaveBeenCalledExactlyOnceWith('Shopware 6', BRAND);
    expect(card('other').querySelector('[role="status"]')!.textContent).toBe('Thanks, we got it.');
    expect(card('other').querySelector('input')).toBeNull();
  });

  it('checks the note before sending it, and says what the server turned down', async () => {
    await render();
    await typeNote('x');
    await submit();
    expect(requests.sendIntegrationRequest).not.toHaveBeenCalled();
    expect(card('other').textContent).toContain("Write the tool's name.");

    requests.sendIntegrationRequest.mockResolvedValueOnce({ ok: false, error: 'tooMany' });
    await typeNote('Klaviyo');
    await submit();
    expect(card('other').textContent).toContain("You've sent 5 requests today.");
    expect(card('other').querySelector('input')).not.toBeNull();
  });

  it('caps the note at 200 characters in the box', async () => {
    await render();
    expect(card('other').querySelector('input')!.maxLength).toBe(200);
  });

  it('offers no box once the day’s requests are sent', async () => {
    requests.readIntegrationRequests.mockResolvedValue({ ok: true, keys: [], sentToday: 5 });
    await render();
    expect(card('other').querySelector('input')).toBeNull();
    expect(card('other').textContent).toContain("You've sent 5 requests today.");
  });

  it('on a self-hosted install, links each card to its GitHub issue and reads nothing', async () => {
    await render({ cloud: false });
    expect(requests.readIntegrationRequests).not.toHaveBeenCalled();
    const link = card('shopify').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://github.com/ansvisor/ansvisor/issues/1265');
    expect(link.textContent).toBe('Follow on GitHub');
    expect(card('shopify').querySelector('button')).toBeNull();
    // PostHog has no issue yet: nothing to follow.
    expect(card('posthog').querySelector('a')).toBeNull();
    expect(card('other').querySelector('a')!.getAttribute('href')).toContain('/issues/new');
  });
});
