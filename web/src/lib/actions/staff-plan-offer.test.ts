// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

/** The plans a handed-over account may buy: staff only, checked, and logged. */

const user = vi.hoisted(() => ({ email: 'staff@example.com', staff: true }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/chat/staff', () => ({ isChatStaff: () => user.staff }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}));
const db = vi.hoisted(() => ({ row: null as object | null, update: vi.fn(), insert: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row, error: null }) }) }),
      update: (values: unknown) => ({
        eq: async () => {
          db.update(values);
          return { error: null };
        },
      }),
      insert: async (values: unknown) => {
        db.insert(values);
        return { error: null };
      },
    }),
  },
}));

const { savePlanOffer } = await import('./staff-plan-offer');
const ORG = '11111111-1111-4111-8111-111111111111';
const offer = { plans: ['growth'], deal: null, startTracking: true };

beforeEach(() => {
  vi.clearAllMocks();
  user.staff = true;
  db.row = { id: ORG, plan_overrides: { handOver: { access: 'trial' }, maxPrompts: 50 } };
});

it('saves the offer beside the account’s other settings, and logs it', async () => {
  await expect(savePlanOffer(ORG, offer)).resolves.toEqual({ ok: true });
  expect(db.update).toHaveBeenCalledWith({
    plan_overrides: { handOver: { access: 'trial' }, maxPrompts: 50, offer },
  });
  expect(db.insert).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'plan_offer_changed', staff_email: 'staff@example.com' }),
  );
});

it('refuses a wrong offer, and an account that buys as everyone does', async () => {
  await expect(savePlanOffer(ORG, { ...offer, plans: ['enterprise'] })).resolves.toEqual({
    ok: false,
    reason: 'invalid',
  });
  db.row = { id: ORG, plan_overrides: null };
  await expect(savePlanOffer(ORG, offer)).resolves.toEqual({ ok: false, reason: 'not_found' });
  expect(db.update).not.toHaveBeenCalled();
});

it('tells anyone else nothing is there', async () => {
  user.staff = false;
  await expect(savePlanOffer(ORG, offer)).rejects.toThrow('Not found');
  expect(db.update).not.toHaveBeenCalled();
});
