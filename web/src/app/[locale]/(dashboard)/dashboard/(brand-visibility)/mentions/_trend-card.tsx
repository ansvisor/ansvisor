'use client';

import { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { mentionTrend, type MentionsOverview } from '@/lib/mentions-overview';
import type { TrendMetric } from './_trend-chart';

const MentionTrendChart = dynamic(() => import('./_trend-chart').then((m) => m.MentionTrendChart), {
  ssr: false,
  loading: () => <Skeleton className="h-[220px] w-full" />,
});

const METRICS: TrendMetric[] = ['mentions', 'rate', 'net'];
/** Without Net sentiment, when staff turned the brand's sentiment off (00622). */
const METRICS_WITHOUT_SENTIMENT: TrendMetric[] = ['mentions', 'rate'];

/**
 * "Mentions & sentiment over time" (MS-06): Mentions, Mention rate or Net
 * sentiment per day. The 24h view is read from the answers, not whole days,
 * so it has no trend to draw. Mentions over time only when staff turned the
 * brand's sentiment off (00622).
 */
export function TrendCard({
  overview,
  className,
}: {
  overview: MentionsOverview;
  className?: string;
}) {
  const t = useTranslations('mentions.overview.trend');
  const sentimentShown = useSentimentShown();
  const metrics = sentimentShown ? METRICS : METRICS_WITHOUT_SENTIMENT;
  const [chosen, setMetric] = useState<TrendMetric>('mentions');
  const metric = metrics.includes(chosen) ? chosen : 'mentions';
  const title = sentimentShown ? t('title') : t('titleWithoutSentiment');
  const days = mentionTrend(overview);
  const chartRef = useRef<HTMLDivElement>(null);
  const drawable = overview.window.source === 'days' && days.length >= 2;

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-1">
          <CardTitle className="text-sm font-medium">{title}</CardTitle>
          <AskAboutThis reference={{ type: 'chart', id: 'mentions-trend', label: title }} />
        </div>
        {drawable && (
          <div className="flex items-center gap-1.5">
            <div
              className="flex overflow-hidden rounded-md border"
              role="group"
              aria-label={t('metricLabel')}
            >
              {metrics.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMetric(m)}
                  aria-pressed={metric === m}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    metric === m
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-card text-foreground hover:bg-muted',
                  )}
                >
                  {t(m)}
                </button>
              ))}
            </div>
            <CardImage card="mentions-trend" chartRef={chartRef} />
          </div>
        )}
      </CardHeader>
      <CardContent>
        {drawable ? (
          <div ref={chartRef}>
            <MentionTrendChart days={days} metric={metric} />
          </div>
        ) : (
          <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
            {t('tooShort')}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
