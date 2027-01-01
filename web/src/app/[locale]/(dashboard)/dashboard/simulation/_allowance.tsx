'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { fromPacks, planLeft, shortOf, type SimulationAllowance } from '@/lib/simulation/allowance';
import { cn } from '@/lib/utils';
import { BuyPacks, usePackOffer, type Buying } from './_packs';

const useDay = () => {
  const format = useFormatter();
  return (at: string, year = false) =>
    format.dateTime(new Date(at), {
      day: 'numeric',
      month: 'long',
      ...(year && { year: 'numeric' }),
    });
};

/**
 * The prompts used and left, this month's or those given once, and what packs
 * hold; how they are counted behind the (i). `buying`: a way to more.
 */
export function AllowanceLine({
  allowance,
  more,
  count = 0,
  buying,
  className,
}: {
  /** Null on a server without an allowance: nothing to say. */
  allowance: SimulationAllowance | null | undefined;
  /** Said after how they are counted. */
  more?: string;
  /** What would start now: how many of them come from packs, or are missing. */
  count?: number;
  buying?: Buying;
  className?: string;
}) {
  const t = useTranslations('simulation.allowance');
  const tPacks = useTranslations('simulation.packs');
  const day = useDay();
  if (!allowance?.limit && !allowance?.packs) return null;
  const { used, limit, resetsAt, endsAt, packs } = allowance;
  const taken = shortOf(allowance, count) ? 0 : fromPacks(allowance, count);
  return (
    <div
      data-slot="allowance"
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[13px] text-muted-foreground',
        className,
      )}
    >
      <p className="min-w-0 flex-[1_1_14rem]">
        {t(resetsAt ? 'line' : 'lineOnce', { used, limit, left: planLeft(allowance) })}{' '}
        {packs && <>{tPacks('left', { count: packs.left, date: day(packs.until, true) })} </>}
        {taken > 0 && <>{tPacks('uses', { count: taken })} </>}
        {endsAt && <>{t('until', { date: day(endsAt) })} </>}
        <InfoTip
          label={t('label')}
          text={[
            t('help'),
            more,
            packs && tPacks('help'),
            resetsAt ? t('again', { date: day(resetsAt) }) : t('once'),
          ]
            .filter(Boolean)
            .join(' ')}
        />
      </p>
      {buying && <BuyPacks {...buying} need={Math.max(0, count - allowance.left)} />}
    </div>
  );
}

/** Why a start of so many prompts doesn't fit in what is left; null when it does. */
export function useShortText(allowance: SimulationAllowance | null | undefined) {
  const t = useTranslations('simulation.allowance');
  const tPacks = useTranslations('simulation.packs');
  const offer = usePackOffer();
  const day = useDay();
  return (count: number): string | null => {
    const short = shortOf(allowance, count);
    if (!short || !allowance) return null;
    const { limit, left, resetsAt } = allowance;
    const date = resetsAt ? day(resetsAt) : '';
    if (offer && resetsAt && left)
      return tPacks(offer === 'buy' ? 'short' : 'shortGrowth', { count: count - left });
    if (offer && resetsAt && limit)
      return tPacks(offer === 'buy' ? 'usedUp' : 'usedUpGrowth', { limit, date });
    if (short === 'used' && !resetsAt) return t('usedOnce', { limit });
    return t(short, { count, left, limit, date });
  };
}
