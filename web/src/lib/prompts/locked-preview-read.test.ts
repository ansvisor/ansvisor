import { beforeEach, describe, expect, it, vi } from 'vitest';

const guard = vi.hoisted(() => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => guard);
vi.mock('@/lib/prompt-writes', () => ({
  getBrandContext: vi.fn(async () => ({ organizationId: 'o1', region: 'US' })),
}));
const plan = vi.hoisted(() => ({ maxPrompts: 50 as number, used: 50 }));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: vi.fn(async () => ({ id: 'starter', limits: { maxPrompts: plan.maxPrompts } })),
}));
vi.mock('@/lib/pitch-usage', () => ({
  brandPromptRoom: vi.fn(async (_s: unknown, orgPlan: unknown) => ({
    plan: orgPlan,
    usage: { total: plan.used, byBrand: new Map() },
    pitch: false,
  })),
}));

const { readLockedPreviewState } = await import('./locked-preview-read');

const competitors = { data: [{ name: 'Rival' }, { name: ' ' }] as unknown, error: null as unknown };
const supabase = {
  from: (table: string) => {
    expect(table).toBe('competitors');
    const chain = { select: () => chain, eq: async () => competitors };
    return chain;
  },
} as never;

beforeEach(() => {
  guard.assertWritable.mockReset();
  guard.assertWritable.mockResolvedValue(undefined);
  plan.maxPrompts = 50;
  plan.used = 50;
});

describe('readLockedPreviewState (#3810)', () => {
  it('locks once every prompt the plan allows is tracked', async () => {
    expect(await readLockedPreviewState(supabase, 'b1')).toEqual({
      maxPrompts: 50,
      competitorNames: ['Rival'],
    });
  });

  it('locks nothing with room left or on a plan without a limit', async () => {
    plan.used = 49;
    expect(await readLockedPreviewState(supabase, 'b1')).toBeNull();
    plan.used = 5000;
    plan.maxPrompts = -1;
    expect(await readLockedPreviewState(supabase, 'b1')).toBeNull();
  });

  it('locks nothing in a read-only workspace or on the demo brand', async () => {
    guard.assertWritable.mockRejectedValue(new Error('subscription_inactive'));
    expect(await readLockedPreviewState(supabase, 'b1')).toBeNull();
  });
});
