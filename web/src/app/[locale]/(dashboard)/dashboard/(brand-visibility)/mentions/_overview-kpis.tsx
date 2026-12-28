'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Layers, MessageCircle, Percent, Smile } from 'lucide-react';
import { CardImageRow } from '@/components/card-image';
import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { numberFormat } from '@/lib/number-format';
import { wholeNet } from '@/lib/mentions-headline';
import {
  changeBasis,
  isLowSample,
  LOW_SAMPLE_MENTIONS,
  mentionRate,
  mentionTrend,
  relativeChange,
  sentimentSplit,
  type MentionsOverview,
} from '@/lib/mentions-overview';
import { MetricCard } from '../insights/_kpi-cards';
import { signedValue, upIsGood } from '../insights/kpi-format';
import { cn } from '@/lib/utils';
import { SentimentLegend, SentimentSplitBar } from './_sentiment-split';

/** A share as a bar where the Insights cards draw their sparkline. */
function ShareBar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="img"
      aria-label={label}
      className="my-[9px] h-1.5 overflow-hidden rounded-full bg-muted"
    >
      <div className="h-full rounded-full bg-foreground/60" style={{ width: `${value}%` }} />
    </div>
  );
}

/**
 * The Overview's KPI cards (MS-06), as in the mockup: Total mentions (every
 * time a response names the brand, as on Insights), Mention rate, Prompts with
 * mentions and Net sentiment with its split and n. Each
 * change is against the window of the same length before; a rate taken over
 * fewer than 20 responses is a "Low sample" and shows no change. A brand
 * whose figures are old (`stale`, lib/brand-freshness) shows none either.
 * Without Net sentiment when staff turned the brand's sentiment off (00622).
 */
