'use client';

import { useEffect, type ReactNode } from 'react';
import { ArrowRight, PlayCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeDialog } from '@/components/providers/upgrade-gate';
import { ensureDemoBrand } from '@/lib/demo/demo-client';
import { ownBrandOf } from '@/lib/demo/demo-brand';
import { offerChoice } from '@/lib/billing/plan-purchase';
import { TRIAL_DAYS } from '@/lib/billing/trial';
import { useBrandStore } from '@/stores/use-brand-store';

/**
 * A colour band across the top of the dashboard while the demo brand is the
 * one on screen, where ReadOnlyBanner sits (one band at a time): that it is
 * sample data, and the way to the same thing for the workspace's own brand,
 * by name once it has one — the plan dialog with the demo's offer, or, with
 * a plan active, the own brand itself. Nothing on another brand. The band
 * keeps the brand gradient in both themes.
 */
export function DemoBanner() {
  const { isDemo } = useDemoBrand();
  if (!isDemo) return null;
  return <Band />;
}

// One clear white button on the band, full width under the text on a narrow screen.
const BUTTON_CLASS =
  'h-10 w-full rounded-[9px] bg-white px-4 text-[15px] font-semibold text-neutral-950 hover:bg-white/90 md:ms-auto md:w-auto';

// Asked once per page load: the band stays as pages change under it.
let freshnessAsked = false;

/** Lets tests ask again. */
export function resetDemoFreshness() {
  freshnessAsked = false;
}

function Band() {
  const t = useTranslations('demo.band');
  const tReadOnly = useTranslations('readOnly');
  const router = useRouter();
  const { offer } = useDemoBrand();
  const { subscriptionActive } = usePlanContext();
  const upgrade = useUpgradeDialog();
  const ownBrandId = useBrandStore((s) => ownBrandOf(s)?.id ?? null);
  const ownBrandName = useBrandStore((s) => ownBrandOf(s)?.name ?? null);
  const setActiveBrand = useBrandStore((s) => s.setActiveBrand);

  // The demo follows the product: its sample data is written again when the
  // product moved on since (the server decides). The pages read afresh then.
  useEffect(() => {
    if (freshnessAsked) return;
    freshnessAsked = true;
    void ensureDemoBrand().then((result) => {
      if (result.ok && result.rebuilt) router.refresh();
    });
  }, [router]);

  const choice = offerChoice(offer === 'trial');
  const bold = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>;

  return (
    <div
      role="status"
      data-slot="demo-band"
      className="flex flex-wrap items-center gap-x-3.5 gap-y-3 bg-gradient-to-r from-teal-700 to-blue-600 px-5 py-3.5 text-white md:flex-nowrap"
    >
      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] bg-white/20">
        <PlayCircle className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[17px] leading-snug font-semibold tracking-[-0.2px]">
          {subscriptionActive
            ? t('titlePlanActive')
            : ownBrandName
              ? t.rich('titleFor', { ownBrand: ownBrandName, b: bold })
              : t('title')}
        </p>
        {!subscriptionActive && (
          <p className="text-[13px] opacity-85">
            {t('offer', { offer: choice, days: TRIAL_DAYS })}
          </p>
        )}
      </div>
      {subscriptionActive ? (
        ownBrandId && (
          <Button onClick={() => setActiveBrand(ownBrandId)} className={BUTTON_CLASS}>
            {ownBrandName ? t('switchToBrand', { brand: ownBrandName }) : t('switchToOwnBrand')}
          </Button>
        )
      ) : (
        <Button onClick={() => upgrade?.openUpgrade()} className={BUTTON_CLASS}>
          {choice === 'both' || choice === 'trial' ? (
            <>
              {t('startTrial')}
              <ArrowRight data-icon="inline-end" className="rtl:-scale-x-100" aria-hidden />
            </>
          ) : choice === 'discount' ? (
            t('getDiscount')
          ) : (
            tReadOnly('banner.seePlans')
          )}
        </Button>
      )}
    </div>
  );
}
