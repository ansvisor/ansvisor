// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Settings › Brands' list, read as the brands page read it: the brands the
 * person sees, the plan's room counted on every brand of the organization
 * (never the demo brand), Add brand for admins and managers.
 */

const profile = vi.hoisted(() => ({ organization_id: 'org-1', role: 'admin' }));
const brands = vi.hoisted(() => ({
  list: [] as { id: string; isDemo?: boolean; demoHiddenAt?: string | null }[],
  /** The organization's brands the plan counts (org_brand_count); by default the listed ones. */
  counted: null as number | null,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ single: async () => ({ data: profile }) }) }),
    rpc: async () => ({
      data: brands.counted ?? brands.list.filter((b) => !b.isDemo).length,
      error: null,
    }),
  }),
}));
vi.mock('@/lib/actions/brand', () => ({ getBrands: async () => brands.list }));
const prompts = vi.hoisted(() => ({ counts: {} as Record<string, number | Error> }));
vi.mock('@/lib/actions/prompt', () => ({
  getTrackedPromptCount: async (id: string) => {
    const count = prompts.counts[id] ?? 0;
    if (count instanceof Error) throw count;
    return count;
  },
}));
const plan = vi.hoisted(() => ({ id: 'starter', max: 2 }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => ({ id: plan.id, limits: { maxBrands: plan.max } }),
}));
const cloud = vi.hoisted(() => ({ on: false }));
vi.mock('@/config/plans', () => ({
  getPlan: () => ({ id: 'free', limits: { maxBrands: 1 } }),
  isCloud: () => cloud.on,
}));

const { loadBrandsSection } = await import('./_load-brands');

beforeEach(() => {
  profile.role = 'admin';
  brands.list = [];
  brands.counted = null;
  prompts.counts = {};
  plan.id = 'starter';
  plan.max = 2;
  cloud.on = false;
});

describe('Settings › Brands, read on the server', () => {
  it.each([
    ['admin', true],
    ['manager', true],
    ['analyst', false],
    ['agency_partner', false],
  ])('lets an %s add brands: %s', async (role, canManage) => {
    profile.role = role;
    expect((await loadBrandsSection()).canManage).toBe(canManage);
  });

  it("has room below the plan's limit, and none at it", async () => {
    brands.list = [{ id: 'b1' }];
    expect(await loadBrandsSection()).toMatchObject({
      counted: 1,
      maxBrands: 2,
      canAddBrand: true,
      needsUpgrade: false,
    });
    brands.list = [{ id: 'b1' }, { id: 'b2' }];
    expect(await loadBrandsSection()).toMatchObject({ canAddBrand: false, needsUpgrade: false });
    cloud.on = true;
    expect(await loadBrandsSection()).toMatchObject({ canAddBrand: false, needsUpgrade: true });
  });

  it('has room on a plan with no limit', async () => {
    plan.max = -1;
    brands.list = [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }];
    expect(await loadBrandsSection()).toMatchObject({ canAddBrand: true, maxBrands: -1 });
  });

  it('offers Growth an extra brand at its limit (00546)', async () => {
    plan.id = 'growth';
    expect((await loadBrandsSection()).brandAddOn).toBe(true);
  });

  it('counts every brand of the organization toward the plan, not only the ones shown (00390)', async () => {
    // A Selected-brands manager sees one brand; the organization has two.
    brands.list = [{ id: 'b1' }];
    brands.counted = 2;
    const read = await loadBrandsSection();
    expect(read.brands.map((b) => b.id)).toEqual(['b1']);
    expect(read).toMatchObject({ counted: 2, canAddBrand: false });
  });

  it("doesn't count the demo brand, and leaves it out of the list while hidden", async () => {
    brands.list = [{ id: 'b1' }, { id: 'demo', isDemo: true, demoHiddenAt: null }];
    let read = await loadBrandsSection();
    expect(read.brands.map((b) => b.id)).toEqual(['b1', 'demo']);
    expect(read).toMatchObject({ counted: 1, canAddBrand: true });

    brands.list = [
      { id: 'b1' },
      { id: 'demo', isDemo: true, demoHiddenAt: '2026-10-28T00:00:00Z' },
    ];
    read = await loadBrandsSection();
    expect(read.brands.map((b) => b.id)).toEqual(['b1']);
  });

  it("reads each brand's tracked prompts; a count that fails leaves only its own out", async () => {
    brands.list = [{ id: 'b1' }, { id: 'b2' }];
    prompts.counts = { b1: 12, b2: new Error('timeout') };
    expect((await loadBrandsSection()).promptCounts).toEqual({ b1: 12 });
  });
});
