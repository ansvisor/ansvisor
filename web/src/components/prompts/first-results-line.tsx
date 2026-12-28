'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { Sparkles } from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import type { FirstResults } from '@/lib/first-results';
import type { RivalLead } from '@/lib/rival-leads';

/**
 * In a brand's first days, the line above Tracked Prompts once its first run
 * is done, where the "arriving" line was: "10 prompts × 4 platforms = 40
 * answers. You're in 17 of them. Profound is ahead of you on 14 prompts. Show these 14
 * prompts". Showing them picks that competitor in the table's Competitor
 * filter; the line follows whichever is picked there, until Show all.
 */
export function FirstResultsLine({
  results,
  rivalId,
  onShow,
  onShowAll,
}: {
  results: FirstResults;
  /** The competitor picked in the filter; null for all. */
  rivalId: string | null;
  onShow: (rival: RivalLead) => void;
  onShowAll: () => void;
}) {
  const t = useTranslations('prompts.firstResults');
  const format = useFormatter();
  const { due } = results;
  const all = results.answers >= due.answers;
  const line = [
    due.platforms === null
      ? t('dueMixed', { prompts: due.prompts, answers: due.answers })
      : t('due', { prompts: due.prompts, platforms: due.platforms, answers: due.answers }),
    all
      ? t('allIn', { mentioned: format.number(results.answersWithBrand) })
      : t('soFar', {
          answers: format.number(results.answers),
          mentioned: format.number(results.answersWithBrand),
        }),
  ].join(' ');
  const picked = results.rivals.find((r) => r.id === rivalId);
  const showing = picked !== undefined;
  const rival = picked ?? results.topRival;
  const count = rival?.promptIds.length ?? 0;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
    >
      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-medium tabular-nums">{line}</span>{' '}
        {rival && showing && (
          <span className="text-muted-foreground">{t('showing', { count, name: rival.name })}</span>
        )}
        {rival && !showing && (
          <span className="text-muted-foreground">{t('rival', { count, name: rival.name })}</span>
        )}{' '}
        {rival && (
          <button
            type="button"
            className="font-medium underline underline-offset-4 hover:text-foreground"
            onClick={() => (showing ? onShowAll() : onShow(rival))}
          >
            {showing ? t('showAll') : t('show', { count })}
          </button>
        )}
      </p>
      <InfoTip label={line} text={t('info')} />
    </div>
  );
}
