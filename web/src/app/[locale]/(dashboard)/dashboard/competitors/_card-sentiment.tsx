'use client';

import { useLocale, useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import type { ToneSplit } from '@/lib/competitors/sentiment';

/** Each tone's colour, in both themes, as on Mentions; neutral stays grey. */
const TONE_FILL = {
  positive: 'bg-emerald-500 dark:bg-emerald-400',
  neutral: 'bg-muted-foreground/30',
  negative: 'bg-red-500 dark:bg-red-400',
} as const;

const TONES = ['positive', 'neutral', 'negative'] as const;

/**
 * A card's tone (the owner's mockup, 24 Dec 2026): a short bar, then each
 * tone's share. The legend words sit once in the list's header, so the card
 * keeps to swatches and numbers, which wrap as whole items, never letters.
 */
export function CardSentiment({ split }: { split: ToneSplit }) {
  const t = useTranslations('competitors.sentiment');
  const percent = new Intl.NumberFormat(useLocale(), { style: 'percent' });
  const share = (tone: (typeof TONES)[number]) => percent.format(split[tone] / 100);
  return (
    <div
      data-slot="card-sentiment"
      className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground tabular-nums"
      title={t('cardTip', { n: split.n })}
    >
      <div
        role="img"
        aria-label={t('splitLabel', {
          positive: share('positive'),
          neutral: share('neutral'),
          negative: share('negative'),
          n: split.n,
        })}
        className="flex h-1.5 w-16 max-w-full shrink-0 overflow-hidden rounded-full bg-muted"
      >
        {TONES.map((tone) => (
          <span
            key={tone}
            className={cn('h-full', TONE_FILL[tone])}
            style={{ width: `${split[tone]}%` }}
          />
        ))}
      </div>
      <span aria-hidden className="inline-flex items-center gap-2">
        {TONES.map((tone) => (
          <span key={tone} className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className={cn('h-1.5 w-1.5 rounded-[2px]', TONE_FILL[tone])} />
            {share(tone)}
          </span>
        ))}
      </span>
    </div>
  );
}

/** A card's tone on its way: its row, laid out but not shown, so the card doesn't grow when it comes. */
export function CardSentimentPlaceholder() {
  return (
    <div data-slot="card-sentiment-loading" aria-hidden className="invisible">
      <CardSentiment split={{ positive: 60, neutral: 30, negative: 10, n: 1 }} />
    </div>
  );
}

/** The list header's key to the cards' bars, the details behind the (i). */
export function SentimentKey() {
  const t = useTranslations('competitors.sentiment');
  return (
    <div
      data-slot="sentiment-key"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground"
    >
      <span className="font-medium text-foreground">{t('label')}</span>
      {TONES.map((tone) => (
        <span key={tone} className="inline-flex items-center gap-1 whitespace-nowrap">
          <span aria-hidden className={cn('h-2 w-2 rounded-[2px]', TONE_FILL[tone])} />
          {t(tone)}
        </span>
      ))}
      <InfoTip label={t('infoLabel')} text={t('info')} />
    </div>
  );
}
