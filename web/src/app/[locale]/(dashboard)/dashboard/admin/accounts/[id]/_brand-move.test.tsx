import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../messages/en.json';

/**
 * Handing a brand over from the staff's account page (00830): to a new or an
 * existing account, only with the brand's name typed; then the invitation of
 * the account's first person.
 */

const actions = vi.hoisted(() => ({
  findAccountToMoveTo: vi.fn(),
  inviteAccountAdmin: vi.fn(),
  moveBrand: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/lib/actions/staff-brand-move', () => actions);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: actions.push }) }));

const { BrandMoveDialog, InviteAdminCard } = await import('./_brand-move');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const BRAND = { id: 'b1', name: 'Northwind' };
let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();

const render = (node: React.ReactNode) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    ),
  );
const get = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const press = (element: HTMLElement) => act(async () => element.click());
const confirmButton = () => get<HTMLButtonElement>('[data-action="staff-brand.move-confirm"]');

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

describe('BrandMoveDialog', () => {
  it('moves to a new account once the brand is named, and opens that account', async () => {
    actions.moveBrand.mockResolvedValue({ ok: true, organizationId: OTHER, returned: false });
    render(<BrandMoveDialog accountId={ORG} brand={BRAND} onClose={onClose} />);
    expect(confirmButton().disabled).toBe(true);
    type(get('#staff-move-confirm'), 'Northwind');
    expect(confirmButton().disabled).toBe(false);
    await press(confirmButton());
    expect(actions.moveBrand).toHaveBeenCalledWith(
      ORG,
      'b1',
      { kind: 'new', name: 'Northwind' },
      'Northwind',
    );
    expect(actions.push).toHaveBeenCalledWith(`/dashboard/admin/accounts/${OTHER}`);
    expect(onClose).toHaveBeenCalled();
  });

  it('needs an account that was found when it goes to an existing one', async () => {
    actions.findAccountToMoveTo.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: OTHER,
      name: 'Customer Inc',
      ownerEmail: null,
    });
    actions.moveBrand.mockResolvedValue({ ok: false, reason: 'busy_tracking' });
    render(<BrandMoveDialog accountId={ORG} brand={BRAND} onClose={onClose} />);
    await press(get('[data-target="existing"]'));
    type(get('#staff-move-confirm'), 'Northwind');
    type(get('#staff-move-find'), 'cust');
    const find = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Find')!;
    await press(find);
    expect(get('[role="alert"]').textContent).toContain('No single account matches');
    expect(confirmButton().disabled).toBe(true);
    await press(find);
    expect(get('[data-slot="staff-move-found"]').textContent).toContain('Customer Inc');
    await press(confirmButton());
    expect(actions.moveBrand.mock.calls[0][2]).toEqual({ kind: 'existing', organizationId: OTHER });
    expect(get('[role="alert"]').textContent).toContain('Tracking is running');
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('InviteAdminCard', () => {
  it('sends an invitation and shows the link to pass on', async () => {
    const inviteLink = 'https://app.example/invite/t';
    actions.inviteAccountAdmin.mockResolvedValue({ ok: true, emailSent: false, inviteLink });
    render(<InviteAdminCard accountId={ORG} empty />);
    const send = get<HTMLButtonElement>('[data-action="staff-invite-admin.send"]');
    expect(send.disabled).toBe(true);
    type(get('input[type="email"]'), 'person@customer.example');
    await press(send);
    expect(actions.inviteAccountAdmin).toHaveBeenCalledWith(ORG, 'person@customer.example');
    expect(get('[role="status"]').textContent).toContain('didn’t go out');
    expect(get<HTMLInputElement>('[role="status"] input').value).toBe(inviteLink);
  });
});
