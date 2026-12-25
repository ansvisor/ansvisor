'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Wrench } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import type { MentionsQuery } from '@/lib/mentions-filters';
import {
  DEFAULT_MENTIONS_TABLE,
  type MentionRow,
  type MentionSentiment,
} from '@/lib/mentions-list';
import type { MentionsOverview } from '@/lib/mentions-overview';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { listMentions } from '@/lib/visibility-reads';
import { InfoTip } from '../insights/_kpi-cards';
import { useMentionActions } from './_use-mention-actions';

/** The quotes shown per group; "See all" opens the rest on the Mentions tab. */
export const QUOTES_SHOWN = 5;

/** The groups, praise first: each is one of the answers' tones. */
const GROUPS = ['positive', 'neutral', 'negative'] as const satisfies readonly MentionSentiment[];

const CHIP: Record<MentionSentiment, string> = {
  positive: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  neutral: 'bg-muted text-muted-foreground',
  negative: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
};

type Read = { key: string; status: 'ok'; rows: MentionRow[] } | { key: string; status: 'error' };

/**
 * "What AI says about you" (owner's mockup, 21 Dec 2026): the sentences
 * behind the sentiment score, grouped Praise, Neutral and Criticism, each
 * group's newest answers quoted with their platform, prompt and day. Fix on
 * a criticism sends that answer to the Action Center as one action, which
 * quotes it and plans the work on the sources it cites (MS-08). Built from
 * the Mentions table's own read, one group at a time.
 */
export function WhatAiSays({
  brandId,
  brand,
  query,
  overview,
  onSeeAll,
}: {
  brandId: string;
  brand: string;
  query: MentionsQuery;
  overview: Pick<MentionsOverview, 'current'>;
  /** Opens the Mentions tab on one tone. */
  onSeeAll?: (tone: MentionSentiment) => void;
}) {
  const t = useTranslations('mentions.overview.says');
  const locale = useLocale();
  const f = numberFormat(locale);
  const actions = useMentionActions(brandId);
  const { mentions, positive, negative } = overview.current;
  const counts: Record<MentionSentiment, number> = {
    positive,
    neutral: Math.max(0, mentions - positive - negative),
    negative,
  };
  // Opens on criticism when there is any: that's what to act on.
  const [tone, setTone] = useState<MentionSentiment>(negative > 0 ? 'negative' : 'positive');
  const [read, setRead] = useState<Read | null>(null);
  const key = JSON.stringify([brandId, query, tone]);

  useEffect(() => {
    let cancelled = false;
    listMentions(brandId, query, { ...DEFAULT_MENTIONS_TABLE, sentiment: tone }, 0)
      .then((list) => {
        if (!cancelled) setRead({ key, status: 'ok', rows: list?.rows ?? [] });
      })
      .catch(() => {
        if (!cancelled) setRead({ key, status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, query, tone, key]);

  const loaded = read?.key === key ? read : null;
  const quotes = loaded?.status === 'ok' ? loaded.rows.slice(0, QUOTES_SHOWN) : [];

  return (
    <Card data-slot="what-ai-says">
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 pb-2">
        <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
        <InfoTip content={t('tip', { brand })} />
        <div
          role="tablist"
          aria-label={t('groupsLabel')}
          className="ms-auto inline-flex rounded-full bg-muted p-0.5"
        >
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              data-tone={g}
              aria-selected={tone === g}
              onClick={() => setTone(g)}
              className={cn(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tone === g
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`group.${g}`)} <span className="tabular-nums">{f.number(counts[g])}</span>
            </button>
          ))}
        </div>
        {quotes.length > 0 && <CardImage card="what-ai-says" />}
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {!loaded ? (
          <div className="flex flex-col gap-2" aria-hidden>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : loaded.status === 'error' ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('loadError')}</p>
        ) : quotes.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground" data-slot="says-empty">
            {t(`empty.${tone}`)}
          </p>
        ) : (
          <ul className="flex flex-col divide-y">
            {quotes.map((row) => (
              <li key={row.id} data-slot="says-quote" className="flex items-start gap-3 py-3">
                <span
                  className={cn(
                    'mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                    CHIP[tone],
                  )}
                >
                  {t(`group.${tone}`)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <q className="text-sm leading-snug">{row.excerpt}</q>
                  {/* The platform, the whole prompt and the day, wrapped between
                      words, never cut (owner, 24 Dec 2026). */}
                  <span
                    data-slot="what-ai-says-source"
                    className="break-words text-xs text-muted-foreground"
                  >
                    {mentionPlatformLabel(row.platform)} · {row.promptText} ·{' '}
                    {new Date(row.createdAt).toLocaleDateString(locale, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
                {tone === 'negative' && (
                  <Button
                    size="sm"
                    data-slot="says-fix"
                    className="shrink-0 self-center"
                    disabled={actions.sending}
                    aria-label={t('fixLabel', { prompt: row.promptText })}
                    onClick={() => void actions.send([row])}
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden />
                    {t('fix')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {loaded?.status === 'ok' && counts[tone] > quotes.length && onSeeAll && (
          <button
            type="button"
            data-slot="says-see-all"
            onClick={() => onSeeAll(tone)}
            className="inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('seeAll', { count: counts[tone] })}
            <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden />
          </button>
        )}
        {tone === 'negative' && quotes.length > 0 && (
          <p className="text-xs text-muted-foreground" data-card-image="skip">
            {t('fixNote')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
