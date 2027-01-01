'use client';

import { AlertTriangle, Ban, Eye, Loader2, PlayCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { DemoSetupDialog } from '@/components/demo/demo-setup-dialog';
import { usePlanContext } from '@/components/providers/plan-provider';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  CHOOSE_PLAN_HREF,
  ReadOnlyAction,
  useAskAdmin,
  useUpgradeDialog,
} from '@/components/providers/upgrade-dialog-provider';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { useUserRole } from '@/hooks/use-user-role';
import { useExploreDemo, usePreloadDemo } from '@/hooks/use-explore-demo';
import type { ReadOnlyReason } from '@/lib/billing/subscription-access';
import { offerChoice } from '@/lib/billing/plan-purchase';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { CONTACT_SALES_URL, firstMonthOfferOn } from '@/config/plans';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * A thin band across the top of the dashboard while the workspace is
 * read-only: that it is, and the way out — See plans (the upgrade dialog; not
 * on Billing, which has them) or, for a payment being retried, Update payment
 * method for admins and an admin to ask for everyone else. A workspace that
 * never had a plan reads its brand isn't tracked yet, with the free trial
 * and the first-month offer behind See plans. Once the plan or the free
 * trial ended, the band is red and says tracking stopped (the owner's mockup
 * of 11 Dec 2026): the data pages show one card instead of their figures
 * (TrackingStoppedGate). Once the plan ended or before it started, See the
 * demo opens the demo brand (sample data) beside it, for an admin or a
 * manager, or anyone once the demo brand is listed. Nothing while the plan is
 * active.
 */
export function ReadOnlyBanner() {
  const state = useUpgradeDialog();
  // The demo brand has its own band: one band at a time. Which brand is on
  // screen is known once the brands are loaded; nothing until then.
  const brandsLoaded = useBrandStore((s) => s.loaded);
  const { handOver } = usePlanContext();
  if (!brandsLoaded || !state?.isLocked || state.isDemo || state.reason === 'demo') return null;
  if (handOver?.access === 'read_only') return <HandedOverBand />;
  return <Band reason={state.reason} adminName={state.adminName} openUpgrade={state.openUpgrade} />;
}

/** On a handed-over account staff left read only: what that means, and a way to write to us. */
function HandedOverBand() {
  const t = useTranslations('handOver.readOnly');
  return (
    <div
      role="status"
      data-slot="read-only-band"
      data-tone="handed-over"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/50 px-4 py-2 text-sm"
    >
      <Eye className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1">{t('text')}</p>
      <a
        href={CONTACT_SALES_URL}
        target="_blank"
        rel="noopener"
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        {t('contact')}
      </a>
    </div>
  );
}

function Band({
  reason,
  adminName,
  openUpgrade,
}: {
  reason: ReadOnlyReason | 'trial';
  adminName: string | null;
  openUpgrade: () => void;
}) {
  const t = useTranslations('readOnly');
  const tDemo = useTranslations('demo');
  const { canAdmin, canManage } = useUserRole();
  const pathname = usePathname();
  const ask = useAskAdmin(reason, adminName);
  const { planEnd } = usePlanContext();
  const payment = reason === 'payment_failed';
  // The plan or the free trial ended: nothing is tracked, and the band says so in red.
  const stopped = reason === 'ended';
  const { demoBrand } = useDemoBrand();
  const { explore, opening, setupDialog } = useExploreDemo();
  const seeTheDemo = !payment && (canManage || (demoBrand !== null && !demoBrand.hidden));
  // No demo brand yet: its setup starts as the band shows, for an admin or a manager.
  usePreloadDemo(seeTheDemo && canManage && demoBrand === null);

  return (
    <div
      role="status"
      data-slot="read-only-band"
      data-tone={stopped ? 'stopped' : 'read-only'}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm',
        stopped
          ? 'border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30'
          : 'border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30',
      )}
    >
      {stopped ? (
        <Ban className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
      ) : (
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500" />
      )}
      <p
        className={cn(
          'min-w-0 flex-1',
          stopped ? 'text-red-900 dark:text-red-200' : 'text-amber-900 dark:text-amber-200',
        )}
      >
        {stopped
          ? // A trial that ended: a card now starts the plan, its first month at half price.
            t(
              planEnd?.trial
                ? firstMonthOfferOn()
                  ? 'banner.stoppedTrialOffer'
                  : 'banner.stoppedTrial'
                : 'banner.stoppedPlan',
            )
          : t(`banner.${reason}`, { days: TRIAL_DAYS, offer: offerChoice(true) })}
        {payment && !canAdmin && <> {ask}</>}
      </p>
      {payment ? (
        canAdmin && <ReadOnlyAction reason="payment_failed" variant="outline" size="sm" />
      ) : pathname.startsWith(CHOOSE_PLAN_HREF) ? null : (
        <Button variant="outline" size="sm" onClick={() => openUpgrade()}>
          {t('banner.seePlans')}
        </Button>
      )}
      {seeTheDemo && (
        <Button variant="outline" size="sm" onClick={() => void explore()} disabled={opening}>
          {opening ? <Loader2 className="animate-spin" aria-hidden /> : <PlayCircle aria-hidden />}
          {opening ? tDemo('settingUp') : tDemo('seeTheDemo')}
        </Button>
      )}
      <DemoSetupDialog {...setupDialog} />
    </div>
  );
}
