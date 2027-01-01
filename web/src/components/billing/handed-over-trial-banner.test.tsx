import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';

/** The band over a handed-over account's trial. */

const path = vi.hoisted(() => ({ now: '/dashboard/overview' }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => path.now,
}));
const plan = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/components/providers/plan-provider', () => ({ usePlanContext: () => plan.value }));
const rights = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/trial-rights', () => ({ getMyTrialRights: rights }));
const toasts = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

const { useBrandStore } = await import('@/stores/use-brand-store');
const { HandedOverTrialBanner } = await import('./handed-over-trial-banner');

const deal = { plans: ['growth'], deal: null, startTracking: true };
const have = (used: number) => ({
  rights: [
    { key: 'tracked', used, limit: 50 },
    { key: 'addedPrompts', used, limit: 50 },
  ],
  dailyClosed: true,
});
let host: HTMLElement;
let root: Root;
const render = () =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en}>
        <HandedOverTrialBanner />
      </NextIntlClientProvider>,
    ),
  );
const band = () => host.querySelector('[data-slot=handed-over-trial]');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
  path.now = '/dashboard/overview';
  plan.value = {
    handOver: { access: 'trial', until: '2027-01-19T09:00:00Z' },
    subscriptionActive: true,
    offer: deal,
    boughtOffer: null,
  };
  rights.mockResolvedValue(have(0));
  useBrandStore.setState({ loaded: true });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

it('says the days left and leads to the plan', async () => {
  await render();
  expect(band()?.textContent).toContain('14 days left.');
  expect(band()?.querySelector('[data-action="trial.see-plan"]')?.getAttribute('href')).toBe(
    '/dashboard/settings/billing',
  );
  expect(band()?.textContent).not.toContain(en.handOver.trial.daily);
});

it('leads to us with no plan offered, and says in Action Center what comes later', async () => {
  plan.value.offer = { ...deal, plans: [] };
  path.now = '/dashboard/action-center/today';
  await render();
  expect(band()?.querySelector('[data-action="trial.see-plan"]')).toBeNull();
  expect(band()?.querySelector('[data-action="offer.contact"]')).not.toBeNull();
  expect(band()?.textContent).toContain(en.handOver.trial.daily);
});

it('says how many are left once something pressed used one, and nothing otherwise', async () => {
  await render();
  const press = async () => {
    await act(async () => document.body.click());
    await act(async () => vi.advanceTimersByTimeAsync(11_000));
  };
  await press();
  expect(rights).toHaveBeenCalledTimes(2);
  expect(toasts.info).not.toHaveBeenCalled();
  rights.mockResolvedValue(have(1));
  await press();
  expect(toasts.info).toHaveBeenCalledTimes(1);
  expect(toasts.info).toHaveBeenCalledWith('Prompts added: 49 left');
});

it('is only for a trial that runs', async () => {
  plan.value.subscriptionActive = false;
  await render();
  expect(band()).toBeNull();
  expect(rights).not.toHaveBeenCalled();
});

it('says once that the plan started, back from paying', async () => {
  window.history.replaceState(null, '', '/dashboard/overview?plan_started=1&x=2');
  plan.value = { ...plan.value, handOver: null, boughtOffer: { name: 'Example' } };
  await render();
  expect(toasts.success).toHaveBeenCalledTimes(1);
  expect(window.location.search).toBe('?x=2');
});
