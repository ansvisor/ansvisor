'use client';

import { useState } from 'react';
import { Presentation } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button, buttonVariants } from '@/components/ui/button';
import { ConvertPitchDialog } from '@/components/pitch/convert-pitch-dialog';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { pitchState } from '@/lib/pitch-projects';
import { pitchReportHref } from '@/lib/reports/pitch-report';
import { Link } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { cn } from '@/lib/utils';

/**
 * The band across the top of the dashboard while a pitch project is on
 * screen (00677, the owner's mockup C and F), in the paused band's place and
 * shape: one band at a time. Running, it says the days left and when
 * tracking stops; ended, that tracking stopped and the day it is deleted.
 * Admins and Managers get Convert to brand; the others are told who can.
 */
export function PitchBrandBanner() {
  const t = useTranslations('pitchProjects.band');
  const format = useFormatter();
  const { canManage } = useUserRole();
  const upgrade = useUpgradeDialog();
  const [converting, setConverting] = useState(false);
  const loaded = useBrandStore((s) => s.loaded);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  if (!loaded || !brand || brand.isDemo) return null;
  // The read-only band is up (the plan ended, or a payment is being retried).
  if (upgrade?.isLocked && !upgrade.isDemo) return null;
  const state = pitchState(brand.pitchExpiresAt);
  if (state.kind === 'brand') return null;
  const day = (date: Date) => format.dateTime(date, { month: 'long', day: 'numeric' });
  const ended = state.kind === 'ended';

  return (
    <div
      role="status"
      data-slot="pitch-brand-band"
      data-ended={ended ? 'true' : undefined}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm',
        ended
          ? 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30'
          : 'border-sky-200 bg-sky-50 dark:border-sky-900/50 dark:bg-sky-950/30',
      )}
    >
      <Presentation
        className={cn(
          'h-4 w-4 shrink-0',
          ended ? 'text-amber-600 dark:text-amber-500' : 'text-sky-600 dark:text-sky-400',
        )}
        aria-hidden
      />
      <p
        className={cn(
          'min-w-0 flex-1',
          ended ? 'text-amber-900 dark:text-amber-200' : 'text-sky-900 dark:text-sky-100',
        )}
      >
        {state.kind === 'running'
          ? t('running', {
              brand: brand.name,
              count: state.daysLeft,
              date: day(state.expiresAt),
            })
          : t('ended', {
              brand: brand.name,
              ended: day(state.expiresAt),
              deletes: day(state.deletesAt),
            })}
        {!canManage && <> {t('askManager')}</>}
      </p>
      {canManage && (
        <>
          {/* Its ready report, with the share dialog open (mockup D). */}
          <Link
            href={pitchReportHref(brand.id)}
            data-action="pitch-band.share"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {t('share')}
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConverting(true)}
            data-action="pitch-band.convert"
          >
            {t('convert')}
          </Button>
          <ConvertPitchDialog
            brand={{ id: brand.id, name: brand.name }}
            open={converting}
            onOpenChange={setConverting}
          />
        </>
      )}
    </div>
  );
}
