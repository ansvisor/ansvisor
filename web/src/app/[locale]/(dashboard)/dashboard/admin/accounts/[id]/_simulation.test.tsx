import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import type { StaffSimulationState } from '@/lib/staff-simulation';

/** Whether an account made by hand pays or is free: staff say it here (00827). */

const save = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/staff-simulation', () => ({ saveSimulationAllowance: save }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock('../_usage', () => ({ useUsd: () => (n: number) => `$${n}` }));
vi.mock('@/lib/simulation/access', async (original) =>
  (await import('@/lib/simulation/without-early-access.test-util')).withoutEarlyAccess(original),
);
const { SimulationCard } = await import('./_simulation');

const CLOSED: StaffSimulationState = {
  byHand: true,
  kind: 'closed',
  open: false,
  limit: 0,
  own: null,
  planNumber: 0,
  deal: null,
  trial: null,
  dealWithout: false,
  used: 0,
  costUsd: 0,
  resetsAt: '2027-01-12T00:00:00Z',
  endsAt: null,
};
let container: HTMLDivElement;
let root: Root;
const render = (over: Partial<StaffSimulationState> = {}) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SimulationCard key={JSON.stringify(over)} accountId="o1" state={{ ...CLOSED, ...over }} />
      </NextIntlClientProvider>,
    ),
  );
const press = (name: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
  );
const type = (value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(field(), value);
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const field = () => container.querySelector('input');
const text = () => container.textContent;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  save.mockResolvedValue({ ok: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it('has 5 to try until staff say it is free or paying, or close it', async () => {
  const trying = { kind: 'try', open: true, limit: 5, used: 2, resetsAt: null } as const;
  await render(trying);
  expect(text()).toContain('2 of 5 used · doesn’t start again');
  expect(text()).toContain('5 prompts in all, once');
  expect(field()).toBeNull();
  await press('Closed');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 0, false);
  await press('5 to try');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', null, false);
});

it('is opened from closed as free or paying', async () => {
  await render({ own: 0, limit: 0 });
  expect(text()).toContain('Closed: Customer Simulation');
  expect(field()).toBeNull();
  await press('Free: 14 days');
  expect(field()!.value).toBe('10');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 10, true);
  await press('Paying');
  // No plan's number to leave it to.
  await press('Save');
  expect(toastError).toHaveBeenCalled();
  expect(save).toHaveBeenCalledTimes(1);
});

it('shows when the free days end, or ended, and can close it', async () => {
  const free = {
    kind: 'free',
    open: true,
    limit: 10,
    own: 10,
    used: 4,
    resetsAt: null,
    endsAt: '2027-01-24T09:00:00Z',
  } as const;
  await render(free);
  expect(text()).toMatch(/open until .*2027/);
  expect(text()).toContain('4 of 10 used · doesn’t start again');
  await press('Closed');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 0, false);
  await render({ ...free, open: false });
  expect(text()).toContain('Free days ended on');
});

it('has the paid deal’s number until staff set another, and can give it back', async () => {
  const byDeal = { deal: 200, kind: 'plan', open: true, limit: 200, used: 3 } as const;
  await render(byDeal);
  expect(text()).toContain('3 of 200 used this month');
  expect(text()).toContain('The number of the paid deal.');
  expect(text()).not.toContain('5 to try');
  expect(field()).toBeNull();
  await press('Paying');
  await type('300');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 300, false);
  await render({ ...byDeal, limit: 300, own: 300 });
  expect(field()!.value).toBe('300');
  await press('Deal: 200 a month');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', null, false);
});

it('says a deal that leaves it out, and one that says no number', async () => {
  await render({ deal: 0 });
  expect(text()).toContain('doesn’t include Customer Simulation');
  expect(text()).toContain('Deal: not included');
  const unsaid = { kind: 'try', open: true, limit: 5, resetsAt: null, dealWithout: true } as const;
  await render(unsaid);
  expect(text()).toContain('doesn’t say how many prompts');
  await render({ ...unsaid, kind: 'plan', limit: 30, own: 30 });
  expect(text()).not.toContain('doesn’t say how many prompts');
});

it('has the trial rights’ number in place of the 5, until staff set another', async () => {
  const rights = {
    trial: 20,
    kind: 'try',
    open: true,
    limit: 20,
    used: 3,
    resetsAt: null,
  } as const;
  await render(rights);
  expect(text()).toContain('3 of 20 used');
  expect(text()).toContain('Trial rights: 20');
  expect(text()).not.toContain('5 to try');
  await press('Closed');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 0, false);
  await press('Trial rights: 20');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', null, false);
  await render({ ...rights, trial: 0, kind: 'closed', open: false, limit: 0 });
  expect(text()).toContain('Closed: Customer Simulation');
  expect(text()).toContain('Trial rights: 0');
});

it('has only the number on a plan, for the whole of a trial', async () => {
  await render({ byHand: false, kind: 'plan', open: true, limit: 50, planNumber: 50 });
  expect(text()).not.toContain('Free: 14 days');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', null, false);
  await render({
    byHand: false,
    kind: 'trial',
    open: true,
    limit: 10,
    planNumber: 10,
    resetsAt: null,
  });
  expect(text()).toContain('for the whole trial');
});

it('is closed in early access until a number is given, 10 to start with', async () => {
  await render({ byHand: false, kind: 'early', limit: 0, used: 0 });
  expect(text()).toContain('Early access: closed until you enter a number.');
  expect(text()).not.toContain('0 of 0');
  expect(field()!.value).toBe('10');
  await press('Save');
  expect(save).toHaveBeenLastCalledWith('o1', 10, false);
});
