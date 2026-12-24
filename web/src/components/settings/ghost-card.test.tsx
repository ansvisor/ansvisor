import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { IntegrationReportContext, type IntegrationReport } from './integration-status';
import type { GhostConnection, GhostError } from '@/lib/ghost-client';

const client = vi.hoisted(() => ({
  readGhost: vi.fn(),
  connectGhost: vi.fn(),
  disconnectGhost: vi.fn(),
}));
vi.mock('@/lib/ghost-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ghost-client')>()),
  ...client,
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const store = vi.hoisted(() => ({ activeBrandId: 'b1' }));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: () => ({
    activeBrandId: store.activeBrandId,
    brands: [
      { id: 'b1', name: 'Acme' },
      { id: 'b2', name: 'Beta' },
    ],
  }),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
const flows = () =>
  analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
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

const { GhostCard } = await import('./ghost-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Settings › Integrations › Ghost (Send to CMS #2157; 00698): a brand's site and Admin API key. */

// Every reason the client names has its words: a missing one fails typecheck.
const ERROR_TEXTS: Record<Exclude<GhostError, 'subscription'>, string> = messages.settings.ghost
  .errors;

const KEY = `${'a1'.repeat(12)}:${'0f'.repeat(32)}`;

let container: HTMLDivElement;
let root: Root;

const CONNECTED: GhostConnection = {
  status: 'connected',
  siteUrl: 'https://acme.ghost.io',
  siteName: 'Acme Journal',
  connectedAt: '2026-12-24T10:00:00Z',
  updatedAt: '2026-12-24T10:00:00Z',
};

let reported: IntegrationReport | null = null;
const reporter = {
  report: (_key: string, report: IntegrationReport | null) => {
    reported = report;
  },
  meta: () => {},
};

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <IntegrationReportContext.Provider value={reporter}>
          <GhostCard />
        </IntegrationReportContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}
