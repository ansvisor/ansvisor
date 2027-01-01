// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, from, recipients } = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  recipients: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'tr' }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));
vi.mock('@/lib/staff-accounts', () => ({ isUuid: (id: string) => id === 'r1' }));
vi.mock('@/lib/staff-purchase-requests', () => ({ readRequestRecipients: recipients }));
const { setPurchaseRequestDone, setRequestRecipient } = await import('./staff-purchase-requests');

const eq = vi.fn();
const update = vi.fn();
const upsert = vi.fn();
const signIn = (email: string) =>
  getUser.mockResolvedValue({ data: { user: { email, email_confirmed_at: '2026-01-01' } } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.com');
  signIn('staff@ansvisor.com');
  eq.mockResolvedValue({ error: null });
  update.mockReturnValue({ eq });
  upsert.mockResolvedValue({ error: null });
  from.mockReturnValue({ update, upsert });
  recipients.mockResolvedValue(['support@ansvisor.com']);
});

it('is not there for anyone but staff', async () => {
  signIn('ana@shop.test');
  await expect(setPurchaseRequestDone('r1', true)).rejects.toThrow('Not found');
  await expect(setRequestRecipient('x@empler.ai', true)).rejects.toThrow('Not found');
  expect(from).not.toHaveBeenCalled();
});

it('marks a request done by whom, and opens it again', async () => {
  expect(await setPurchaseRequestDone('r1', true)).toEqual({ ok: true });
  expect(update).toHaveBeenCalledWith({
    done_at: expect.any(String),
    done_by: 'staff@ansvisor.com',
  });
  expect(eq).toHaveBeenCalledWith('id', 'r1');
  await setPurchaseRequestDone('r1', false);
  expect(update).toHaveBeenLastCalledWith({ done_at: null, done_by: null });
  expect(await setPurchaseRequestDone('nonsense', true)).toEqual({ ok: false });
});

describe('setRequestRecipient', () => {
  it('adds one next to those there, in the language of who did', async () => {
    expect(await setRequestRecipient(' X@Empler.ai ', true)).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        recipients: ['support@ansvisor.com', 'x@empler.ai'],
        locale: 'tr',
      }),
    );
  });

  it.each([
    ['another domain', 'x@gmail.com', true, 'address'],
    ['taking the last away', 'support@ansvisor.com', false, 'last'],
  ])('refuses %s', async (_, address, on, reason) => {
    expect(await setRequestRecipient(address, on)).toEqual({ ok: false, reason });
    expect(upsert).not.toHaveBeenCalled();
  });
});
