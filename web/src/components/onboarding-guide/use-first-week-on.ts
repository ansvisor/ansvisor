'use client';

import { useState } from 'react';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { inFirstWeek } from '@/lib/onboarding/first-week';
import { useWeekPlace } from '@/lib/onboarding/first-week-place';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * Whether the brand on screen is in its first week, for someone who does its
 * steps: an admin or a manager, on a plan that still takes changes. Never the
 * demo brand, whose data is ours.
 */
export function useHasFirstWeek(): boolean {
  const { canManage } = useUserRole();
  const { isLocked } = useUpgradeGate();
  const brand = useBrandStore((s) =>
    s.loaded ? s.brands.find((b) => b.id === s.activeBrandId) : undefined,
  );
  const [openedAt] = useState(() => Date.now());
  return (
    !!brand && canManage && !isLocked && !brand.isDemo && inFirstWeek(brand.createdAt, openedAt)
  );
}

/** The same, while the person hasn't put its bar away. */
export function useFirstWeekOn(): boolean {
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { off } = useWeekPlace(brandId);
  return useHasFirstWeek() && !off;
}
