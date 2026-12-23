// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** mayDoAdminWork (00670, #3649): members and billing are an Admin's, or a custom role's that holds them. */

const db = vi.hoisted(() => ({
  customRoleId: 'r1' as string | null,
  customRole: { base_role: 'manager', permissions: ['view', 'billing'] } as Record<
    string,
    unknown
  > | null,
  reads: 0,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      db.reads += 1;
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: table === 'profiles' ? { custom_role_id: db.customRoleId } : db.customRole,
          error: null,
        }),
      };
      return chain;
    },
  },
}));

const { mayDoAdminWork } = await import('./custom-role-permissions');

beforeEach(() => {
  db.customRoleId = 'r1';
  db.customRole = { base_role: 'manager', permissions: ['view', 'billing'] };
  db.reads = 0;
});

describe('mayDoAdminWork', () => {
  it('lets an Admin, reading nothing', async () => {
    expect(await mayDoAdminWork('u1', 'o1', 'admin', 'billing')).toBe(true);
    expect(db.reads).toBe(0);
  });

  it('lets a Manager whose custom role holds it, and only that one', async () => {
    expect(await mayDoAdminWork('u1', 'o1', 'manager', 'billing')).toBe(true);
    expect(await mayDoAdminWork('u1', 'o1', 'manager', 'members')).toBe(false);
  });

  it('refuses a Manager without a custom role, or with a gone one', async () => {
    db.customRoleId = null;
    expect(await mayDoAdminWork('u1', 'o1', 'manager', 'billing')).toBe(false);
    db.customRoleId = 'r1';
    db.customRole = null;
    expect(await mayDoAdminWork('u1', 'o1', 'manager', 'billing')).toBe(false);
  });

  it('refuses an Analyst, a partner and anyone outside a workspace, reading nothing', async () => {
    expect(await mayDoAdminWork('u1', 'o1', 'analyst', 'billing')).toBe(false);
    expect(await mayDoAdminWork('u1', 'o1', 'agency_partner', 'billing')).toBe(false);
    expect(await mayDoAdminWork('u1', null, 'manager', 'billing')).toBe(false);
    expect(db.reads).toBe(0);
  });
});
