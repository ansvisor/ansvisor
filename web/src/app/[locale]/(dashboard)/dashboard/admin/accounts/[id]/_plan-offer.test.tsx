import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import type { PlanDeal } from '@/lib/plan-offer';

/** The deal's simulated prompts a month: staff say them, 0 included, while simulation is on. */

const save = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/staff-plan-offer', () => ({ savePlanOffer: save }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));
const { PlanOfferCard } = await import('./_plan-offer');

const deal: PlanDeal = {
  name: 'Example 2,500',
  monthlyUsd: 1992,
  yearlyUsd: null,
  prompts: 2500,
  brands: 1,
  platforms: ['chatgpt-web'],
};
let container: HTMLDivElement;
let root: Root;
const render = (saved: PlanDeal, simulation = true) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <MenuAccessProvider hidden={[]} canManageMenus simulation={simulation}>
          <PlanOfferCard
            key={JSON.stringify([saved, simulation])}
            accountId="o1"
            offer={{ plans: [], deal: saved, startTracking: true }}
          />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    ),
  );
const field = () => container.querySelector<HTMLInputElement>('#staff-deal-simulatedPrompts');
const type = (value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(field(), value);
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (name: string) =>
  act(async () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
  );
const savedDeal = () => save.mock.lastCall![1].deal;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.resetAllMocks();
  save.mockResolvedValue({ ok: true });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('asks for the number, empty on a deal saved before, and takes 0', async () => {
  await render(deal);
  expect(field()!.value).toBe('');
  expect(container.querySelector('[data-slot=deal-without-simulated]')).not.toBeNull();
  await press('Save');
  expect(toastError).toHaveBeenLastCalledWith(messages.staffAccounts.offer.missingSimulated);
  await type('2.5');
  await press('Save');
  expect(toastError).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
  await type('0');
  await press('Save');
  expect(savedDeal()).toEqual({ ...deal, simulatedPrompts: 0 });
});

it('says nothing of it while simulation is off, and keeps what was saved', async () => {
  for (const own of [deal, { ...deal, simulatedPrompts: 40 }]) {
    await render(own, false);
    expect(field()).toBeNull();
    expect(container.textContent).not.toMatch(/simulat/i);
    await press('Save');
    expect(savedDeal()).toEqual(own);
  }
});
