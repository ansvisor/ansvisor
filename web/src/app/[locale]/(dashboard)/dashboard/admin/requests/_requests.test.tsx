import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { StaffRequest } from '@/lib/staff-purchase-requests';

const { setDone, setRecipient, refresh, give, toast } = vi.hoisted(() => ({
  give: vi.fn(),
  toast: { success: vi.fn(), warning: vi.fn() },
  setDone: vi.fn(),
  setRecipient: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/actions/staff-purchase-requests', () => ({
  giveSimulationAccess: give,
  setPurchaseRequestDone: setDone,
  setRequestRecipient: setRecipient,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ refresh }),
}));
const { RequestsView } = await import('./_requests');
const { MenuAccessProvider } = await import('@/components/providers/menu-access-provider');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const request = (over: object = {}) =>
  ({
    person: { name: 'Ana Roe', role: 'manager' },
    plan: { id: 'growth', contract: null, trial: false },
    id: 'r1',
    account: { id: 'o1', name: 'Shop Group' },
    brand: 'Our Shop',
    email: 'ana@shop.test',
    kind: 'simulation_questions',
    amount: 1500,
    period: 'month',
    note: 'From March',
    createdAt: '2026-12-31T10:00:00Z',
    emailed: true,
    doneAt: null,
    doneBy: null,
    ...over,
  }) as StaffRequest;
let container: HTMLDivElement;
let root: Root;
const show = (
  requests: StaffRequest[],
  recipients = ['support@ansvisor.com'],
  done = false,
  waiting = 0,
  simulation = true,
) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MenuAccessProvider hidden={[]} canManageMenus={false} simulation={simulation}>
          <RequestsView done={done} requests={requests} recipients={recipients} waiting={waiting} />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    ),
  );
const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
const press = (name: string) => act(async () => button(name)!.click());

beforeEach(() => {
  vi.resetAllMocks();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('says which account, brand and person want how many, and marks it done', async () => {
  setDone.mockResolvedValue({ ok: true });
  await show([request()]);
  for (const text of ['Shop Group', 'Our Shop', 'From March'])
    expect(container.textContent).toContain(text);
  expect(container.textContent).toContain('Wants 1,500 simulation questions a month');
  expect(container.textContent).not.toContain('no e-mail went out');
  expect(container.querySelector('a[href="/dashboard/admin/accounts/o1"]')).not.toBeNull();
  expect(container.querySelector('a[href="mailto:ana@shop.test"]')).not.toBeNull();
  await press('Mark done');
  expect(setDone).toHaveBeenCalledWith('r1', true);
  expect(refresh).toHaveBeenCalled();
});

it('opens the simulation for who asked to try it, and says when the e-mail may not have gone', async () => {
  const wish = { kind: 'simulation_access', amount: undefined, period: undefined, note: null };
  give.mockResolvedValue({ ok: true, mailed: true });
  await show([request(wish)], undefined, false, 2);
  expect(container.textContent).toContain('Wants to try Customer Simulation');
  expect(container.textContent).toContain('Ana Roe, Manager');
  expect(container.textContent).toContain('Growth plan');
  expect(container.querySelector('[data-slot="staff-requests-waiting"]')?.textContent).toBe(
    '2 waiting',
  );
  await press('Give access');
  expect(give).toHaveBeenCalledWith('r1');
  expect(toast.success).toHaveBeenCalled();
  give.mockResolvedValue({ ok: true, mailed: false });
  await press('Give access');
  expect(toast.warning.mock.calls[0][0]).toContain('Write to ana@shop.test yourself');
  // Ads is opened by hand: only done or not.
  await show([request({ ...wish, kind: 'ads_access' })]);
  expect(container.textContent).toContain('Wants to try Ads');
  expect(button('Give access')).toBeUndefined();
  // Nobody can simulate yet: no access to give.
  await show([request(wish)], undefined, false, 1, false);
  expect(button('Give access')).toBeUndefined();
  expect(container.textContent).toContain('once simulations are switched on');
});

it('says when no e-mail went out, and who dealt with one', async () => {
  await show([request({ emailed: false, brand: null })]);
  expect(container.textContent).toContain('no e-mail went out');
  await show([request({ doneAt: '2026-12-31', doneBy: 'a@ansvisor.com' })], undefined, true);
  expect(container.textContent).toContain('done by a@ansvisor.com');
  expect(button('Reopen')).toBeDefined();
});

it('adds and takes away an address, and never the last', async () => {
  await show([]);
  expect(container.textContent).toContain('No open requests.');
  expect(button('Remove support@ansvisor.com')).toBeUndefined();
  setRecipient.mockResolvedValue({ ok: false, reason: 'address' });
  const input = container.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'a@b.c');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press('Add');
  expect(setRecipient).toHaveBeenCalledWith('a@b.c', true);
  expect(container.textContent).toContain('Use an address ending in @ansvisor.com or @empler.ai.');
  setRecipient.mockResolvedValue({ ok: true });
  await show([], ['support@ansvisor.com', 'x@empler.ai']);
  await press('Remove x@empler.ai');
  expect(setRecipient).toHaveBeenLastCalledWith('x@empler.ai', false);
});
