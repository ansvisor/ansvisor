import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';

/**
 * "Share this with a teammate" (#3809): never on the first page, only for
 * people who can invite, hidden for 14 days as it opens, and for good with
 * Don't show again.
 */

const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const state = vi.hoisted(() => ({ pathname: '/dashboard', isDemo: false, isLocked: false }));
const readInviteNudge = vi.hoisted(() => vi.fn());
const hideCard = vi.hoisted(() => vi.fn(async () => ({ ok: true })));

vi.mock('@/i18n/navigation', () => ({ usePathname: () => state.pathname }));
vi.mock('@/components/providers/demo-brand-provider', () => ({
  useDemoBrand: () => ({ isDemo: state.isDemo }),
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ isLocked: state.isLocked }),
}));
vi.mock('@/lib/actions/invite-nudge', () => ({ readInviteNudge, inviteFromNudge: vi.fn() }));
vi.mock('@/lib/actions/user-brand-state', () => ({ hideCard }));
vi.mock('@/stores/use-brand-store', () => {
  const s = { activeBrandId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
  const useBrandStore = (pick: (v: typeof s) => unknown) => pick(s);
  useBrandStore.getState = () => s;
  return { useBrandStore };
});
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { InviteNudge } = await import('./invite-nudge');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  state.pathname = '/dashboard';
  state.isDemo = false;
  state.isLocked = false;
  window.sessionStorage.clear();
  readInviteNudge.mockReset();
  readInviteNudge.mockResolvedValue({ kind: 'rival', rival: 'Profound', prompts: 3 });
  hideCard.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(role: TeamRole) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RoleProvider role={role}>
          <InviteNudge />
        </RoleProvider>
      </NextIntlClientProvider>,
    );
  });
}

async function moveTo(pathname: string, role: TeamRole = 'admin') {
  state.pathname = pathname;
  render(role);
  await act(async () => {});
}

describe('InviteNudge', () => {
  it('is not asked for on the first page, and opens after moving on', async () => {
    render('admin');
    await act(async () => {});
    expect(readInviteNudge).not.toHaveBeenCalled();

    await moveTo('/dashboard/prompts');
    expect(readInviteNudge).toHaveBeenCalledWith(BRAND);
    expect(document.body.textContent).toContain('Profound is ahead of you on 3 prompts');
    expect(document.body.textContent).toContain('Share this with a teammate');
    // Shown once: it hides itself for the snooze as it opens.
    expect(hideCard).toHaveBeenCalledWith(BRAND, 'invite-teammate', expect.any(Date));
  });

  it('hides for good with Don’t show again', async () => {
    render('manager');
    await moveTo('/dashboard/prompts', 'manager');
    const never = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === "Don't show again",
    );
    await act(async () => never?.click());
    expect(hideCard).toHaveBeenLastCalledWith(BRAND, 'invite-teammate', null);
  });

  it('hides for good with the ×', async () => {
    render('admin');
    await moveTo('/dashboard/prompts');
    const cross = document.body.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]');
    await act(async () => cross?.click());
    expect(hideCard).toHaveBeenLastCalledWith(BRAND, 'invite-teammate', null);
  });

  it('is asked for once per session and brand', async () => {
    render('admin');
    await moveTo('/dashboard/prompts');
    act(() => root.unmount());
    root = createRoot(container);
    render('admin');
    await moveTo('/dashboard/citations');
    expect(readInviteNudge).toHaveBeenCalledTimes(1);
  });

  it('never asks for Analysts, the demo brand or a read-only workspace', async () => {
    render('analyst');
    await moveTo('/dashboard/prompts', 'analyst');
    state.isDemo = true;
    await moveTo('/dashboard/citations');
    state.isDemo = false;
    state.isLocked = true;
    await moveTo('/dashboard/content');
    expect(readInviteNudge).not.toHaveBeenCalled();
  });
});
