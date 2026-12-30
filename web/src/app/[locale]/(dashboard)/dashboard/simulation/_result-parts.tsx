import { type ReactNode } from 'react';
import { useFormatter } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';

/** Shares are percents, 0-100. */
export function usePercent() {
  const format = useFormatter();
  return (share: number) =>
    format.number(share / 100, { style: 'percent', maximumFractionDigits: 0 });
}

export function ResultCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-xl bg-card p-5 text-sm text-card-foreground ring-1 ring-foreground/10">
      <h2 className="flex items-center gap-1.5 text-base font-medium">
        {title}
        {hint && <InfoTip label={title} text={hint} />}
      </h2>
      {children}
    </section>
  );
}

/** Shares as bars, the own brand's in gold. */
export function ShareBars({
  bars,
}: {
  bars: { id: string; label: string; share: number; own?: boolean }[];
}) {
  const percent = usePercent();
  return (
    <ul className="space-y-2.5">
      {bars.map((bar) => (
        <li
          key={bar.id}
          className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_3rem] items-center gap-3"
        >
          <span className={cn('break-words', bar.own && 'font-medium')}>{bar.label}</span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className={cn(
                'block h-full rounded-full',
                bar.own ? 'bg-gold' : 'bg-muted-foreground/40',
              )}
              style={{ width: `${Math.min(100, bar.share)}%` }}
            />
          </span>
          <span className="text-end font-medium tabular-nums">{percent(bar.share)}</span>
        </li>
      ))}
    </ul>
  );
}
