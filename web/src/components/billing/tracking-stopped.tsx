'use client';

import type { ReactNode } from 'react';
import { PauseCircle } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { OfferPlans } from './offer-plans';
import { Button } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { usePathname } from '@/i18n/navigation';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { trackingStoppedPage, type TrackingStoppedPage } from '@/lib/billing/tracking-stopped';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * The workspace's plan or free trial ended (not a payment being retried, and
 * not the demo brand on screen): nothing is tracked any more. Its data pages
 * show TrackingStoppedCard instead of their figures, and one red band says
 * so across the top (ReadOnlyBanner); the paused brand's band stays away.
 * Not for a handed-over account staff left read only (lib/hand-over.ts): its
 * people read everything there is.
 */
export function useTrackingStopped(): boolean {
  const state = useUpgradeDialog();
  const readable = usePlanContext().handOver?.access === 'read_only';
  return Boolean(state?.isLocked && state.reason === 'ended' && !state.isDemo && !readable);
}

/**
 * Stands in for a data page (lib/billing/tracking-stopped) once tracking
 * stopped: the card, under the page's title. Any other page (Settings,
 * Billing, Help) and the demo brand open as they are.
 */
export function TrackingStoppedGate({ children }: { children: ReactNode }) {
  const stopped = useTrackingStopped();
  const page = trackingStoppedPage(usePathname());
  if (!stopped || !page) return <>{children}</>;
  return <TrackingStoppedView page={page} />;
}

/** The page's title, the brand with "tracking stopped", and the card. */
function TrackingStoppedView({ page }: { page: TrackingStoppedPage }) {
  const tNav = useTranslations('nav');
  const t = useTranslations('trackingStopped');
  const brandName = useBrandStore(
    (s) => s.brands.find((b) => b.id === s.activeBrandId)?.name ?? null,
  );
  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{tNav(page)}</h1>
        <p className="text-sm text-muted-foreground">
          {brandName ? t('statusLine', { brand: brandName }) : t('status')}
        </p>
      </div>
      <TrackingStoppedCard />
    </div>
  );
}

/**
 * "Your 7-day free trial ended on Dec 4, so tracking stopped" (or the plan
 * ended), as in the owner's mockup: for an admin, the way back (See plans,
 * the plan dialog) and that everything set up is still there; for anyone
 * else, the admin to ask.
 */
export function TrackingStoppedCard() {
  const t = useTranslations('trackingStopped');
  const tBanner = useTranslations('readOnly.banner');
  const tOffer = useTranslations('handOver.offer');
  const format = useFormatter();
  const { planEnd, offer, boughtOffer } = usePlanContext();
  const state = useUpgradeDialog();
  const { canAdmin } = useUserRole();
  const kind = planEnd?.trial ? 'trial' : 'plan';
  const title = planEnd?.at
    ? t(`title.${kind}`, {
        days: TRIAL_DAYS,
        date: format.dateTime(new Date(planEnd.at), { month: 'long', day: 'numeric' }),
      })
    : t(`title.${kind}Undated`, { days: TRIAL_DAYS });
  const adminName = state?.adminName ?? null;

  // An account staff offer its own plans: those, here, in place of every plan.
  if (offer && canAdmin) {
    return (
      <section data-slot="tracking-stopped" aria-labelledby="tracking-stopped-title">
        <div className="mx-auto mb-6 max-w-xl text-center">
          <h2 id="tracking-stopped-title" className="text-xl font-semibold tracking-tight">
            {boughtOffer ? title : tOffer('ended')}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">{tOffer('body')}</p>
        </div>
        <OfferPlans offer={offer} />
      </section>
    );
  }

  return (
    <section
      data-slot="tracking-stopped"
      aria-labelledby="tracking-stopped-title"
      className="mx-auto max-w-xl rounded-xl border bg-card px-6 py-8 text-center shadow-xs"
    >
      {canAdmin && (
        <div
          aria-hidden
          className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-muted"
        >
          <PauseCircle className="h-5 w-5 text-muted-foreground" />
        </div>
      )}
      <h2 id="tracking-stopped-title" className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {canAdmin ? (
        <>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{t('body')}</p>
          <Button
            className="mt-4"
            data-action="tracking-stopped.see-plans"
            onClick={() => state?.openUpgrade()}
          >
            {tBanner('seePlans')}
          </Button>
          <p className="mt-4 text-xs text-muted-foreground">{t('kept')}</p>
        </>
      ) : (
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          {adminName ? t('askNamed', { name: adminName }) : t('ask')}
        </p>
      )}
    </section>
  );
}
