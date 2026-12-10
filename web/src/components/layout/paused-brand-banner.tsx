'use client';

import { PauseCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { buttonVariants } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * A thin band across the top of the dashboard while the brand on screen is
 * paused (its settings' Tracking card): no new answers come in, so every
 * page's numbers stop where the pause began, and the band says so once for
 * all of them. An admin gets the way to resume it, that card, which only
 * admins can change; others are told to ask one. The demo brand has its own
 * band.
 */
export function PausedBrandBanner() {
  const t = useTranslations('pausedBrand');
  const { canAdmin } = useUserRole();
  const loaded = useBrandStore((s) => s.loaded);
  const demoSelected = useBrandStore(isDemoSelected);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  if (!loaded || demoSelected || !brand || brand.isActive) return null;

  return (
    <div
      role="status"
      data-slot="paused-brand-band"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm dark:border-amber-900/50 dark:bg-amber-950/30"
    >
      <PauseCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" aria-hidden />
      <p className="min-w-0 flex-1 text-amber-900 dark:text-amber-200">
        {t('banner', { brand: brand.name })}
        {!canAdmin && <> {t('askAdmin')}</>}
      </p>
      {canAdmin && (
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
