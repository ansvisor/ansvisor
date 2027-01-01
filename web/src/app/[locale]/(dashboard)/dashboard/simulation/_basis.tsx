'use client';

import { useTranslations } from 'next-intl';
import { DemandBars } from '@/components/prompts/demand-bars';
import { basisGroups, type BasisById, type PromptBasis } from '@/lib/simulation/basis';
import type { PromptOriginId } from '@/lib/prompt-origin';
import type { ResultRow, ResultStage } from '@/lib/simulation/results';
import { cn } from '@/lib/utils';
import { usePromptOriginText } from '../prompts/_source-cell';
import { ResultCard, usePercent } from './_result-parts';

/** A source as Tracked Prompts names it; one nobody recorded says so. */
export function useSourceName() {
  const t = useTranslations('simulation.basis');
  const { name } = usePromptOriginText();
  return (source: PromptOriginId) => (source === 'unknown' ? t('notRecorded') : name(source));
}

/** Filled for a basis, hollow for a guess; the words beside it say the same. */
function Dot({ asked }: { asked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-2 shrink-0 rounded-full border',
        asked
          ? 'border-emerald-600 bg-emerald-600 dark:border-emerald-500 dark:bg-emerald-500'
          : 'border-muted-foreground',
      )}
    />
  );
}

/** Whether a prompt has a basis, in a word. */
export function BasisMark({ basis }: { basis: PromptBasis | undefined }) {
  const t = useTranslations('simulation.basis');
  if (!basis) return null;
  return (
    <span className="flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
      <Dot asked={basis.asked} />
      {t(basis.asked ? 'asked' : 'guess')}
    </span>
  );
}

/** What a prompt is based on: where it came from, and how much Google is asked for it. */
export function BasisLine({ basis }: { basis: PromptBasis | undefined }) {
  const t = useTranslations('simulation.basis');
  const tLevel = useTranslations('promptDemand.level');
  const sourceName = useSourceName();
  if (!basis) return null;
  const { asked, source, demand } = basis;
  return (
    <span
      data-basis={asked ? 'asked' : 'guess'}
      className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Dot asked={asked} />
        <span className="min-w-0 break-words">
          <span className={cn(asked && 'font-medium text-foreground')}>
            {t(asked ? 'asked' : 'guess')}
          </span>
          {' · '}
          {sourceName(source)}
        </span>
      </span>
      <span className="flex items-center gap-1.5">
        {typeof demand === 'object' && (
          // The words say it.
          <span aria-hidden className="flex">
            <DemandBars bars={demand.bars} />
          </span>
        )}
        {typeof demand === 'object'
          ? t('demand', { level: tLevel(demand.level) })
          : t(demand === 'none' ? 'noSearches' : 'unmeasured')}
      </span>
    </span>
  );
}

/** Which of a stage's results to look at first; nothing unless it has prompts of both kinds. */
export function BasisCard({
  stage,
  rows,
  bases,
}: {
  stage: ResultStage;
  rows: ResultRow[];
  bases: BasisById;
}) {
  const t = useTranslations('simulation');
  const percent = usePercent();
  const groups = basisGroups(rows, bases);
  if (!groups.length) return null;
  return (
    <ResultCard image="simulation-basis" title={t('basis.cardTitle')} hint={t('basis.about')}>
      <ul className="divide-y">
        {groups.map(({ asked, prompts, share }) => (
          <li
            key={String(asked)}
            className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
          >
            <span className="min-w-0">
              <span className="flex items-baseline gap-2 font-medium">
                <Dot asked={asked} />
                <span className="min-w-0 break-words">
                  {t(asked ? 'basis.askedPrompts' : 'basis.guessPrompts', { count: prompts })}
                </span>
              </span>
              <span className="block ps-4 text-muted-foreground">
                {t(asked ? 'basis.askedNote' : 'basis.guessNote')}
              </span>
            </span>
            <span className="shrink-0 text-lg font-semibold tabular-nums">{percent(share)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted-foreground">{t(`basis.average.${stage}`)}</p>
    </ResultCard>
  );
}
