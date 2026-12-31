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
const { SimulationCard } = await import('./_simulation');

const CLOSED: StaffSimulationState = {
  byHand: true,
  kind: 'closed',
  open: false,
  limit: 0,
  own: null,
  planNumber: 0,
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
  await render({ own: 0 });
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
