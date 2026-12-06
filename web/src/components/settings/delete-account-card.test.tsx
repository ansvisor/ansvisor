import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Settings › Account › Delete account: it says what goes, stays off for the
 * last Admin, and deletes only once the account's e-mail is typed.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const account = vi.hoisted(() => ({
  getAccountDeletionKind: vi.fn(),
  deleteMyAccount: vi.fn(),
}));
vi.mock('@/lib/actions/account', () => account);
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { signOut: async () => ({}) } }),
}));

const { DeleteAccountCard } = await import('./delete-account-card');
const en = messages.settings.deleteAccount;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

async function show() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DeleteAccountCard email="me@example.com" />
      </NextIntlClientProvider>,
    );
  });
}

const deleteButton = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === en.button)!;

describe('DeleteAccountCard', () => {
  it('tells the only person their workspace goes too', async () => {
    account.getAccountDeletionKind.mockResolvedValue('alone');
    await show();
    expect(container.textContent).toContain(en.aloneNote);
    expect(deleteButton().disabled).toBe(false);
  });

  it('stays off for the last Admin, and says what to do first', async () => {
    account.getAccountDeletionKind.mockResolvedValue('last_admin');
    await show();
    expect(container.textContent).toContain(en.lastAdminNote);
    expect(deleteButton().disabled).toBe(true);
  });

  it('deletes only once the account’s e-mail is typed', async () => {
    account.getAccountDeletionKind.mockResolvedValue('leave');
    account.deleteMyAccount.mockResolvedValue({ code: 'failed', error: 'x' });
    await show();
    await act(async () => deleteButton().click());

    const confirm = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === en.confirmButton)!;
    expect(confirm().disabled).toBe(true);

    const input = document.getElementById('delete-account-email') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, 'ME@example.com');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(confirm().disabled).toBe(false);

    await act(async () => confirm().click());
    expect(account.deleteMyAccount).toHaveBeenCalledWith('ME@example.com');
    expect(document.body.textContent).toContain(en.failed);
  });
});
