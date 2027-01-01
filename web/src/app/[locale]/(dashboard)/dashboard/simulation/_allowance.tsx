'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { shortOf, type SimulationAllowance } from '@/lib/simulation/allowance';
import { cn } from '@/lib/utils';

const useDay = () => {
  const format = useFormatter();
  return (at: string) => format.dateTime(new Date(at), { day: 'numeric', month: 'long' });
};

/** The prompts used and left, this month's or those given once; how they are counted behind the (i). */
export function AllowanceLine({
  allowance,
  more,
  className,
}: {
  /** Null on a server without an allowance: nothing to say. */
  allowance: SimulationAllowance | null | undefined;
  /** Said after how they are counted. */
  more?: string;
  className?: string;
}) {
  const t = useTranslations('simulation.allowance');
  const day = useDay();
  if (!allowance?.limit) return null;
  const { used, limit, left, resetsAt, endsAt } = allowance;
  return (
    <p data-slot="allowance" className={cn('text-[13px] text-muted-foreground', className)}>
      {t(resetsAt ? 'line' : 'lineOnce', { used, limit, left })}{' '}
      {endsAt && <>{t('until', { date: day(endsAt) })} </>}
      <InfoTip
        label={t('label')}
        text={[t('help'), more, resetsAt ? t('again', { date: day(resetsAt) }) : t('once')]
          .filter(Boolean)
          .join(' ')}
      />
    </p>
  );
}

/** Why a start of so many prompts doesn't fit in what is left; null when it does. */
export function useShortText(allowance: SimulationAllowance | null | undefined) {
  const t = useTranslations('simulation.allowance');
  const day = useDay();
  return (count: number): string | null => {
    const short = shortOf(allowance, count);
    if (!short || !allowance) return null;
    const { limit, left, resetsAt } = allowance;
    if (short === 'used' && !resetsAt) return t('usedOnce', { limit });
    return t(short, { count, left, limit, date: resetsAt ? day(resetsAt) : '' });
  };
}
