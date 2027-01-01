'use client';

import { useTranslations } from 'next-intl';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { usePlanContext } from '@/components/providers/plan-provider';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import type { ClosedCode } from '@/lib/simulation/access';
import { useBrandStore } from '@/stores/use-brand-store';
import { AskForMoreButton } from './_ask-for-more';

/**
 * How a workspace goes on: to Billing where staff offered it a plan it hasn't
 * bought (lib/plan-offer.ts), as the trial's band does, else by writing to us.
 */
function GoOn({ brandId }: { brandId: string }) {
  const t = useTranslations('simulation.closed');
  const tOffer = useTranslations('handOver.offer');
  const { offer, boughtOffer } = usePlanContext();
  if (offer && !boughtOffer && (offer.deal || offer.plans.length > 0)) {
    return (
      <Link href="/dashboard/settings/billing" className={buttonVariants({ variant: 'outline' })}>
        {tOffer('see')}
      </Link>
    );
  }
  return (
    <AskForMoreButton brandId={brandId} words={{ title: t('askTitle'), text: t('askText') }} />
  );
}

/** What it does, and whom to write to: for a workspace that may not use it yet, or whose free days ended. */
export function ClosedCard({ why }: { why: ClosedCode }) {
  const t = useTranslations('simulation.closed');
  const tPage = useTranslations('simulation');
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  return (
    <div className="max-w-xl space-y-4 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10">
      <p>{tPage('subtitle')}</p>
      <p className="text-muted-foreground">{t(`${why}.${canManage ? 'text' : 'askAdmin'}`)}</p>
      {canManage &&
        brandId &&
        (why === 'free_ended' ? (
          <GoOn brandId={brandId} />
        ) : (
          <AskForMoreButton
            brandId={brandId}
            words={{ title: t('askTitle'), text: t('askText') }}
          />
        ))}
    </div>
  );
}

/** The prompts to try it are used: a paid plan to go on. Above the results, which stay. */
export function UsedUpCard({ brandId, limit }: { brandId: string; limit: number }) {
  const t = useTranslations('simulation.closed');
  return (
    <div
      data-slot="used-up"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
    >
      <div className="min-w-0 flex-[1_1_16rem] space-y-1">
        <p className="font-medium">{t('used_up.title', { limit })}</p>
        <p className="text-muted-foreground">{t('used_up.text')}</p>
      </div>
      <GoOn brandId={brandId} />
    </div>
  );
}

/** The plan ended, or none was chosen yet: in place of the set-up. The results stay. */
export function NoPlanCard() {
  const t = useTranslations('simulation.closed.no_plan');
  const tPlan = useTranslations('readOnly');
  const { openUpgrade } = useUpgradeGate();
  return (
    <div
      data-slot="no-plan"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
    >
      <div className="min-w-0 flex-[1_1_16rem] space-y-1">
        <p className="font-medium">{t('title')}</p>
        <p className="text-muted-foreground">{t('text')}</p>
      </div>
      <Button onClick={() => openUpgrade()}>{tPlan('choosePlan')}</Button>
    </div>
  );
}

/** What couldn't be read now, to try again. */
export function LoadFailedCard({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('simulation');
  return (
    <div
      role="alert"
      className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
    >
      <p>{t('loadFailed')}</p>
      <Button variant="outline" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}

export function ClosedView({ why }: { why: ClosedCode }) {
  const t = useTranslations('simulation');
  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
      </HeaderWithAiUsage>
      <ClosedCard why={why} />
    </div>
  );
}
