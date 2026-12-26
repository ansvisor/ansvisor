import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { BingWebmasterError, BingWebmasterState } from '@/lib/bing-webmaster-client';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';

const client = vi.hoisted(() => ({
  readBingWebmaster: vi.fn(),
  saveBingWebmasterKey: vi.fn(),
  turnOffBingWebmaster: vi.fn(),
}));
vi.mock('@/lib/bing-webmaster-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/bing-webmaster-client')>()),
  ...client,
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: () => ({ activeBrandId: 'b1', brands: [{ id: 'b1', name: 'Acme' }] }),
}));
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

const { BingWebmasterCard } = await import('./bing-webmaster-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * Settings › Integrations › Bing Webmaster Tools (#2381, 00694): the brand's
 * own API key, saved once Bing accepts it, never shown again; today's quota;
 * Replace key and Turn off; a key Bing stopped accepting needs attention.
 */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<BingWebmasterError, 'subscription'>, string> = messages.settings
  .bingWebmaster.errors;

const API_KEY = 'abcdef0123456789abcdef0123456789';
const OFF: BingWebmasterState = {
  siteUrl: null,
  setAt: null,
  keyRefusedAt: null,
  quota: null,
  domainHost: 'www.acme.example',
  configured: true,
};
const ON: BingWebmasterState = {
  ...OFF,
  siteUrl: 'https://www.acme.example/',
  setAt: '2026-12-24T10:00:00Z',
  quota: { daily: 97, monthly: 2000 },
};

let container: HTMLDivElement;
let root: Root;
let reported: IntegrationReport | null = null;
const reporter = {
  report: (_key: string, report: IntegrationReport | null) => {
    reported = report;
  },
  meta: () => {},
};

beforeEach(() => {
  role.canManage = true;
  gate.isLocked = false;
  reported = null;
  for (const fn of Object.values(client)) fn.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
  openUpgrade.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = async (state: BingWebmasterState) => {
  client.readBingWebmaster.mockResolvedValue({ ok: true, bing: state });
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IntegrationReportContext.Provider value={reporter}>
          <BingWebmasterCard />
        </IntegrationReportContext.Provider>
      </NextIntlClientProvider>,
    ),
  );
};
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
const keyInput = () => container.querySelector<HTMLInputElement>('input[type="password"]');

/** Types into a React-controlled input. */
const type = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = async () =>
  act(async () => {
    keyInput()!.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

describe('BingWebmasterCard', () => {
  it('has words for every error the client names', () => {
    expect(Object.values(ERROR_TEXTS).every(Boolean)).toBe(true);
  });

  it('asks an admin or a manager for the key, with the steps, when it isn’t set up', async () => {
    await render(OFF);
    expect(container.textContent).toContain(
      'Add and verify www.acme.example in Bing Webmaster Tools.',
    );
    expect(container.querySelector('a[href="https://www.bing.com/webmasters"]')).not.toBeNull();
    expect(keyInput()).not.toBeNull();
    expect(reported).toMatchObject({ state: 'off', label: 'Not set up' });
  });

  it('saves the key, clears the field and never shows the key', async () => {
    await render(OFF);
    client.saveBingWebmasterKey.mockResolvedValue({ ok: true, bing: ON });
    act(() => type(keyInput()!, API_KEY));
    await submit();
    expect(client.saveBingWebmasterKey).toHaveBeenCalledWith('b1', API_KEY);
    expect(toast.success).toHaveBeenCalledWith('Key saved. Bing Webmaster Tools is on.');
    expect(container.textContent).not.toContain(API_KEY);
    expect(container.textContent).toContain('https://www.acme.example/');
    expect(container.textContent).toContain('97 pages left');
    expect(keyInput()).toBeNull();
    expect(reported).toMatchObject({ state: 'connected', meta: 'www.acme.example' });
  });

  it('says why Bing refused the key, beside the field', async () => {
    await render(OFF);
    client.saveBingWebmasterKey.mockResolvedValue({ ok: false, code: 'site' });
    act(() => type(keyInput()!, API_KEY));
    await submit();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(ERROR_TEXTS.site);
  });

  it('opens the upgrade dialog on a read-only workspace instead of saving', async () => {
    gate.isLocked = true;
    await render(OFF);
    act(() => type(keyInput()!, API_KEY));
    await submit();
    expect(openUpgrade).toHaveBeenCalled();
    expect(client.saveBingWebmasterKey).not.toHaveBeenCalled();
  });

  it('asks for a new key when Bing stopped accepting the saved one', async () => {
    await render({ ...ON, keyRefusedAt: '2026-12-24T12:00:00Z' });
    expect(container.querySelector('[data-slot="bing-webmaster-refused"]')).not.toBeNull();
    expect(keyInput()).not.toBeNull();
    expect(reported).toMatchObject({ state: 'attention' });
  });

  it('offers Replace key on a key that works', async () => {
    await render(ON);
    expect(keyInput()).toBeNull();
    act(() => button('Replace key')!.click());
    expect(keyInput()).not.toBeNull();
  });

  it('tells a member whether it is on, with nothing to change', async () => {
    role.canManage = false;
    await render(ON);
    expect(container.textContent).toContain(
      'On: pages on www.acme.example that go live are submitted to Bing once.',
    );
    expect(keyInput()).toBeNull();
    expect(button('Turn off')).toBeUndefined();
  });

  it('says so when this server can’t keep a key', async () => {
    await render({ ...OFF, configured: false });
    expect(keyInput()).toBeNull();
    expect(reported).toMatchObject({ state: 'not_configured' });
  });
});
