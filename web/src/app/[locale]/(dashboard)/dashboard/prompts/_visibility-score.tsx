'use client';

import { useTranslations } from 'next-intl';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import { cn } from '@/lib/utils';
import { VISIBILITY_SCORE_WEIGHTS, visibilityScoreParts } from '@/lib/visibility-score';
import { visibilityBarClass, visibilityColorClass } from '@/lib/visibility-tone';

/**
 * A prompt's Visibility score and its bar. Pointed at or pressed, a card says
 * what the score is made of (owner, 29 Dec 2026): "named in 3 of 6 answers"
 * explains a 39.9 that the counts in the next columns don't.
 */
export function VisibilityScore({
  vis,
  avgPosition,
  rangeLabel,
}: {
  vis: PromptVisibilitySummary;
  /** The Positions column's average, when there is one. */
  avgPosition: number | null;
  rangeLabel: string;
}) {
  const t = useTranslations('prompts.scoreCard');
  const score = vis.score ?? 0;
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        aria-label={t('open', { score })}
        data-slot="visibility-score"
        className="inline-flex cursor-help items-center gap-2 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* The number's slot is as wide as the change's, so the bar sits on the
            column's center line and the numbers line up. */}
        <span
          className={cn(
            'w-9 shrink-0 text-end text-sm font-semibold tabular-nums underline decoration-current/40 decoration-dashed underline-offset-4',
            visibilityColorClass(score),
          )}
        >
          {score}
        </span>
        <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-muted">
          <span
            className={cn('block h-full rounded-full', visibilityBarClass(score))}
            style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
          />
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] text-sm">
        <ScoreCard vis={vis} avgPosition={avgPosition} rangeLabel={rangeLabel} />
      </PopoverContent>
    </Popover>
  );
}

function ScoreCard({
  vis,
  avgPosition,
  rangeLabel,
}: {
  vis: PromptVisibilitySummary;
  avgPosition: number | null;
  rangeLabel: string;
}) {
  const t = useTranslations('prompts.scoreCard');
  const tLabels = useTranslations('prompts.columns.labels');
  const parts = visibilityScoreParts({
    answers: vis.runs,
    mentionAnswers: vis.mentionAnswers,
    citationAnswers: vis.citationAnswers,
    positionFactor: vis.positionFactor,
  });
  if (!parts) return null;
  const total = vis.runs;
  const place =
    vis.mentionAnswers === 0
      ? t('placeNone')
      : [
          avgPosition === null ? t('place') : t('placeAverage', { place: avgPosition.toFixed(1) }),
          parts.fewMentions ? t('placeFew') : '',
        ].join(' ');
  const rows = [
    {
      key: 'mention',
      label: tLabels('mentions'),
      points: parts.mention,
      body: t('named', { count: vis.mentionAnswers, total }),
    },
    {
      key: 'citation',
      label: tLabels('citations'),
      points: parts.citation,
      body: t('cited', { count: vis.citationAnswers, total }),
    },
    { key: 'position', label: tLabels('positions'), points: parts.position, body: place },
  ] as const;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <PopoverTitle>{t('title')}</PopoverTitle>
        <span
          className={cn('text-xl font-semibold tabular-nums', visibilityColorClass(vis.score ?? 0))}
        >
          {vis.score ?? 0}
        </span>
      </div>
      <p className="text-[13px] text-muted-foreground">
        {t('over', { count: total, range: rangeLabel })}
      </p>
      <dl className="mt-2">
        {rows.map((row) => (
          <div key={row.key} data-score-part={row.key} className="border-t py-2">
            <dt className="flex items-baseline justify-between gap-3">
              <span>{row.label}</span>
              <span className="font-semibold tabular-nums" dir="ltr">
                {row.points} / {Math.round(100 * VISIBILITY_SCORE_WEIGHTS[row.key])}
              </span>
            </dt>
            <dd className="text-[13px] text-muted-foreground">{row.body}</dd>
          </div>
        ))}
      </dl>
      <p className="rounded-lg bg-muted px-3 py-2 text-[13px]" data-score-gap={parts.gap ?? 'none'}>
        {parts.gap === 'mention'
          ? t('gapNamed', { count: total - vis.mentionAnswers })
          : parts.gap === 'citation'
            ? t('gapCited', { count: total - vis.citationAnswers })
            : t('gapNone')}
      </p>
    </>
  );
}
