import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { PlanProvider } from '@/components/providers/plan-provider';
import { RoleProvider, type TeamRole } from '@/components/providers/role-provider';
import type { PlanEnd } from '@/lib/billing/tracking-stopped';

/**
 * Once the plan or free trial ended, a data page shows "tracking stopped"
 * in place of its figures (the owner's mockup of 11 Dec 2026, case a): See
 * plans for an admin, the admin to ask for anyone else. Settings, Billing,
 * Help, a payment being retried and the demo brand open as they are.
 */

const state = vi.hoisted(() => ({
  path: '/dashboard/insights',
  upgrade: null as {
    isLocked: boolean;
    isDemo: boolean;
    reason: string;
    adminName: string | null;
    openUpgrade: () => void;
  } | null,
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeDialog: () => state.upgrade,
}));
vi.mock('@/i18n/navigation', () => ({ usePathname: () => state.path }));
vi.mock('@/stores/use-brand-store', () => {
  const store = {
    activeBrandId: 'b1',
    brands: [{ id: 'b1', name: 'Sample Coffee' }],
  };
  return {
    useBrandStore: (selector: (s: typeof store) => unknown) => selector(store),
  };
});

const { TrackingStoppedGate } = await import('./tracking-stopped');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

function render({
  role = 'admin',
  planEnd = { trial: false, at: null },
}: { role?: TeamRole; planEnd?: PlanEnd | null } = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PlanProvider planId="starter" subscriptionActive={false} planEnd={planEnd}>
          <RoleProvider role={role}>
            <TrackingStoppedGate>
              <p>Page figures</p>
            </TrackingStoppedGate>
          </RoleProvider>
        </PlanProvider>
      </NextIntlClientProvider>,
    );
  });
}

const card = () => container.querySelector('[data-slot="tracking-stopped"]');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  state.path = '/dashboard/insights';
  state.upgrade = { isLocked: true, isDemo: false, reason: 'ended', adminName: null, openUpgrade };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
});

describe('TrackingStoppedGate', () => {
  it('shows the card in place of the figures, under the page title, with See plans for an admin', () => {
    render({ planEnd: { trial: true, at: '2026-12-04T12:00:00Z' } });
    expect(container.textContent).not.toContain('Page figures');
    expect(container.querySelector('h1')?.textContent).toBe('Visibility');
    expect(container.textContent).toContain('Sample Coffee · tracking stopped');
    expect(card()?.querySelector('h2')?.textContent).toBe(
      'Your 7-day free trial ended on December 4, so tracking stopped',
    );
    expect(card()?.textContent).toContain(
      'Choose a plan to turn tracking back on. AI answers start coming in again the night you choose it.',
    );
    expect(card()?.textContent).toContain(
      'Everything you set up is still here: your brand, prompts, topics, competitors and settings.',
    );
    const seePlans = card()?.querySelector<HTMLButtonElement>(
      '[data-action="tracking-stopped.see-plans"]',
    );
    expect(seePlans?.textContent).toBe('See plans');
    act(() => seePlans!.click());
    expect(openUpgrade).toHaveBeenCalledTimes(1);
  });

  it('says the plan ended, without a day when it is not known', () => {
    render({ planEnd: { trial: false, at: null } });
    expect(card()?.querySelector('h2')?.textContent).toBe('Your plan ended, so tracking stopped');
    render({ planEnd: { trial: false, at: '2026-11-30T12:00:00Z' } });
    expect(card()?.querySelector('h2')?.textContent).toBe(
      'Your plan ended on November 30, so tracking stopped',
    );
  });

  it('names the admin to ask for anyone else, with no button', () => {
    state.upgrade = { ...state.upgrade!, adminName: 'Jane Owner' };
    render({ role: 'analyst' });
    expect(card()?.textContent).toContain(
      'To turn tracking back on, ask Jane Owner, your workspace admin, to choose a plan.',
    );
    expect(card()?.querySelector('button')).toBeNull();
    expect(card()?.textContent).not.toContain('Everything you set up');

    state.upgrade = { ...state.upgrade!, adminName: null };
    render({ role: 'manager' });
    expect(card()?.textContent).toContain(
      'To turn tracking back on, ask your workspace admin to choose a plan.',
    );
  });

  it.each([
    ['/dashboard/prompts', 'Prompts'],
    ['/dashboard/competitors', 'Competitors'],
    ['/dashboard/citations', 'Visibility'],
    ['/dashboard/action-center', 'Action Center'],
    ['/dashboard/content/library', 'Content'],
  ])('stands in for %s too', (path, title) => {
    state.path = path;
    render();
    expect(card()).not.toBeNull();
    expect(container.querySelector('h1')?.textContent).toBe(title);
  });

  it.each(['/dashboard/settings', '/dashboard/settings/billing', '/dashboard/help'])(
    'opens %s as it is',
    (path) => {
      state.path = path;
      render();
      expect(card()).toBeNull();
      expect(container.textContent).toBe('Page figures');
    },
  );

  it('opens the page as it is while a payment is retried, on the demo brand or with a plan on', () => {
    state.upgrade = { ...state.upgrade!, reason: 'payment_failed' };
    render();
    expect(container.textContent).toBe('Page figures');

    state.upgrade = { ...state.upgrade!, reason: 'demo', isDemo: true };
    render();
    expect(container.textContent).toBe('Page figures');

    state.upgrade = { ...state.upgrade!, reason: 'ended', isDemo: true };
    render();
    expect(container.textContent).toBe('Page figures');

    state.upgrade = null;
    render();
    expect(container.textContent).toBe('Page figures');
  });
});
