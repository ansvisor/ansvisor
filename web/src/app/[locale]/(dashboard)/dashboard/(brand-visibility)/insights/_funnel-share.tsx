'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import type { FunnelShare, FunnelStageShare } from '@/lib/insights-funnel';
import { changeFrom, changeWords, TONE_TEXT, type Change } from './kpi-format';

/**
 * "Share of funnel" (development plan 03), as in the mockup: Learn, Compare
 * and Choose, each with your share of the brand mentions and the stage's
 * leader's, the gap to the leader, a line on Choose (the stage closest to a
 * purchase), and the prompts with no stage yet. Beside your share, its
 * change in points against the previous period, when both can be compared.
 */
export function FunnelShareCard({
  share,
  names,
  filter,
  compared = false,
  className,
}: {
  share: FunnelShare;
  /** Competitor names by id; one not found is "A competitor". */
  names: Record<string, string>;
  /** The page's AI model filter again, at the card's top right. */
  filter?: React.ReactNode;
  /** The change is against a period the person chose (#4236), not the previous one. */
  compared?: boolean;
  className?: string;
}) {
  const t = useTranslations('insights.funnel');
  const tCompare = useTranslations('insights.compareWith');
  const words = changeWords(useTranslations('metrics.change'));
  const locale = useLocale();
  const f = numberFormat(locale);
  const nameOf = (id: string) => names[id] ?? t('aCompetitor');
  const choose = share.stages.find((s) => s.stage === 'choose');
  // A column for the change on every bar when any stage has one, so the bars line up.
  const withChange = share.stages.some((s) => s.change !== null);
  // What the share was in the previous period (#3815): "was 11%", short for the column.
  const changeOf = (share: number, change: number | null): Change | null =>
    changeFrom(share, change, words, { percent: true, short: true, locale });

  const status = (s: FunnelStageShare) => {
    switch (s.status) {
      case 'lead':
        return { text: t('lead'), className: TONE_TEXT.good };
      case 'behind':
        // The two shares are on the bars below: no gap in points here (#3815).
        return { text: t('behind'), className: TONE_TEXT.bad };
      case 'lowSample':
        return { text: t('lowSample'), className: 'font-normal text-muted-foreground' };
      default:
        return { text: t('none'), className: 'font-normal text-muted-foreground' };
    }
  };

  return (
    <Card className={className} data-slot="funnel-share">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
          <div className="flex min-w-0 items-center gap-1.5">
            {filter}
            <CardImage card="share-of-funnel" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2">
          {share.stages.map((s) => {
            const shown = status(s);
            return (
              <li
                key={s.stage}
                data-stage={s.stage}
                className="flex flex-col gap-2 rounded-lg border px-3 py-2.5"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    <span className="text-sm font-medium">
                      {t('stageLabel', {
                        name: t(`stage.${s.stage}.name`),
                        code: t(`stage.${s.stage}.code`),
                      })}
                    </span>
                    <span className="ms-1.5 text-xs text-muted-foreground">
                      {t('prompts', { count: s.prompts })}
                    </span>
                  </span>
                  <span
                    data-slot="funnel-status"
                    className={cn('shrink-0 text-xs font-semibold tabular-nums', shown.className)}
                  >
                    {shown.text}
                  </span>
                </div>
                <p className="-mt-1.5 text-xs text-muted-foreground">
                  {t(`stage.${s.stage}.hint`)}
                </p>
                {s.you !== null && (
                  // Too few answers to read much into: shown, but faded.
                  <div
                    className={cn(
                      'flex flex-col gap-1.5',
                      s.status === 'lowSample' && 'opacity-50',
                    )}
                  >
                    <ShareBar
                      label={t('you')}
                      share={s.you}
                      text={f.percent(s.you, 1)}
                      own
                      change={withChange ? changeOf(s.you, s.change) : undefined}
                    />
                    {s.leader && (
                      <ShareBar
                        label={nameOf(s.leader.competitorId)}
                        share={s.leader.share}
                        text={f.percent(s.leader.share, 1)}
                        change={withChange ? null : undefined}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {choose?.status === 'behind' && choose.leader && (
          <p className="text-sm">
            {t('chooseBehind', {
              them: f.percent(choose.leader.share, 1),
              you: f.percent(choose.you ?? 0, 1),
              leader: nameOf(choose.leader.competitorId),
            })}
          </p>
        )}
        {choose?.status === 'lead' && <p className="text-sm">{t('chooseLead')}</p>}
        {withChange && (
          <p className="text-xs text-muted-foreground">
            {compared ? tCompare('funnelNote') : t('changeNote')}
          </p>
        )}
        {share.unstagedPrompts > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('unstaged', { count: share.unstagedPrompts })}
          </p>
        )}
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium transition-colors hover:text-foreground">
            {t('howTitle')}
          </summary>
          <p className="mt-1.5 leading-relaxed">{t('how')}</p>
        </details>
      </CardContent>
    </Card>
  );
}

/**
 * One brand's share at a stage: its name, a bar and the share, then the
 * change column when the card has one (`change` undefined: no column; null:
 * an empty one).
 */
function ShareBar({
  label,
  share,
  text,
  own = false,
  change,
}: {
  label: string;
  share: number;
  text: string;
  own?: boolean;
  change?: Change | null;
}) {
  return (
    <div className="flex items-center gap-2 text-xs" data-slot="funnel-bar">
      <span className={cn('w-24 shrink-0 truncate', own && 'font-medium')} title={label}>
        {label}
      </span>
      <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span
          className={cn(
            'absolute inset-y-0 start-0 rounded-full',
            own ? 'bg-foreground' : 'bg-muted-foreground/50',
          )}
          style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
        />
      </span>
      <span className="w-12 shrink-0 text-end font-semibold tabular-nums">{text}</span>
      {change !== undefined && (
        <span
          data-slot="funnel-change"
          className={cn('w-16 shrink-0 text-end tabular-nums', change && TONE_TEXT[change.tone])}
        >
          {change?.text}
        </span>
      )}
    </div>
  );
}
