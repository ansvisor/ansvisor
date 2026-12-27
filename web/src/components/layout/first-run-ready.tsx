'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { usePathname } from '@/i18n/navigation';
import { onFirstRunFinished, useFirstRun } from '@/hooks/use-first-run';
import { isNewBrand } from '@/lib/onboarding/first-prompts';
import { loadTrackingJob } from '@/lib/tracking-job-store';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * "Your first results are ready", on whatever page someone is on when the
 * brand's first tracking run finishes. The Action Center, Brand Visibility
 * and Prompts watch the run anyway; on the other pages it is watched while
 * this browser holds the run's job (TrackingJobHandoff keeps it after the
 * payment), so no other brand costs a read. The pages that show the run
 * read their data again themselves.
 */
export function FirstRunReady() {
  const t = useTranslations('firstRun');
  const brandId = useBrandStore((s) => s.activeBrandId);
  // Read on every page (the path re-renders it): the job is saved after the
  // page it came with has drawn.
  const pathname = usePathname();
  const held = brandId !== null && loadTrackingJob()?.brandId === brandId;
  useFirstRun({ enabled: held });

  useEffect(
    () =>
      onFirstRunFinished((finished) => {
        // Another brand's run, finished after a switch: not this one's news.
        const { activeBrandId, brands } = useBrandStore.getState();
        if (finished !== activeBrandId) return;
        // While a new brand's first prompts are still picked, its first run
        // is of the first few: Prompt Suggestions says itself when all are in.
        const createdAt = brands?.find((b) => b.id === finished)?.createdAt;
        if (pathname === '/dashboard/prompts/suggestions' && isNewBrand(createdAt, Date.now()))
          return;
        toast.success(t('ready'));
      }),
    [t, pathname],
  );

  return null;
}
