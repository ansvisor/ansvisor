'use client';

import { useLocale, useTranslations } from 'next-intl';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { DatePicker } from '@/components/ui/date-picker';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  COMPARE_KINDS,
  comparedFigures,
  compareState,
  perDay,
  type ComparedPeriods,
  type CompareKind,
} from '@/lib/insights-compare';
import type { SamePromptComparison } from '@/lib/insights-same-prompts';
import { InfoTip } from './_kpi-cards';
import type { Compared } from './compare-format';

/** Noon, so a day reads the same in every time zone. */
const dayText = (day: string, locale: string) => formatDate(`${day}T12:00:00`, locale);

/** "Compare with" (#4236) in the filter row, with a custom period's two days beside it. */
export function CompareFilter({
  value,
  from,
  to,
  onChange,
}: {
  value: CompareKind;
  from: string;
  to: string;
  onChange: (next: { compare: CompareKind; compareFrom: string; compareTo: string }) => void;
}) {
  const t = useTranslations('insights.compareWith');
  const set = (patch: { compare?: CompareKind; compareFrom?: string; compareTo?: string }) =>
    onChange({ compare: value, compareFrom: from, compareTo: to, ...patch });
  return (
    <>
      <FilterSelect
        label={t('label')}
        value={value}
        options={COMPARE_KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
        onChange={(next) => set({ compare: next as CompareKind })}
      />
      {value === 'custom' && (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <DatePicker
            aria-label={t('from')}
            value={from || null}
            onChange={(day) => set({ compareFrom: day ?? '' })}
            className="h-8 w-36 text-xs"
          />
          <span className="text-xs text-muted-foreground" aria-hidden>
            –
          </span>
          <DatePicker
            aria-label={t('to')}
            value={to || null}
            onChange={(day) => set({ compareTo: day ?? '' })}
            className="h-8 w-36 text-xs"
          />
        </span>
      )}
    </>
  );
}

/** The comparison on screen; null while the page compares with the previous period. */
export function useCompared(
  kind: CompareKind,
  periods: ComparedPeriods | null | undefined,
  same: SamePromptComparison | null | undefined,
): Compared | null {
  const t = useTranslations('insights.compareWith');
  if (kind === 'previous' || !periods) return null;
  return {
    periods,
    state: compareState(same),
    name: t(`name.${kind}`),
    samePrompts: same?.samePrompts ?? 0,
    figures: same ? comparedFigures(same, periods) : {},
  };
}

/**
 * The line under the filters: the two periods, how many prompts they share
 * and how counts of unequal periods compare; or why there is nothing to compare.
 */
export function ComparedLine({
  compared,
  allTime,
  pending = false,
}: {
  /** Null when the chosen period can't be compared with. */
  compared: Compared | null;
  allTime: boolean;
  /** The figures are being read: it keeps its place, unseen, so nothing moves. */
  pending?: boolean;
}) {
  const t = useTranslations('insights.compareWith');
  const locale = useLocale();
  const range = ({ dayFrom, dayTo }: { dayFrom: string; dayTo: string }) =>
    dayFrom === dayTo
      ? dayText(dayFrom, locale)
      : `${dayText(dayFrom, locale)} – ${dayText(dayTo, locale)}`;
  const text = !compared
    ? t(allTime ? 'allTime' : 'pickDates')
    : compared.state === 'ok'
      ? t('line', {
          cur: range(compared.periods.cur),
          prev: range(compared.periods.prev),
          count: compared.samePrompts,
        })
      : t(compared.state, { prev: range(compared.periods.prev) });
  return (
    <p
      data-slot="compared-line"
      role="status"
      className={cn('text-xs text-muted-foreground', pending && 'invisible')}
    >
      {text}
      {compared?.state === 'ok' && perDay(compared.periods) && ` ${t('perDay')}`}
      {compared?.state === 'ok' && (
        <span className="ms-1.5 inline-flex align-middle">
          <InfoTip content={t('tip')} />
        </span>
      )}
    </p>
  );
}
