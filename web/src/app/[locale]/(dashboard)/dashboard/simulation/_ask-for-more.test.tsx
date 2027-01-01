import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

const { ask } = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('@/lib/actions/purchase-requests', () => ({ requestSimulationQuestions: ask }));
const { AskForMore } = await import('./_ask-for-more');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root;
const openUpgrade = vi.fn();
const show = (isLocked = false) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider value={{ isLocked, openUpgrade } as never}>
          <AskForMore brandId="b1" />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    ),
  );
const text = () => document.body.textContent;
const press = (name: string) =>
  act(async () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
  );
const type = (selector: string, value: string) =>
  act(async () => {
    const field = document.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  vi.resetAllMocks();
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

it('sends how many a year, and says where the answer goes', async () => {
  ask.mockResolvedValue({ ok: true, email: 'ana@shop.test' });
  await show();
  await press('Contact us');
  await type('input', '6000');
  await press('A year');
  await type('textarea', 'From March');
  await press('Send');
  expect(ask).toHaveBeenCalledWith('b1', { amount: 6000, period: 'year', note: 'From March' });
  expect(text()).toContain("We'll write back to ana@shop.test.");
});

it('sends nothing without a whole number, and keeps what was typed when refused', async () => {
  await show();
  await press('Contact us');
  await press('Send');
  expect(ask).not.toHaveBeenCalled();
  expect(text()).toContain('Enter a whole number from 1 to 1,000,000.');
  ask.mockResolvedValue({ ok: false, failure: 'too_many' });
  await type('input', '500');
  await press('Send');
  expect(ask).toHaveBeenCalledWith('b1', { amount: 500, period: 'month', note: '' });
  expect(text()).toContain("You've sent several requests today.");
  expect(document.querySelector('input')!.value).toBe('500');
});

it('opens the upgrade dialog on a read-only workspace', async () => {
  await show(true);
  await press('Contact us');
  expect(openUpgrade).toHaveBeenCalled();
  expect(document.querySelector('input')).toBeNull();
});
