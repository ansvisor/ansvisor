import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { toast } from 'sonner';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { ScimSettings } from '@/lib/actions/scim';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 5: company
 * sign-in first, then the endpoint and the token, shown once; Replace and
 * Revoke ask first. A read-only workspace makes no token.
 */

const scim = vi.hoisted(() => ({
  createScimToken: vi.fn(),
  revokeScimToken: vi.fn(),
  getScimSettings: vi.fn(),
}));
vi.mock('@/lib/actions/scim', () => scim);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { ScimSection } = await import('./scim-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TOKEN = 'scim_9fK2xQ7mVt3LwB8nR4cY1hZ6pD0sJ5gE2aU7kN3qW8vXk7Qz';
const openUpgrade = vi.fn();
const onChanged = vi.fn();
const onOpenSso = vi.fn();
let container: HTMLDivElement;
let root: Root;

const settings = (over: Partial<ScimSettings> = {}): ScimSettings => ({
  allowed: true,
  ssoConnected: true,
  token: null,
  ...over,
});
const inUse = {
  lastFour: 'k7Qz',
  createdAt: '2026-12-21T10:00:00Z',
  createdByName: 'Elif Kaya',
  lastUsedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  scim.createScimToken.mockResolvedValue({ token: TOKEN, lastFour: 'k7Qz' });
  scim.revokeScimToken.mockResolvedValue({ ok: true });
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async () => {}) },
    configurable: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(value: ScimSettings, isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ScimSection settings={value} onChanged={onChanged} onOpenSso={onOpenSso} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const byText = (text: string) =>
  [...document.body.querySelectorAll<HTMLElement>('button')].find(
    (b) => b.textContent?.trim() === text,
  );
const click = (el: Element | undefined) =>
  act(async () => {
    (el as HTMLElement).click();
  });
const dialog = () => document.querySelector('[role="dialog"]');

describe('ScimSection', () => {
  it('asks for company sign-in first, with a way to it', async () => {
    await render(settings({ ssoConnected: false }));
    expect(container.querySelector('[data-slot="scim-steps"]')?.textContent).toContain(
      'Connect company sign-in first',
    );
    expect(container.querySelector('[data-slot="scim-connection"]')).toBeNull();
    await click(byText('Open Sign-in (SSO)'));
    expect(onOpenSso).toHaveBeenCalled();
  });

  it('shows the endpoint, and the token once when it is made', async () => {
    await render(settings());
    expect(container.querySelector('[data-slot="scim-endpoint"]')?.textContent).toMatch(
      /\/api\/scim\/v2$/,
    );
    expect(container.textContent).toContain('Not set up');
    await click(byText('Create token'));
    expect(scim.createScimToken).toHaveBeenCalledTimes(1);
    expect(dialog()?.textContent).toContain('Your SCIM token');
    expect(dialog()?.textContent).toContain(TOKEN);
    await click(byText('Copy token'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(TOKEN);
    expect(onChanged).toHaveBeenCalled();
    // Closed, it is gone from the page.
    await click(byText('Done'));
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('shows the token in use by its last four only, and replaces it after asking', async () => {
    await render(settings({ token: inUse }));
    expect(container.querySelector('[data-slot="scim-token"]')?.textContent).toBe(
      'scim_••••••••k7Qz',
    );
    expect(container.textContent).toContain('Created Dec 21 by Elif Kaya');
    expect(container.textContent).toContain('No request yet');
    await click(byText('Replace'));
    expect(scim.createScimToken).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('The current token stops at once');
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Replace'));
    expect(scim.createScimToken).toHaveBeenCalledTimes(1);
    expect(dialog()?.textContent).toContain(TOKEN);
  });

  it('revokes the token after asking', async () => {
    await render(settings({ token: inUse }));
    await click(byText('Revoke'));
    expect(scim.revokeScimToken).not.toHaveBeenCalled();
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Revoke'));
    expect(scim.revokeScimToken).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('SCIM token revoked');
    expect(onChanged).toHaveBeenCalled();
  });

  it('says why a token wasn’t made', async () => {
    scim.createScimToken.mockResolvedValue({ error: 'x', code: 'no_sso' });
    await render(settings());
    await click(byText('Create token'));
    expect(toast.error).toHaveBeenCalledWith('Connect company sign-in first.');
    expect(dialog()).toBeNull();
  });

  it('opens the upgrade dialog instead of making a token while read-only; Revoke still works', async () => {
    await render(settings({ token: inUse }), true);
    await click(byText('Replace'));
    expect(openUpgrade).toHaveBeenCalledWith('Changing SCIM needs a plan');
    expect(dialog()).toBeNull();
    await click(byText('Revoke'));
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Revoke'));
    expect(scim.revokeScimToken).toHaveBeenCalled();
  });
});
