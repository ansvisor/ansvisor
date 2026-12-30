'use client';

import { useState } from 'react';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { useRouter } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { GUIDE_PLACES, setGuide, type GuideStep } from '@/lib/onboarding/guide';
import { setWeek } from '@/lib/onboarding/first-week-place';
import { getTrackingWindow } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { useHasFirstWeek } from './use-first-week-on';

/**
 * Starts the guide from outside setup: Chat Home's welcome card, Today's
 * first day, Chat's settings and the Guide page. A brand with answers, and
 * someone who can't add prompts, starts at the results; anyone else at
 * picking the first prompts.
 */
export function useStartGuide(): { start: (from: string) => Promise<void>; starting: boolean } {
  const router = useRouter();
  const { canManage } = useUserRole();
  const { isDemo } = useDemoBrand();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const hasWeek = useHasFirstWeek();
  const [starting, setStarting] = useState(false);

  const start = async (from: string) => {
    if (!brandId || starting) return;
    // A new brand's tour is its first week: its bar is back, at the step it was on.
    if (hasWeek) {
      track('onboarding_guide_started', { from, step: 'first_week' });
      setWeek(brandId, { off: false, quiet: false, stop: 0 });
      router.push(GUIDE_PLACES.find.path!);
      return;
    }
    setStarting(true);
    const tracking =
      canManage && !isDemo ? await getTrackingWindow(brandId).catch(() => null) : null;
    setStarting(false);
    const step: GuideStep = isDemo || !canManage || tracking?.lastRunAt ? 'tracked' : 'find';
    track('onboarding_guide_started', { from, step });
    setGuide(brandId, { step, off: false });
    router.push(GUIDE_PLACES[step].path ?? '/dashboard');
  };
  return { start, starting };
}
