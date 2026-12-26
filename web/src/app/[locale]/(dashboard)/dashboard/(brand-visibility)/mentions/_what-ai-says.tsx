'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Wrench } from 'lucide-react';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import type { MentionsFilters, MentionsQuery } from '@/lib/mentions-filters';
import {
  DEFAULT_MENTIONS_TABLE,
  type MentionRow,
  type MentionSentiment,
} from '@/lib/mentions-list';
import type { MentionsOverview } from '@/lib/mentions-overview';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { listMentions } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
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

/** One group's quotes: whose they are, and the filters they were read for. */
type Read = { of: string; key: string } & (
  | { status: 'ok'; rows: MentionRow[] }
  | { status: 'error' }
);

/**
 * "What AI says about you" (owner's mockup, 21 Dec 2026): the sentences
 * behind the sentiment score, grouped Praise, Neutral and Criticism, each
 * group's newest answers quoted with their platform, prompt and day. Fix on
 * a criticism sends that answer to the Action Center as one action, which
 * quotes it and plans the work on the sources it cites (MS-08). Built from
 * the Mentions table's own read, one group at a time. Under new filters the
 * last quotes stay, dimmed, until the new ones are in: emptied and filled
 * again, the card moved everything under it. Filters picked again show what
 * was read before at once.
 */
export function WhatAiSays({
  brandId,
  brand,
  query,
  filters,
  overview,
  onSeeAll,
}: {
  brandId: string;
  brand: string;
  query: MentionsQuery;
  /** The filters the query was made from: a range's query moves with the clock. */
  filters: MentionsFilters;
  overview: Pick<MentionsOverview, 'current'>;
  /** Opens the Mentions tab on one tone. */
  onSeeAll?: (tone: MentionSentiment) => void;
}) {
  const t = useTranslations('mentions.overview.says');
  const locale = useLocale();
  const f = numberFormat(locale);
  const actions = useMentionActions(brandId);
  const { cache } = useBrandVisibilityShell();
  const { mentions, positive, negative } = overview.current;
  const counts: Record<MentionSentiment, number> = {
    positive,
    neutral: Math.max(0, mentions - positive - negative),
    negative,
  };
  // Opens on criticism when there is any: that's what to act on.
  const [tone, setTone] = useState<MentionSentiment>(negative > 0 ? 'negative' : 'positive');
  const [read, setRead] = useState<Read | null>(null);
  const key = readKey('mentionsSays', brandId, filters, tone);
  const of = readKey(brandId, tone);

  useEffect(() => {
    let cancelled = false;
    listMentions(brandId, query, { ...DEFAULT_MENTIONS_TABLE, sentiment: tone }, 0)
      .then((list) => {
        const rows = (list?.rows ?? []).slice(0, QUOTES_SHOWN);
        cache.set(key, rows);
        if (!cancelled) setRead({ of, key, status: 'ok', rows });
      })
      .catch(() => {
        // Quotes kept from before stay.
        if (!cancelled && !cache.get(key)) setRead({ of, key, status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, query, tone, key, of, cache]);

  // These filters' quotes, read now or kept; else the same group's last ones.
  const kept = read?.key === key ? undefined : cache.get<MentionRow[]>(key);
  const last = read?.of === of && (read.key === key || read.status === 'ok') ? read : null;
  const loaded: Read | null = kept ? { of, key, status: 'ok', rows: kept } : last;
  const stale = loaded !== null && loaded.key !== key;
  const quotes = loaded?.status === 'ok' ? loaded.rows : [];
  // The rows to hold a place for: the group's count is in the figures already.
  const expected = Math.min(QUOTES_SHOWN, counts[tone]);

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
        {quotes.length > 0 && <CardImage card="what-ai-says" stale={stale || undefined} />}
      </CardHeader>
      <CardContent
        aria-busy={!loaded || stale || undefined}
        className={cn('flex flex-col gap-1 transition-opacity', stale && 'opacity-60')}
      >
        {!loaded ? (
          <div className="flex flex-col divide-y divide-transparent" aria-hidden>
            {Array.from({ length: Math.max(1, expected) }, (_, i) => (
              <div key={i} className="py-3">
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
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
        {loaded?.status !== 'error' &&
          counts[tone] > (loaded ? quotes.length : expected) &&
          onSeeAll && (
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
        {tone === 'negative' && (loaded ? quotes.length : expected) > 0 && (
          <p className="text-xs text-muted-foreground" data-card-image="skip">
            {t('fixNote')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