export function OverviewKpis({
  overview,
  brand,
  stale = false,
}: {
  overview: MentionsOverview;
  brand: string;
  stale?: boolean;
}) {
  const t = useTranslations('mentions.overview.kpi');
  const locale = useLocale();
  const sentimentShown = useSentimentShown();
  const f = numberFormat(locale);
  const { current: cur } = overview;
  // Every change is taken on the prompts both windows answered, as Insights
  // takes its changes (changeBasis); the values are the whole window's.
  const { current: base, previous: prev } = changeBasis(overview);
  const trend = mentionTrend(overview);
  const round = (n: number | null, digits = 0) =>
    n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits;

  const rate = mentionRate(cur);
  const baseRate = mentionRate(base);
  const prevRate = mentionRate(prev);
  const lowAnswers = cur.answers < LOW_SAMPLE_MENTIONS;
  // A change also needs both shared windows to clear the floor, as the
  // summary line's does (mentions-headline.ts), each over its own sample:
  // the rate's is the responses, the net's the responses naming the brand.
  const rateChangeLow =
    lowAnswers || base.answers < LOW_SAMPLE_MENTIONS || prev.answers < LOW_SAMPLE_MENTIONS;
  const netChangeLow = isLowSample(cur) || isLowSample(base) || isLowSample(prev);
  const net = wholeNet(cur);
  const baseNet = wholeNet(base);
  const prevNet = wholeNet(prev);
  const split = sentimentSplit(cur);
  // Old figures moved against nothing new: no card shows a change.
  const changeOf = <T,>(delta: T): T | null => (stale ? null : delta);
  const promptShare = cur.prompts > 0 ? (cur.promptsWithMentions * 100) / cur.prompts : 0;

  // The sum behind each number, in its (?): the same figures as on the cards.
  const share = (part: number, whole: number) => f.percent((part * 100) / whole, 1);
  const math = (lines: string[] | null) => lines && { title: t('math.title'), lines };
  const named = f.number(cur.mentions);
  const tenth = (n: number) => Math.round(n * 10) / 10;

  return (
    <CardImageRow
      card="mentions-figures"
      className={cn('grid grid-cols-2 gap-3', sentimentShown ? 'xl:grid-cols-4' : 'xl:grid-cols-3')}
    >
      <MetricCard
        main
        label={t('totalMentions')}
        tooltip={t('totalMentionsTip', { brand })}
        math={math(
          cur.mentions > 0
            ? [
                t('math.average', {
                  times: f.number(cur.occurrences),
                  count: named,
                  average: f.number(tenth(cur.occurrences / cur.mentions)),
                }),
              ]
            : null,
        )}
        icon={MessageCircle}
        // Every time a response names the brand, as Insights counts mentions.
        value={f.number(cur.occurrences)}
        delta={changeOf(
          upIsGood(round(relativeChange(base.occurrences, prev.occurrences)), {
            percent: true,
            locale,
          }),
        )}
        sub={t('totalMentionsSub', { count: cur.mentions })}
        spark={trend.map((d) => d.occurrences)}
      />
      <MetricCard
        label={t('mentionRate')}
        tooltip={t('mentionRateTip', { brand })}
        math={math(
          cur.answers > 0
            ? [
                t('math.rate', {
                  part: named,
                  count: f.number(cur.answers),
                  percent: share(cur.mentions, cur.answers),
                }),
              ]
            : null,
        )}
        icon={Percent}
        value={rate === null ? '—' : f.percent(rate, 1)}
        delta={
          rateChangeLow || rate === null || baseRate === null || prevRate === null
            ? null
            : changeOf(upIsGood(round(baseRate - prevRate, 1), { locale }))
        }
        sub={
          rate !== null && lowAnswers
            ? t('lowSample', { count: cur.answers })
            : t('mentionRateSub', { named, count: f.number(cur.answers) })
        }
        spark={trend.map((d) => d.rate)}
      />
      <MetricCard
        label={t('promptsWithMentions')}
        tooltip={t('promptsWithMentionsTip', { brand })}
        math={math(
          cur.prompts > 0
            ? [
                t('math.prompts', {
                  part: f.number(cur.promptsWithMentions),
                  count: f.number(cur.prompts),
                  percent: share(cur.promptsWithMentions, cur.prompts),
                }),
              ]
            : null,
        )}
        icon={Layers}
        value={f.number(cur.promptsWithMentions)}
        delta={changeOf(
          upIsGood(round(relativeChange(base.promptsWithMentions, prev.promptsWithMentions)), {
            percent: true,
            locale,
          }),
        )}
        sub={t('promptsWithMentionsSub', { count: f.number(cur.prompts) })}
        footer={
          <ShareBar
            value={promptShare}
            label={`${f.number(cur.promptsWithMentions)} ${t('promptsWithMentionsSub', {
              count: f.number(cur.prompts),
            })}`}
          />
        }
      />
      {sentimentShown && (
        <MetricCard
          label={t('netSentiment')}
          tooltip={t('netSentimentTip', { brand })}
          math={math(
            split && net !== null
              ? [
                  ...(['positive', 'negative'] as const).map((tone) =>
                    t(`math.${tone}`, {
                      part: f.number(cur[tone]),
                      count: named,
                      percent: share(cur[tone], cur.mentions),
                    }),
                  ),
                  t('math.net', {
                    positive: f.number(tenth(split.positive)),
                    negative: f.number(tenth(split.negative)),
                    difference: f.number(tenth(tenth(split.positive) - tenth(split.negative))),
                    net: signedValue(net, locale),
                  }),
                ]
              : null,
          )}
          icon={Smile}
          value={net === null ? '—' : signedValue(net, locale)}
          delta={
            netChangeLow || net === null || baseNet === null || prevNet === null
              ? null
              : changeOf(upIsGood(baseNet - prevNet, { locale }))
          }
          sub={
            split === null ? null : isLowSample(cur) ? (
              t('lowSample', { count: cur.mentions })
            ) : (
              <SentimentLegend split={split} />
            )
          }
          footer={
            split ? (
              <SentimentSplitBar split={split} className="my-[9px]" />
            ) : (
              <div className="h-6" />
            )
          }
        />
      )}
    </CardImageRow>
  );
}
