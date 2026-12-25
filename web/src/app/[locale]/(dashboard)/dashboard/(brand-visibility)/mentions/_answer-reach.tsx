'use client';

import { CardImage } from '@/components/card-image';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { useLocale, useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { numberFormat } from '@/lib/number-format';
import { answerReach, type MentionsOverview } from '@/lib/mentions-overview';
import { cn } from '@/lib/utils';
import { InfoTip } from '../insights/_kpi-cards';

/** Each part's colour, in both themes; the answers that skip you stay the quietest. */
const FILL = {
  positive: 'bg-emerald-500 dark:bg-emerald-400',
  neutral: 'bg-muted-foreground/30',
  negative: 'bg-red-500 dark:bg-red-400',
  named: 'bg-foreground/70',
  skipped: 'bg-muted',
} as const;

type Part = keyof typeof FILL;

/**
 * "Answers that skip you": every answer in the window as one bar, the ones
 * naming you by tone and then the ones that don't, so the room left to win
 * shows beside what you have. The rival named most often where you aren't
 * comes after. Without sentiment (staff turned it off, 00622) the answers
 * naming you are one part.
 */
export function AnswerReach({
  overview,
  brand,
}: {
  overview: Pick<MentionsOverview, 'current' | 'competitors'>;
  brand: string;
}) {
  const t = useTranslations('mentions.overview.reach');
  const tone = useTranslations('mentions.overview.sentiment');
  const f = numberFormat(useLocale());
  const sentiment = useSentimentShown();
  const reach = answerReach(overview);
  if (!reach) return null;

  const parts: { key: Part; count: number; label: string }[] = [
    ...(sentiment
      ? (['positive', 'neutral', 'negative'] as const).map((key) => ({
          key,
          count: reach[key],
          label: tone(key),
        }))
      : [{ key: 'named' as const, count: reach.named, label: t('namesYou') }]),
    { key: 'skipped', count: reach.skipped, label: t('skipYou') },
  ];
  const share = (count: number) => (count * 100) / reach.answers;

  return (
    <Card data-slot="answer-reach">
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h3 data-slot="card-title" className="text-sm font-semibold">
            {t('title', { share: f.percent(share(reach.named), 0) })}
          </h3>
          <span className="text-xs text-muted-foreground">
            {t('of', { named: f.number(reach.named), answers: f.number(reach.answers) })}
          </span>
          <InfoTip content={t('tip', { brand })} />
          <CardImage card="answers-that-name-you" className="ms-auto" />
        </div>
        <div
          role="img"
          aria-label={t('barLabel', {
            named: f.number(reach.named),
            skipped: f.number(reach.skipped),
            answers: f.number(reach.answers),
          })}
          className="flex h-3 overflow-hidden rounded-full bg-muted"
        >
          {parts.map(({ key, count }) =>
            count > 0 ? (
              <span
                key={key}
                data-part={key}
                className={cn(
                  'h-full',
                  FILL[key],
                  key === 'skipped' && 'border-s border-background',
                )}
                style={{ width: `${share(count)}%` }}
              />
            ) : null,
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {parts.map(({ key, count, label }) => (
            <span
              key={key}
              data-legend={key}
              className={cn(
                'inline-flex items-center gap-1.5',
                key === 'skipped' && 'border-s ps-4 text-foreground',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'h-2 w-2 rounded-[2px]',
                  FILL[key],
                  key === 'skipped' && 'ring-1 ring-border',
                )}
              />
              <span className={cn(key === 'skipped' && 'font-medium')}>{label}</span>
              <span className="tabular-nums">{f.number(count)}</span>
              {key === 'skipped' && reach.rival && (
                <span data-slot="reach-rival" className="text-muted-foreground">
                  {' · '}
                  {t('rivalIn', {
                    rival: reach.rival.name,
                    count: reach.rival.answers,
                    shown: f.number(reach.rival.answers),
                  })}
                </span>
              )}
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
