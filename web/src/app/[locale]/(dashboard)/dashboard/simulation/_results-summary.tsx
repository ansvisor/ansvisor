'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import type { StageSummary } from '@/lib/simulation/results';
import { headlineText, readByText, wordedReason } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { ResultCard, ShareBars, WHO_COLORS, WholeBar } from './_result-parts';

/** Whom the agents of a stage ended up with, in counts of decisions. */
export function WhoCard({ summary }: { summary: StageSummary }) {
  const t = useTranslations('simulation');
  const format = useFormatter();
  const number = (n: number) => format.number(n);
  const { stage, own, decisions, rivals, others, nobody } = summary;
  const parts = [
    { id: 'own', label: t('results.you'), times: own, color: WHO_COLORS.own },
    ...rivals.map(({ name, times }, i) => ({
      id: `rival ${name}`,
      label: name,
      times,
      color: WHO_COLORS.rivals[i] ?? WHO_COLORS.others,
    })),
    ...(others
      ? [{ id: 'others', label: t('results.others'), times: others, color: WHO_COLORS.others }]
      : []),
    ...(nobody
      ? [
          {
            id: 'nobody',
            label: t('results.outcomes.nobody'),
            times: nobody,
            color: WHO_COLORS.nobody,
          },
        ]
      : []),
  ];
  return (
    <ResultCard
      image="simulation-who"
      title={t(`results.${stage}.who`)}
      hint={stage === 'bofu' ? undefined : t('results.several')}
    >
      <div className="@container space-y-4">
        <div className="space-y-0.5">
          <p className="flex items-center gap-1.5 text-lg font-semibold">
            <span>{headlineText(t, summary, number)}</span>
            <InfoTip label={t(`results.${stage}.question`)} text={t('results.headlineHelp')} />
          </p>
          <p className="text-muted-foreground">{readByText(t, summary)}</p>
        </div>
        {stage === 'bofu' ? (
          // Each decision went to one of them, so together they make one whole.
          <WholeBar parts={parts} />
        ) : (
          <ul className="space-y-2.5">
            {parts
              // Added up, several of them can come to more than every decision.
              .filter((part) => part.id !== 'others')
              .map((part) => (
                <li
                  key={part.id}
                  className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-x-3 gap-y-1 @md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_4rem]"
                >
                  <span
                    className={cn(
                      'col-span-2 break-words @md:col-span-1',
                      part.id === 'own' && 'font-medium',
                    )}
                  >
                    <bdi>{part.label}</bdi>
                  </span>
                  <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
                    <span
                      className={cn('block h-full rounded-full', part.color)}
                      style={{ width: `${Math.min(100, (100 * part.times) / decisions)}%` }}
                    />
                  </span>
                  <span className="text-end font-medium tabular-nums">{number(part.times)}</span>
                </li>
              ))}
          </ul>
        )}
      </div>
    </ResultCard>
  );
}

/** The most common reasons why not the brand; nothing where it always came out. */
export function WhyCard({ summary: { missed, reasons } }: { summary: StageSummary }) {
  const t = useTranslations('simulation');
  if (!missed || !reasons.length) return null;
  return (
    <ResultCard
      image="simulation-why"
      title={t('results.learnWhy')}
      hint={t('results.topicWhyHelp')}
    >
      <ShareBars
        bars={reasons.map((r) => ({
          id: `${r.key}:${r.need ?? ''}`,
          label: wordedReason(t, r),
          share: (100 * r.count) / missed,
        }))}
      />
    </ResultCard>
  );
}
