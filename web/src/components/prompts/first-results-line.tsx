'use client';

import { useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import type { RangeAnswers } from '@/lib/first-results';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type { RivalLead } from '@/lib/rival-leads';

/**
 * In full up to a million, then "1.2M", so the line keeps to one row. Turkish
 * writes "1,2m" here (owner, 29 Dec 2026), shorter than its "1,2 Mn".
 */
const count = (n: number) =>
  n >= 1_000_000 ? formatCompactNumber(n).replace(/\sMn$/, 'm') : formatNumber(n);

/**
 * The line above Tracked Prompts, over the page's dates: "1,250 prompts × 3
 * platforms × 7d = 26,250 answers. You're in 6,670 of them. Profound is
 * ahead of you on 14 prompts. Show these 14 prompts". Showing them picks that
 * competitor in the table's Competitor filter; the line follows whichever is
 * picked there, until Show all.
 */
export function FirstResultsLine({
  results,
  period,
  rivals,
  rivalId,
  onShow,
  onShowAll,
}: {
  results: RangeAnswers;
  /** The dates as their button names them: 24 hours, or how many days. */
  period: '24h' | number;
  /** The competitors ahead somewhere in the dates, most prompts first. */
  rivals: readonly RivalLead[];
  /** The competitor picked in the filter; null for all. */
  rivalId: string | null;
  onShow: (rival: RivalLead) => void;
  onShowAll: () => void;
}) {
  const t = useTranslations('prompts.firstResults');
  const { prompts, platforms, answers } = results;
  const promptsText = count(prompts);
  const answersText = count(answers);
  const days = period === '24h' ? 1 : period;
  // Fewer answers than the product (a new brand's first week, a prompt added
  // later): no equals sign. More (asked again by hand, or several times a day):
  // only the total.
  const total =
    platforms === null || answers > prompts * platforms * days
      ? t('sumMixed', { prompts, promptsText, answers, answersText })
      : t(prompts * platforms * days === answers ? 'sum' : 'sumShort', {
          factors: [
            t('countPrompts', { prompts, promptsText }),
            t('countPlatforms', { platforms }),
            period === '24h' ? t('countHours') : t('countDays', { days }),
          ].join(' × '),
          answers: t('countAnswers', { answers, answersText }),
        });
  const line = `${total} ${t('allIn', { mentioned: count(results.answersWithBrand) })}`;
  const picked = rivals.find((r) => r.id === rivalId);
  const showing = picked !== undefined;
  const rival = picked ?? rivals[0];
  const ahead = rival?.promptIds.length ?? 0;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
    >
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-medium tabular-nums">{line}</span>{' '}
        {rival && showing && (
          <span className="text-muted-foreground">
            {t('showing', { count: ahead, name: rival.name })}
          </span>
        )}
        {rival && !showing && (
          <span className="text-muted-foreground">
            {t('rival', { count: ahead, name: rival.name })}
          </span>
        )}{' '}
        {rival && (
          <button
            type="button"
            className="font-medium underline underline-offset-4 hover:text-foreground"
            onClick={() => (showing ? onShowAll() : onShow(rival))}
          >
            {showing ? t('showAll') : t('show', { count: ahead })}
          </button>
        )}
      </p>
      <InfoTip label={line} text={t('info')} />
    </div>
  );
}
