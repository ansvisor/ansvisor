'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { MessageCircleQuestionMark } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTip } from '@/components/settings/info-tip';
import { getTrafficSurvey } from '@/lib/traffic-reads';
import type { TrafficDateWindow } from '@/lib/actions/traffic';
import type { SurveySummary } from '@/lib/traffic-survey';
import { cn } from '@/lib/utils';
import type { Brand } from '@/types';
import { useRangeReady } from './_range-ready';

/**
 * AI Traffic › What the survey says (00613): the answers to the thank-you
 * survey ("How did you hear about us?") in the page's range, each answer's
 * share, how many named an AI assistant and, of those, how many came without
 * a click (their browser had no AI visit on the site). No response rate: see
 * lib/traffic-survey.ts. Without the survey on, and no answers in the range,
 * there is no card.
 */

const bold = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

export function SurveyCard({
  brand,
  dateWindow,
  rangeLabel,
}: {
  brand: Brand;
  dateWindow: TrafficDateWindow;
  /** The page's own words for the range, e.g. "last 7 days". */
  rangeLabel: string;
}) {
  const t = useTranslations('traffic.survey');
  // Asked only while conversions are on too: the card needs their tag.
  const on = brand.conversionsEnabled === true && brand.surveyEnabled === true;
  const key = `${brand.id}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}`;
  // The result carries the range it answers, as the page's other sections do.
  const [loaded, setLoaded] = useState<{ key: string; result: SurveySummary | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getTrafficSurvey(brand.id, dateWindow)
      .then((result) => {
        if (!cancelled) setLoaded({ key, result });
      })
      .catch((err) => {
        // Best effort: the rest of the page doesn't depend on this card.
        console.error('Failed to load the survey answers:', err);
        if (!cancelled) setLoaded({ key, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brand.id, dateWindow, key]);
  useRangeReady('survey', loaded?.key === key);

  const current = loaded?.key === key ? loaded : null;
  const summary = current?.result ?? null;
  if (!on && !(summary && summary.total > 0)) return null;

  return (
    <Card data-slot="survey-card">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle id="ai-survey-title" className="flex items-center gap-1.5 text-sm font-medium">
            <MessageCircleQuestionMark className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t('title')}
            <InfoTip label={t('infoLabel')} text={[t('info'), t('noClickInfo')]} />
          </CardTitle>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge variant="outline" className="text-xs">
              {rangeLabel}
            </Badge>
            {summary && summary.total > 0 && <CardImage card="thank-you-survey" />}
          </div>
        </div>
        {summary && summary.total > 0 && (
          <p className="text-xs text-muted-foreground">{t('answers', { count: summary.total })}</p>
        )}
      </CardHeader>
      <CardContent>
        {!current ? (
          <Skeleton className="h-4 w-56" />
        ) : !summary ? (
          <p className="text-sm text-muted-foreground">{t('failed')}</p>
        ) : summary.total === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <>
            <ul className="space-y-1.5" aria-labelledby="ai-survey-title">
              {summary.rows.map((row) => (
                <li key={row.answer} className="flex items-center gap-3 text-xs">
                  <span className="w-28 shrink-0 truncate">{t(`answerNames.${row.answer}`)}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                    <span
                      className={cn(
                        'block h-full rounded-full',
                        row.ai ? 'bg-violet-500 dark:bg-violet-400' : 'bg-muted-foreground/40',
                      )}
                      style={{ width: `${Math.max(row.share * 100, 1)}%` }}
                    />
                  </span>
                  <span className="w-10 shrink-0 text-end tabular-nums">
                    {t('share', { share: row.share })}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs">
              {summary.ai === 0
                ? t('noAi')
                : t.rich('aiLine', { share: summary.aiShare, count: summary.ai, b: bold })}{' '}
              {summary.ai > 0 && t.rich('noClickLine', { count: summary.noClick, b: bold })}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
