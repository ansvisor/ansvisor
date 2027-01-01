import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import type { PlanOffer } from '@/lib/plan-offer';
import { OfferPlans } from './offer-plans';

/** The plans a handed-over account sees: those offered, at their price, and no other. */

const deal = {
  name: 'Example 2,500',
  monthlyUsd: 1992,
  yearlyUsd: 19920,
  prompts: 2500,
  brands: 1,
  platforms: ['chatgpt-web'],
};
let host: HTMLElement;
let root: Root;
const render = (offer: PlanOffer, preview = false, simulation = false) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en}>
        <MenuAccessProvider hidden={[]} canManageMenus={false} simulation={simulation}>
          <OfferPlans offer={offer} preview={preview} />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    ),
  );
const press = (selector: string) =>
  act(async () => host.querySelector<HTMLElement>(selector)!.click());

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('shows only what is offered, a month or a year', async () => {
  await render({ plans: [], deal, startTracking: true });
  expect(host.querySelectorAll('[data-offer]')).toHaveLength(1);
  expect(host.textContent).toContain('$1,992');
  expect(host.textContent).not.toMatch(/Starter|Growth/);
  await press('[data-period=year]');
  expect(host.textContent).toContain('$19,920');
  expect(host.textContent).toContain('You save $3,984.');
});

it('says the deal’s simulated prompts, and nothing when it has none', async () => {
  await render({ plans: [], deal: { ...deal, simulatedPrompts: 40 }, startTracking: true });
  expect(host.textContent).toContain('40 simulated prompts a month');
  for (const simulatedPrompts of [0, undefined]) {
    await render({ plans: [], deal: { ...deal, simulatedPrompts }, startTracking: true });
    expect(host.textContent).not.toContain('simulated');
  }
});

it('says what an offered plan simulates a month, only with the simulation on', async () => {
  const offer: PlanOffer = { plans: ['starter', 'growth'], deal: null, startTracking: true };
  await render(offer, false, true);
  expect(host.querySelector('[data-offer=starter]')!.textContent).toContain('10 simulated prompts');
  expect(host.querySelector('[data-offer=growth]')!.textContent).toContain('50 simulated prompts');
  await render(offer);
  expect(host.textContent).not.toContain('simulated');
});

it('shows no price with nothing offered, only the way to us', async () => {
  await render({ plans: [], deal: null, startTracking: true });
  expect(host.textContent).not.toContain('$');
  expect(host.querySelector('[data-action="offer.contact"]')).not.toBeNull();
});

it('asks for the plan by name and period, never a price, and says why it failed', async () => {
  const send = vi.fn(async (..._: [string, RequestInit]) =>
    Response.json({ code: 'subscription_exists' }, { status: 409 }),
  );
  vi.stubGlobal('fetch', send);
  await render({ plans: [], deal: { ...deal, monthlyUsd: null }, startTracking: true });
  await press('[data-action="offer.start"]');
  expect(send.mock.calls[0][0]).toBe('/api/stripe/offer');
  expect(JSON.parse(String(send.mock.calls[0][1].body))).toEqual({
    choice: 'deal',
    interval: 'year',
  });
  expect(host.querySelector('[role=alert]')?.textContent).toBe(en.handOver.offer.exists);
});

it('buys nothing from the staff’s preview', async () => {
  await render({ plans: ['growth'], deal: null, startTracking: true }, true);
  expect(host.querySelector<HTMLButtonElement>('[data-action="offer.start"]')!.disabled).toBe(true);
});