const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === label);
const click = async (el: Element | undefined) => {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    (el as HTMLElement).click();
  });
};
const field = (label: string) => {
  const name = [...container.querySelectorAll('label')].find((l) => l.textContent === label);
  return container.querySelector<HTMLInputElement>(`[id="${name!.htmlFor}"]`)!;
};
async function type(label: string, value: string) {
  const input = field(label);
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const submit = async () => {
  await act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};
const remount = async () => {
  act(() => root.unmount());
  root = createRoot(container);
  await render();
};

beforeEach(() => {
  analytics.track.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  role.canManage = true;
  store.activeBrandId = 'b1';
  gate.isLocked = false;
  openUpgrade.mockReset();
  for (const fn of Object.values(client)) fn.mockReset();
  for (const fn of Object.values(toast)) fn.mockReset();
  client.readGhost.mockResolvedValue({ ok: true, configured: true, connection: null });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('GhostCard', () => {
  it('reports its state to its card on Settings › Integrations', async () => {
    await render();
    expect(reported).toEqual({ state: 'not_connected', label: null, meta: null });
    client.readGhost.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await remount();
    expect(reported).toEqual({ state: 'connected', label: null, meta: 'Acme Journal' });
    client.readGhost.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, status: 'auth_failed' },
    });
    await remount();
    expect(reported).toEqual({ state: 'attention', label: 'Key refused', meta: null });
  });

  it('connects the site with its API URL and Admin API key, never keeping the key', async () => {
    client.connectGhost.mockResolvedValue({ ok: true, connection: CONNECTED });
    await render();
    expect(field('Admin API key').type).toBe('password');
    expect(field('Admin API key').autocomplete).toBe('new-password');
    expect(button('Connect')!.disabled).toBe(true);
    await type('API URL', 'acme.ghost.io ');
    await type('Admin API key', ` ${KEY} `);
    await submit();
    expect(client.connectGhost).toHaveBeenCalledWith('b1', {
      siteUrl: 'acme.ghost.io',
      adminKey: KEY,
    });
    expect(toast.success).toHaveBeenCalledWith('Ghost connected');
    expect(flows()).toEqual([
      ['flow_started', { flow: 'cms_connect', target: 'ghost' }],
      ['flow_completed', { flow: 'cms_connect', target: 'ghost' }],
    ]);
    expect(container.textContent).toContain('Site: https://acme.ghost.io');
    expect(container.textContent).toContain('Pages go to Acme Journal as draft posts.');
    expect(container.querySelector('input[type="password"]')).toBeNull();
  });

  it('stops a Content API key (no colon) before it is sent', async () => {
    await render();
    await type('API URL', 'acme.ghost.io');
    await type('Admin API key', '22444f78447824223cefc48062');
    expect(button('Connect')!.disabled).toBe(true);
    expect(container.textContent).toContain(messages.settings.ghost.keyShape);
    await type('Admin API key', KEY);
    expect(button('Connect')!.disabled).toBe(false);
    expect(container.textContent).not.toContain(messages.settings.ghost.keyShape);
  });

  it('says what the site answered, in our words, and keeps the address', async () => {
    client.connectGhost.mockResolvedValue({ ok: false, code: 'not_ghost' });
    await render();
    await type('API URL', 'acme.example');
    await type('Admin API key', KEY);
    await submit();
    expect(toast.error).toHaveBeenCalledWith(ERROR_TEXTS.not_ghost);
    expect(field('API URL').value).toBe('acme.example');
    expect(flows()[1]).toEqual([
      'flow_failed',
      { flow: 'cms_connect', target: 'ghost', error_code: 'not_ghost' },
    ]);
  });

  it('asks to connect again after a refused key, with the address filled in', async () => {
    client.readGhost.mockResolvedValue({
      ok: true,
      configured: true,
      connection: { ...CONNECTED, status: 'auth_failed' },
    });
    await render();
    expect(container.textContent).toContain('Ghost refused the saved Admin API key.');
    expect(field('API URL').value).toBe('https://acme.ghost.io');
    expect(field('Admin API key').value).toBe('');
  });

  it('changes the key on demand, and goes back on Cancel', async () => {
    client.readGhost.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.querySelector('form')).toBeNull();
    await click(button('Change key'));
    expect(container.querySelector('form')).not.toBeNull();
    await click(button('Cancel'));
    expect(container.querySelector('form')).toBeNull();
  });

  it('disconnects, and says to delete the integration in Ghost', async () => {
    client.readGhost.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    client.disconnectGhost.mockResolvedValue({ ok: true, success: true });
    await render();
    await click(button('Disconnect'));
    await click(button('Disconnect', document.querySelector('[role="dialog"]')!));
    expect(client.disconnectGhost).toHaveBeenCalledWith('b1');
    expect(toast.success).toHaveBeenCalledWith(messages.settings.ghost.disconnected);
    expect(container.textContent).not.toContain('Pages go to');
  });

  it('shows members where pages go, with no form or buttons', async () => {
    role.canManage = false;
    client.readGhost.mockResolvedValue({ ok: true, configured: true, connection: CONNECTED });
    await render();
    expect(container.textContent).toContain('Pages go to Acme Journal as draft posts.');
    expect(container.querySelector('form')).toBeNull();
    expect(button('Disconnect')).toBeUndefined();
  });

  it('says when the server can’t keep a key, or the connection can’t be read', async () => {
    client.readGhost.mockResolvedValue({ ok: true, configured: false, connection: null });
    await render();
    expect(container.textContent).toContain("Ghost isn't set up on this server yet.");
    client.readGhost.mockResolvedValue({ ok: false, code: 'failed' });
    await remount();
    expect(container.textContent).toContain("Couldn't read the Ghost connection right now.");
  });

  it('on a read-only workspace, connects nothing', async () => {
    gate.isLocked = true;
    await render();
    await type('API URL', 'acme.ghost.io');
    await type('Admin API key', KEY);
    await submit();
    expect(openUpgrade).toHaveBeenLastCalledWith('Connecting your CMS needs a plan');
    expect(client.connectGhost).not.toHaveBeenCalled();
  });
});
