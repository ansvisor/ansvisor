// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUser, from, recipients, allow, mail } = vi.hoisted(() => ({
  allow: vi.fn(),
  mail: vi.fn(),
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
vi.mock('./staff-simulation', () => ({ saveSimulationAllowance: allow }));
vi.mock('@/lib/access-opened-email', () => ({ askAccessOpenedEmail: mail }));
const { giveSimulationAccess, setPurchaseRequestDone, setRequestRecipient } =
  await import('./staff-purchase-requests');

const eq = vi.fn();
const update = vi.fn();
const upsert = vi.fn();
const signIn = (email: string) =>
  getUser.mockResolvedValue({ data: { user: { email, email_confirmed_at: '2026-01-01' } } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.com');
  vi.stubEnv('SIMULATION_ENABLED', 'true');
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
  await expect(giveSimulationAccess('r1')).rejects.toThrow('Not found');
  expect(from).not.toHaveBeenCalled();
});

describe('giveSimulationAccess', () => {
  const growth = { id: 'o1', plan: 'growth', subscription_status: 'active', plan_overrides: null };
  const asks = (org: object, kind = 'simulation_access') => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { kind, organizations: { contract_plan: null, simulation_allowances: null, ...org } },
      error: null,
    });
    from.mockReturnValue({
      update,
      select: () => ({ eq: () => ({ maybeSingle }) }),
    });
  };
  beforeEach(() => {
    allow.mockResolvedValue({ ok: true });
    mail.mockResolvedValue(true);
  });

  it('gives 10 prompts, for some days to an account made by hand, and tells who asked', async () => {
    asks(growth);
    expect(await giveSimulationAccess('r1')).toEqual({ ok: true, mailed: true });
    expect(allow).toHaveBeenCalledWith('o1', 10, false);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ done_by: 'staff@ansvisor.com' }));
    expect(mail).toHaveBeenCalledWith('r1');
    asks({ ...growth, plan: 'enterprise' });
    mail.mockResolvedValue(false);
    expect(await giveSimulationAccess('r1')).toEqual({ ok: true, mailed: false });
    expect(allow).toHaveBeenLastCalledWith('o1', 10, true);
  });

  it('keeps the number of one already open', async () => {
    asks({ ...growth, simulation_allowances: { monthly_prompts: 40, free_from: null } });
    expect(await giveSimulationAccess('r1')).toEqual({ ok: true, mailed: true });
    expect(allow).not.toHaveBeenCalled();
  });

  it('gives nothing for another kind of request, and tells nobody when it was not saved', async () => {
    asks(growth, 'ads_access');
    expect(await giveSimulationAccess('r1')).toEqual({ ok: false });
    asks(growth);
    allow.mockResolvedValue({ ok: false });
    expect(await giveSimulationAccess('r1')).toEqual({ ok: false });
    expect(update).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
  });

  it('gives nothing and writes to nobody while simulations are off', async () => {
    vi.stubEnv('SIMULATION_ENABLED', '');
    expect(await giveSimulationAccess('r1')).toEqual({ ok: false });
  });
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
