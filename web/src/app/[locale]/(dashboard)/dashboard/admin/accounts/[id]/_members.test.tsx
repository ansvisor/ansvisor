import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AccountMember } from '@/lib/staff-members';
import messages from '../../../../../../../../messages/en.json';

/** The people in an account on its staff page (00837), and taking one out. */

const mocks = vi.hoisted(() => ({ remove: vi.fn(), cancel: vi.fn(), refresh: vi.fn() }));
vi.mock('@/lib/actions/staff-members', () => ({
  cancelAccountInvitation: mocks.cancel,
  removeAccountMember: mocks.remove,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const { MembersCard } = await import('./_members');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ADA: AccountMember = { id: 'u1', name: 'Ada', email: 'ada@customer.example', role: 'admin' };
const BO: AccountMember = { id: 'u2', name: null, email: 'bo@customer.example', role: 'analyst' };
let container: HTMLDivElement;
let root: Root;
const get = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const press = (selector: string) => act(async () => get(selector)!.click());
const render = (members: AccountMember[], companySignIn = false) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MembersCard
          accountId="org"
          accountName="Northwind"
          members={members}
          invitations={[{ id: 'i1', email: 'cy@customer.example', role: 'admin' }]}
          companySignIn={companySignIn}
        />
      </NextIntlClientProvider>,
    ),
  );
function type(value: string) {
  const input = get<HTMLInputElement>('#staff-member-confirm')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it('takes a person out only once their address is typed', async () => {
  mocks.remove.mockResolvedValue({ ok: true });
  render([ADA, BO]);
  await press('[data-member-id="u2"] [data-action="staff-member.remove"]');
  const confirm = '[data-action="staff-member.remove-confirm"]';
  expect(get('[data-note]')).toBeNull();
  expect(get<HTMLButtonElement>(confirm)!.disabled).toBe(true);
  type('bo@customer.example');
  await press(confirm);
  expect(mocks.remove).toHaveBeenCalledWith('org', 'u2', 'bo@customer.example');
  expect(mocks.refresh).toHaveBeenCalled();
  expect(get('[data-slot="staff-member-remove-dialog"]')).toBeNull();
});

it('warns about the last admin and company sign-in, and shows a refusal', async () => {
  mocks.remove.mockResolvedValue({ ok: false, reason: 'self' });
  render([ADA, BO], true);
  await press('[data-member-id="u1"] [data-action="staff-member.remove"]');
  expect(get('[data-note="last-admin"]')).not.toBeNull();
  expect(get('[data-note="company-sign-in"]')).not.toBeNull();
  type('ada@customer.example');
  await press('[data-action="staff-member.remove-confirm"]');
  expect(get('[role="alert"]')!.textContent).toContain('yourself');
});

it('lists an invitation nobody accepted, and cancels it', async () => {
  mocks.cancel.mockResolvedValue(true);
  render([ADA]);
  expect(get('[data-invitation-id="i1"]')!.textContent).toContain('cy@customer.example');
  await press('[data-action="staff-invitation.cancel"]');
  expect(mocks.cancel).toHaveBeenCalledWith('org', 'i1');
  expect(mocks.refresh).toHaveBeenCalled();
});
