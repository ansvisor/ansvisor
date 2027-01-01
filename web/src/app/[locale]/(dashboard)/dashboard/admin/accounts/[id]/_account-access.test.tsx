import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import { DEFAULT_ACCESS, type AccessLevel } from '@/lib/staff-account-access';

/** The simulated prompts of an account's trial, on the card only with the simulation on. */

const save = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/staff-account-access', () => ({ saveAccountAccess: save }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const { AccountAccessCard } = await import('./_account-access');

let container: HTMLDivElement;
let root: Root;
const render = (simulation: boolean, level: AccessLevel = 'trial') =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MenuAccessProvider hidden={[]} canManageMenus={false} simulation={simulation}>
          <AccountAccessCard
            accountId="o1"
            access={{ ...DEFAULT_ACCESS, level, opened: null, until: null, ended: false }}
          />
        </MenuAccessProvider>
      </NextIntlClientProvider>,
    ),
  );
const press = (selector: string) =>
  act(async () => container.querySelector<HTMLElement>(selector)!.click());
const saved = () => save.mock.lastCall![1].rights;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  save.mockResolvedValue({ ok: true });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('has the simulated prompts last, 20 to start with', async () => {
  await render(true);
  const fields = [...container.querySelectorAll<HTMLInputElement>('[id^=staff-right-]')];
  expect(fields.at(-1)!.id).toBe('staff-right-simulatedPrompts');
  expect(fields.at(-1)!.value).toBe('20');
  await press('[data-action="staff-account.save-access"]');
  expect(saved().simulatedPrompts).toBe(20);
});

it('saves without them while the simulation is off', async () => {
  await render(false);
  expect(container.querySelector('#staff-right-simulatedPrompts')).toBeNull();
  await press('[data-access=full]');
  expect(container.textContent).not.toContain('simulated');
  await press('[data-action="staff-account.save-access"]');
  expect(saved()).not.toHaveProperty('simulatedPrompts');
  expect(saved().chatQuestions).toBe(20);
});

it('says what is left of them once everything opens, only from a trial', async () => {
  await render(true);
  await press('[data-access=full]');
  expect(container.textContent).toContain('The account then has 5 to try, once.');
  await act(async () => root.unmount());
  root = createRoot(container);
  await render(true, 'read_only');
  await press('[data-access=full]');
  expect(container.textContent).not.toContain('to try, once');
});
