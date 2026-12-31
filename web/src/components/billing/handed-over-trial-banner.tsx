'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ContactUs } from '@/components/billing/offer-plans';
import { usePlanContext } from '@/components/providers/plan-provider';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { Link, usePathname } from '@/i18n/navigation';
import { getMyTrialRights, type MyTrialRights } from '@/lib/actions/trial-rights';
import { OFFER_STARTED_PARAM } from '@/lib/billing/agency-pending';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { daysLeft } from './no-card-trial-banner';

const BILLING = '/dashboard/settings/billing';

/** After a click, long enough for what it started to be counted; and the least between two reads. */
const AFTER_CLICK_MS = 4_000;
const BETWEEN_READS_MS = 10_000;

/**
 * The band over a handed-over account's trial (owner, 2026-12-31): who
 * prepared the work, the days left, what the trial may still use ("What I
 * have left") and the way to its plan, or to us. When something the person
 * did used a right, a notice says how many are left. In Action Center it also
 * says that new actions come with the plan. Back from paying, it says once
 * that the plan started.
 */
export function HandedOverTrialBanner() {
  const { handOver, subscriptionActive } = usePlanContext();
  const brandsLoaded = useBrandStore((s) => s.loaded);
  const demoSelected = useBrandStore(isDemoSelected);
  return (
    <>
      <PlanStartedNotice />
      {handOver?.access === 'trial' && subscriptionActive && brandsLoaded && !demoSelected && (
        <TrialBand until={handOver.until} />
      )}
    </>
  );
}

function TrialBand({ until }: { until: string | null }) {
  const t = useTranslations('handOver.trial');
  const tOffer = useTranslations('handOver.offer');
  const { offer } = usePlanContext();
  const pathname = usePathname();
  const [mine, setMine] = useState<MyTrialRights | null>(null);
  // The days are counted in the browser only: no server/client mismatch.
  const [days, setDays] = useState<number | null>(null);
  const left = useRef<Map<string, number> | null>(null);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let readAt = 0;
    const read = async () => {
      timer = null;
      readAt = Date.now();
      try {
        const next = await getMyTrialRights();
        if (gone || !next) return;
        const before = left.current;
        left.current = new Map(next.rights.map((r) => [r.key, r.limit - r.used]));
        for (const { key } of next.rights) {
          const now = left.current.get(key)!;
          const was = before?.get(key);
          // A prompt added says so itself; what it takes to track it is in the list.
          if (key !== 'tracked' && was !== undefined && now < was) {
            toast.info(t('used', { right: t(`rights.${key}`), count: now }));
          }
        }
        setMine(next);
      } catch {
        // The list keeps what it had; the guards count on their own.
      }
    };
    // A right is only ever used by something pressed.
    const pressed = () => {
      if (timer) return;
      timer = setTimeout(read, Math.max(AFTER_CLICK_MS, readAt + BETWEEN_READS_MS - Date.now()));
    };
    void read();
    document.addEventListener('click', pressed, true);
    return () => {
      gone = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('click', pressed, true);
    };
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock, read after mount
    setDays(until ? daysLeft(until) : null);
  }, [until]);

  const buys = Boolean(offer && (offer.deal || offer.plans.length > 0));
  return (
    <div
      role="status"
      data-slot="handed-over-trial"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted/50 px-4 py-2 text-sm"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1 basis-64">
        {t('text')}
        {days !== null && <> {t('daysLeft', { count: days })}</>}
        {mine?.dailyClosed && pathname.startsWith('/dashboard/action-center') && <> {t('daily')}</>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {mine && (
          <Popover>
            <PopoverTrigger
              render={
                <Button variant="outline" size="sm" data-action="trial.rights">
                  {t('mine')}
                  <ChevronDown aria-hidden />
                </Button>
              }
            />
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <p className="text-sm font-medium">{t('mine')}</p>
              <p className="mt-1 text-xs text-muted-foreground">{t('about')}</p>
              <ul className="mt-3 space-y-2 text-sm">
                {mine.rights.map(({ key, used, limit }) => (
                  <li key={key} data-right={key} className="flex items-baseline gap-3">
                    <span className="min-w-0 flex-1">{t(`rights.${key}`)}</span>
                    <span
                      className={cn(
                        'shrink-0 tabular-nums',
                        used >= limit ? 'text-muted-foreground' : 'font-medium',
                      )}
                    >
                      {t('left', { left: limit - used, limit })}
                    </span>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        )}
        {buys ? (
          <Link
            href={BILLING}
            data-action="trial.see-plan"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), GOLD_BUTTON)}
          >
            {tOffer('see')}
          </Link>
        ) : (
          <ContactUs />
        )}
      </div>
    </div>
  );
}

/** Said once, back from Checkout with the plan open. The mark comes off the address. */
function PlanStartedNotice() {
  const t = useTranslations('handOver.trial');
  const { boughtOffer } = usePlanContext();
  useEffect(() => {
    if (!boughtOffer) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(OFFER_STARTED_PARAM)) return;
    url.searchParams.delete(OFFER_STARTED_PARAM);
    window.history.replaceState(window.history.state, '', url);
    toast.success(t('started'));
  }, [boughtOffer, t]);
  return null;
}
