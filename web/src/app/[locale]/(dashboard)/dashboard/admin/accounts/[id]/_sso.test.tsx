import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { SsoConnectionState } from '@/lib/staff-sso';
import { SsoCard } from './_sso';

/**
 * Company sign-in on a workspace's staff page (00639): what IT enters (to
 * copy), Connect for a plan with SSO, the refusals said in words, and
 * Remove asked twice.
 */

const actions = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));
vi.mock('@/lib/actions/staff-sso', () => ({
  saveSsoConnection: actions.save,
  removeSsoConnection: actions.remove,
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: actions.refresh }) }));
vi.mock('sonner', () => ({ toast: { error: actions.toastError, success: actions.toastSuccess } }));

const ORG = '11111111-1111-4111-8111-111111111111';
const BASE: SsoConnectionState = {
  allowed: true,
  configured: true,
  acsUrl: 'https://abc.supabase.co/auth/v1/sso/saml/acs',
  entityId: 'https://abc.supabase.co/auth/v1/sso/saml/metadata',
  connection: null,
};
const BRANDS = [{ id: 'b-one', name: 'Brand One', active: true, stoppedAt: null }];

let container: HTMLDivElement;
let root: Root;

async function render(state: SsoConnectionState) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SsoCard accountId={ORG} brands={BRANDS} state={state} />
      </NextIntlClientProvider>,
    );
  });
}

const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;

function type(selector: string, value: string) {
  const el = container.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
  const proto = Object.getPrototypeOf(el) as object;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  for (const fn of Object.values(actions)) fn.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('SsoCard', () => {
  it('shows what IT enters, and connects with what staff typed', async () => {
    actions.save.mockResolvedValue({ ok: true });
    await render(BASE);
    expect(container.textContent).toContain('Not connected');
    expect(container.textContent).toContain(BASE.acsUrl);
    expect(container.textContent).toContain(BASE.entityId);

    type('#staff-sso-metadata', 'https://sirket.okta.com/app/1/sso/saml/metadata');
    type('#staff-sso-domains', 'sirket.com');
    await act(async () => button('Manager').click());
    await act(async () => button('Connect').click());

    expect(actions.save).toHaveBeenCalledWith(ORG, {
      metadata: 'https://sirket.okta.com/app/1/sso/saml/metadata',
      domains: 'sirket.com',
      defaultRole: 'manager',
      brandScope: 'all',
      brandIds: [],
    });
    expect(actions.toastSuccess).toHaveBeenCalledWith('Company sign-in connected');
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('says a refusal in words', async () => {
    actions.save.mockResolvedValue({ ok: false, reason: 'domain_taken', domain: 'sirket.com' });
    await render(BASE);
    await act(async () => button('Connect').click());
    expect(actions.toastError).toHaveBeenCalledWith(
      'sirket.com signs in to another workspace already.',
    );
  });

  it('can’t connect on a plan without SSO, or before the server is set up', async () => {
    await render({ ...BASE, allowed: false });
    expect(container.textContent).toContain('Only a plan with SSO (Enterprise)');
    expect(button('Connect').disabled).toBe(true);

    await render({ ...BASE, configured: false });
    expect(container.textContent).toContain("isn't set up on this server yet");
    expect(button('Connect').disabled).toBe(true);
  });

  it('asks before removing a connection', async () => {
    actions.remove.mockResolvedValue({ ok: true });
    await render({
      ...BASE,
      connection: {
        providerId: '44444444-4444-4444-8444-444444444444',
        domains: ['sirket.com'],
        defaultRole: 'analyst',
        brandScope: 'all',
        brandIds: [],
        enforce: false,
        createdAt: '2026-12-16T10:00:00Z',
      },
    });
    expect(container.textContent).toContain('Connected');
    await act(async () => button('Remove').click());
    expect(actions.remove).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Remove company sign-in? People keep their accounts.');
    const confirm = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Remove',
    );
    await act(async () => confirm[0].click());
    expect(actions.remove).toHaveBeenCalledWith(ORG);
    expect(actions.toastSuccess).toHaveBeenCalledWith('Company sign-in removed');
  });
});
