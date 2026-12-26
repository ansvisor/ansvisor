'use client';

import { useSentimentShown } from '@/components/brand-visibility/use-sentiment-shown';
import { Fragment } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AskWhyInChat } from '@/components/brand-visibility/ask-why-in-chat';
import { GoalCard } from '@/components/ui/goal-card';
import { cn } from '@/lib/utils';
import { mentionPlatformLabel, mentionsHeadline } from '@/lib/mentions-headline';
import type { MentionsOverview } from '@/lib/mentions-overview';
import {
  arrowChange,
  dayLabel,
  signedChange,
  signedValue,
  TONE_TEXT,
  type Tone,
} from '../insights/kpi-format';

/** "Oct 16, 9:40 AM": the 24h view's bounds, in local time. */
function momentLabel(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** The window as the summary names it: "Sep 18 – Oct 17", or its moments under two days. */
export function windowRange(w: MentionsOverview['window'], locale: string): string {
  return w.source === 'answers'
    ? `${momentLabel(w.from, locale)} – ${momentLabel(w.to, locale)}`
    : `${dayLabel(w.dayFrom, locale)} – ${dayLabel(w.dayTo, locale)}`;
}

/** The message lookup, as next-intl's `t` for `mentions.overview.headline`. */
type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface HeadlineSentence {
  key: string;
  values: Record<string, string | number>;
  /** The change's colour, for the sentence that has one. */
  tone?: Tone;
}

/**
 * The summary line's sentences as messages, chosen once for the page (with
 * bold and coloured parts) and Copy summary (as plain text), so the two
 * can't drift apart. Without `sentiment` (staff turned the brand's sentiment
 * off, 00622), no Net sentiment and no platform behind its change.
 */
export function headlineSentences(
  overview: MentionsOverview,
  brand: string,
  locale: string,
  t: Translate,
  stale = false,
  sentiment = true,
): HeadlineSentence[] {
  const headline = mentionsHeadline(overview);
  const { net, lowSample, netChange, companions } = headline;
  // A brand whose figures are old (lib/brand-freshness): no change and no mover.
  const mover = stale ? null : headline.mover;
  const { window: w, current } = overview;
  const period = w.source === 'answers' ? t('period24h') : t('period', { days: w.days });
  const change = stale ? null : arrowChange(netChange, locale);
  const sentences: HeadlineSentence[] = [];

  if (net === null) sentences.push({ key: 'noMentions', values: { brand } });
  else if (!sentiment) {
    // Net sentiment and the platform behind its change say nothing here.
  } else if (change) {
    sentences.push({
      key: 'netChange',
      values: { net: signedValue(net, locale), change: change.text, period },
      tone: change.tone,
    });
  } else if (lowSample) {
    sentences.push({
      key: 'netLowSample',
      values: { net: signedValue(net, locale), count: current.mentions },
    });
  } else sentences.push({ key: 'net', values: { net: signedValue(net, locale) } });

  if (mover && sentiment) {
    sentences.push({
      key: mover.change < 0 ? 'moverDown' : 'moverUp',
      values: {
        platform: mentionPlatformLabel(mover.platform),
        change: signedChange(mover.change, locale),
      },
    });
  }
  if (companions.length === 1) {
    sentences.push({ key: 'companionsOne', values: { brand, first: companions[0] } });
  } else if (companions.length > 1) {
    sentences.push({
      key: 'companionsTwo',
      values: { brand, first: companions[0], second: companions[1] },
    });
  }
  return sentences;
}

/**
 * The Overview's summary line (MS-06), as in the mockup: net sentiment and
 * its change, the platform behind most of it, and the brands AI names you
 * beside. Written from the aggregates by a fixed template, never an LLM, and
 * says so with the window and the responses it rests on. At its end (the
 * redesign), "Ask why in Chat" opens Chat's side panel with the question and
 * the line in its box, unsent.
 *
 * It sits on the dark goal card (the owner's call, 5 Dec 2026), as the
 * Visibility summary does with its suggestions hidden; gains stay green and
 * drops red there (their dark: colours).
 */
export function Headline({
  overview,
  brand,
  stale = false,
}: {
  overview: MentionsOverview;
  brand: string;
  /** The brand's figures are old (lib/brand-freshness): the line shows no change. */
  stale?: boolean;
}) {
  const t = useTranslations('mentions.overview.headline');
  const locale = useLocale();
  const sentimentShown = useSentimentShown();
  const b = (chunks: React.ReactNode) => <b className="font-semibold">{chunks}</b>;
  const sentences = headlineSentences(overview, brand, locale, t, stale, sentimentShown);
  // The line as text, as Copy summary writes it.
  const text = sentences
    .map((s) => t.markup(s.key, { ...s.values, b: (chunks) => chunks, tone: (chunks) => chunks }))
    .join(' ');

  return (
    <GoalCard
      aria-label={t('label')}
      data-slot="mentions-headline"
      // As tall as with two lines: a range whose summary is shorter or longer
      // doesn't move the page under it.
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-4 sm:py-3 lg:min-h-[86px]"
    >
      <div className="min-w-0 flex-1 basis-72">
        <p>
          {sentences.map((s, i) => (
            <Fragment key={s.key}>
              {i > 0 && ' '}
              {t.rich(s.key, {
                ...s.values,
                b,
                tone: (chunks) => (
                  <span className={cn('font-medium', TONE_TEXT[s.tone ?? 'neutral'])}>
                    {chunks}
                  </span>
                ),
              })}
            </Fragment>
          ))}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('basis', {
            range: windowRange(overview.window, locale),
            answers: overview.current.answers,
            // As Total mentions counts them: every time a response names the brand.
            mentions: overview.current.occurrences,
          })}
        </p>
      </div>
      <AskWhyInChat action="mentions.askWhy" question={t('askWhyText', { summary: text })} />
    </GoalCard>
  );
}
