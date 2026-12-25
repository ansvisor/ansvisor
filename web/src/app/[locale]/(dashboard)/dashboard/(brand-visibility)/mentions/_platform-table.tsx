'use client';

import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { AskAboutThis } from '@/components/chat/panel/ask-about-this';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { numberFormat } from '@/lib/number-format';
import {
  mentionPlatformLabel,
  platformDisagreement,
  platformNetChange,
  wholeNet,
} from '@/lib/mentions-headline';
import {
  isLowSample,
  mentionRate,
  sentimentSplit,
  type MentionPlatformRow,
} from '@/lib/mentions-overview';
import { arrowChange, signedValue, TONE_TEXT } from '../insights/kpi-format';
import { SentimentSplitBar } from './_sentiment-split';

/**
 * "By AI platform" (MS-06), as in the mockup: per platform, Mentions, Mention
 * rate, the sentiment split and Net sentiment with its change. A platform
 * with negative net sentiment is tinted, and a note says when platforms
 * disagree. Fewer than 20 mentions is a "Low sample": no change, no tint.
 * A brand whose figures are old (`stale`, lib/brand-freshness) shows no change.
 * Without the sentiment columns, tint and note when staff turned the brand's
 * sentiment off (00622).
 */
export function PlatformTable({
  rows,
  className,
  stale = false,
}: {
  rows: MentionPlatformRow[];
  className?: string;
  stale?: boolean;
}) {
  const t = useTranslations('mentions.overview.platforms');
  const locale = useLocale();
  const f = numberFormat(locale);
  const sentimentShown = useSentimentShown();
  // Platforms answered only in the window before have nothing to show now.
  const shown = rows.filter((r) => r.answers > 0);
  const disagreement = sentimentShown ? platformDisagreement(shown) : null;

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center gap-1 pb-2">
        <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
        <AskAboutThis
          reference={{ type: 'table', id: 'mentions-by-platform', label: t('title') }}
        />
        <CardImage card="mentions-by-platform" className="ms-auto" />
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm" aria-label={t('tableLabel')}>
          <thead>
            <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pe-3 text-start font-medium">{t('platform')}</th>
              <th className="w-20 px-2 py-2 text-end font-medium">{t('mentions')}</th>
              <th className="w-16 px-2 py-2 text-end font-medium">{t('rate')}</th>
              {sentimentShown && (
                <>
                  <th className="w-[30%] px-2 py-2 text-start font-medium">{t('sentiment')}</th>
                  <th className="w-24 py-2 ps-2 text-end font-medium">{t('net')}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const rate = mentionRate(row);
              const split = sentimentSplit(row);
              const net = wholeNet(row);
              const low = isLowSample(row);
              const change = stale ? null : arrowChange(platformNetChange(row), locale);
              const negative = sentimentShown && !low && net !== null && net < 0;
              return (
                <tr
                  key={row.platform}
                  className={cn(
                    'border-b last:border-b-0',
                    negative && 'bg-red-50 dark:bg-red-950/30',
                  )}
                >
                  <td className="py-2.5 pe-3 font-medium">
                    <span className="inline-flex items-center gap-2 whitespace-nowrap">
                      <AIProviderAvatar
                        provider={resolveAIProvider(row.platform, row.platform)}
                        className="h-5 w-5"
                      />
                      {mentionPlatformLabel(row.platform)}
                    </span>
                    {negative && <span className="sr-only"> ({t('negativeNet')})</span>}
                  </td>
                  {/* Every time it names the brand, as Total mentions counts them. */}
                  <td className="px-2 py-2.5 text-end tabular-nums">{f.number(row.occurrences)}</td>
                  <td className="px-2 py-2.5 text-end tabular-nums">
                    {rate === null ? '—' : f.percent(rate, 0)}
                  </td>
                  {sentimentShown && (
                    <>
                      <td className="px-2 py-2.5">
                        {split ? (
                          <SentimentSplitBar split={split} />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2.5 ps-2 text-end tabular-nums">
                        {net === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="inline-flex flex-col items-end leading-tight">
                            <span
                              className={cn(
                                'font-semibold',
                                low
                                  ? 'text-muted-foreground'
                                  : TONE_TEXT[net > 0 ? 'good' : net < 0 ? 'bad' : 'neutral'],
                              )}
                            >
                              {signedValue(net, locale)}
                              {change && (
                                <span
                                  className={cn(
                                    'ms-1 text-[11px] font-medium',
                                    TONE_TEXT[change.tone],
                                  )}
                                >
                                  {change.text}
                                </span>
                              )}
                            </span>
                            {low && (
                              <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                                {t('lowSample')}
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {disagreement && (
          <p className="mt-3 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {t('disagree', {
              high: mentionPlatformLabel(disagreement.high.platform),
              highNet: signedValue(disagreement.high.net, locale),
              low: mentionPlatformLabel(disagreement.low.platform),
              lowNet: signedValue(disagreement.low.net, locale),
            })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
