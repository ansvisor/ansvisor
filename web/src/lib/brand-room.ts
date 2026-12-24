import { isWithinLimit, type Plan } from '@/config/plans';

/**
 * Whether the organization's plan has room for another brand, asked when Add
 * brand is clicked (UX-09) so a full plan says so before the form, not after
 * it. `upgrade` is the way to more: Growth adds a brand to its plan (00546),
 * other cloud plans upgrade in Billing; self-hosted has no way to offer.
 */
export type BrandRoom =
  | { full: false }
  | { full: true; max: number; planName: string; upgrade: 'add_on' | 'billing' | null };

/** The same decision createBrand enforces (isWithinLimit on maxBrands). */
export function brandRoom(plan: Plan, count: number, cloud: boolean): BrandRoom {
  if (isWithinLimit(plan, 'maxBrands', count)) return { full: false };
  return {
    full: true,
    max: plan.limits.maxBrands,
    planName: plan.name,
    upgrade: !cloud ? null : plan.id === 'growth' ? 'add_on' : 'billing',
  };
}
