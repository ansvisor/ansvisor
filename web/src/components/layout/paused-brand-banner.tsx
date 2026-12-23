'use client';

import { PauseCircle } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui/button';
import { useBrandFreshness } from '@/components/providers/brand-freshness-provider';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * A thin band across the top of the dashboard while the brand on screen is
 * paused (its settings' Tracking card): no new answers come in, so every
 * page's numbers stop where the pause began, and the band says so once for
 * all of them, with the day of the last run they are from once it is read
 * (the owner's mockup of 11 Dec 2026). An admin gets the way to resume it,
 * that card, which only admins can change; others are told to ask one. The
 * demo brand has its own band, and a read-only workspace the read-only one:
 * one band at a time, and a pitch project its own (00677). A brand Ansvisor
 * staff stopped (00624) says so, with no way to resume it: only Ansvisor
 * starts it again.
 */
export function PausedBrandBanner() {
  const t = useTranslations('pausedBrand');
  const format = useFormatter();
  const { canAdmin } = useUserRole();
  const { lastDataAt } = useBrandFreshness();
  const upgrade = useUpgradeDialog();
  const loaded = useBrandStore((s) => s.loaded);
  const demoSelected = useBrandStore(isDemoSelected);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  if (!loaded || demoSelected || !brand || brand.isActive) return null;
  // A pitch project has its own band, ended or paused (00677).
  if (brand.pitchExpiresAt) return null;
  // The read-only band is up (the plan ended, or a payment is being retried).
  if (upgrade?.isLocked && !upgrade.isDemo) return null;
  const stopped = Boolean(brand.staffStoppedAt);

  return (
    <div
      role="status"
      data-slot="paused-brand-band"
      data-stopped={stopped ? 'true' : undefined}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm dark:border-amber-900/50 dark:bg-amber-950/30"
    >
      <PauseCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" aria-hidden />
      <p className="min-w-0 flex-1 text-amber-900 dark:text-amber-200">
        {stopped
          ? t('stoppedBanner', { brand: brand.name })
          : lastDataAt
            ? t('bannerDated', {
                brand: brand.name,
                date: format.dateTime(new Date(lastDataAt), { month: 'long', day: 'numeric' }),
              })
            : t('banner', { brand: brand.name })}
        {!canAdmin && !stopped && <> {t('askAdmin')}</>}
      </p>
      {canAdmin && !stopped && (
        <Link
          href={`/dashboard/settings/brands/${brand.id}#pause-tracking`}
          data-action="paused-brand.resume"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('resume')}
        </Link>
      )}
    </div>
  );
}
