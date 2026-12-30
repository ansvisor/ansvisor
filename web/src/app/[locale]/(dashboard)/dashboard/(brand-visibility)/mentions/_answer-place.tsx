'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ANSWER_PLACES,
  beginningChange,
  isLowPlaceSample,
  placedAnswers,
  placeShares,
  type AnswerPlace,
  type AnswerPlaces,
  type PlaceRow,
} from '@/lib/answer-place';
import type { MentionsFilters, MentionsQuery } from '@/lib/mentions-filters';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { getMentionsAnswerPlace } from '@/lib/visibility-reads';
import { InfoTip } from '../insights/_kpi-cards';
import { changeFrom, changeWords, dayLabel, TONE_TEXT } from '../insights/kpi-format';
import { scheduleRead } from './_read-delay';

/** From the strongest at the top of the answer to the quietest at its end. */
const FILL: Record<AnswerPlace, string> = {
  beginning: 'bg-amber-500 dark:bg-amber-400',
  middle: 'bg-amber-500/45 dark:bg-amber-400/45',
  end: 'bg-muted-foreground/30',
};

/** Competitors shown before "Show all". */
const TOP_COMPETITORS = 5;

/**
 * "Your place in the answer" (#4241): where in the text each answer first names
 * you, by platform and beside your competitors, over the page's filters. Its
 * own read, so the rest of the Summary never waits for it; its room is kept
 * meanwhile. Fewer than 20 answers is a low sample, with no shares. While
 * earlier answers aren't read yet it says from which day it counts, and
 * compares nothing.
 */
export function AnswerPlaceCard({
  brandId,
  brand,
  query,
  filters,
  stale = false,
  views,
}: {
  brandId: string;
  brand: string;
  query: MentionsQuery;
  filters: MentionsFilters;
  /** The brand's figures are old (lib/brand-freshness): no change shows. */
  stale?: boolean;
  /** The card's switch between its views. */
  views?: React.ReactNode;
}) {
  const { cache } = useBrandVisibilityShell();
  const key = JSON.stringify([brandId, query]);
  const keptKey = readKey('mentionsAnswerPlace', brandId, filters);
  const [read, setRead] = useState<{ brandId: string; key: string; places: AnswerPlaces | null }>();
  const first = useRef(true);

  useEffect(() => {
    let cancelled = false;
    const done = (places: AnswerPlaces | null) => {
      if (!cancelled) setRead({ brandId, key, places });
    };
    const cancelRead = scheduleRead(first, () => {
      getMentionsAnswerPlace(brandId, query)
        .then((places) => {
          cache.set(keptKey, places);
          done(places);
        })
        // The rest of the page stands without it.
        .catch(() => done(null));
    });
    return () => {
      cancelled = true;
      cancelRead();
    };
    // `key` is the query's own text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, keptKey, cache]);

  const kept = read?.key === key ? undefined : cache.get<AnswerPlaces | null>(keptKey);
  const places = kept !== undefined ? kept : read?.brandId === brandId ? read.places : undefined;
  if (places === undefined) return <Skeleton className="h-[280px] rounded-xl" aria-hidden />;
  return <AnswerPlaceView places={places} brand={brand} stale={stale} views={views} />;
}

export function AnswerPlaceView({
  places,
  brand,
  stale = false,
  views,
}: {
  places: AnswerPlaces | null;
  brand: string;
  stale?: boolean;
  views?: React.ReactNode;
}) {
  const t = useTranslations('mentions.overview.place');
  const tPlace = useTranslations('mentions.inAnswer.place');
  const locale = useLocale();
  const f = numberFormat(locale);
  const [all, setAll] = useState(false);
  if (!places || (places.platforms.length === 0 && places.brands.length === 0)) return null;

  const own = places.brands.find((r) => r.key === '');
  const shares = own ? placeShares(own) : null;
  // Nothing read yet: every answer in the period was saved before the place was.
  const unread = [...places.platforms, ...places.brands].every((r) => r.read === 0);
  const compared = !stale && places.previousComplete && places.countedFrom === null;
  const rivals = places.brands.filter((r) => r.key !== '');
  const brands = [...(own ? [own] : []), ...(all ? rivals : rivals.slice(0, TOP_COMPETITORS))];

  return (
    <Card data-slot="answer-place">
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 data-slot="card-title" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <InfoTip content={t('tip')} />
          {views}
          {!unread && places.countedFrom && (
            <span className="rounded-md border border-dashed px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {t('countedFrom', { day: dayLabel(places.countedFrom, locale) })}
            </span>
          )}
          {!unread && <CardImage card="answer-place" className="ms-auto" />}
        </div>
        {unread ? (
          <p className="text-sm text-muted-foreground">{t('notYet')}</p>
        ) : (
          <>
            {own && shares && !isLowPlaceSample(own) && (
              <p className="text-sm">
                {t('lead', {
                  share: f.percent(shares.beginning, 0),
                  answers: placedAnswers(own),
                })}
              </p>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {ANSWER_PLACES.map((place) => (
                <span key={place} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={cn('h-2 w-2 rounded-[2px]', FILL[place])} />
                  {tPlace(place)}
                </span>
              ))}
            </div>
            <div className="@container">
              <div className="grid gap-x-8 gap-y-5 @2xl:grid-cols-2">
                {places.platforms.length > 0 && (
                  <PlaceList title={t('byPlatform')}>
                    {places.platforms.map((row) => (
                      <PlaceLine
                        key={row.key}
                        row={row}
                        compared={compared}
                        name={mentionPlatformLabel(row.key)}
                        avatar={
                          <AIProviderAvatar
                            plain
                            provider={resolveAIProvider(row.key, row.key)}
                            className="h-4 w-4 shrink-0"
                          />
                        }
                      />
                    ))}
                  </PlaceList>
                )}
                {rivals.length > 0 && (
                  <PlaceList title={t('withCompetitors')}>
                    {brands.map((row) => (
                      <PlaceLine
                        key={row.key}
                        row={row}
                        compared={compared}
                        name={row.key === '' ? brand : (row.name ?? '')}
                        own={row.key === ''}
                        rival={row.key !== ''}
                      />
                    ))}
                    {rivals.length > TOP_COMPETITORS && (
                      <li data-card-image="skip" className="col-span-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="-ms-2 h-7 px-2 text-xs"
                          aria-expanded={all}
                          onClick={() => setAll((v) => !v)}
                        >
                          {all ? t('less') : t('all')}
                        </Button>
                      </li>
                    )}
                  </PlaceList>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function PlaceList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</h4>
      {/* One grid for the list, so every bar starts and ends in line. */}
      <ul className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] gap-y-1">{children}</ul>
    </section>
  );
}

/** One platform or brand: its name, its bar, and the beginning's share with its change. */
function PlaceLine({
  row,
  name,
  avatar,
  own = false,
  rival = false,
  compared,
}: {
  row: PlaceRow;
  name: string;
  avatar?: React.ReactNode;
  own?: boolean;
  /** A competitor's rise is no good news of yours: its change has no colour. */
  rival?: boolean;
  compared: boolean;
}) {
  const tKpi = useTranslations('mentions.overview.kpi');
  const tPlace = useTranslations('mentions.inAnswer.place');
  const words = changeWords(useTranslations('metrics.change'));
  const locale = useLocale();
  const f = numberFormat(locale);
  const shares = placeShares(row);
  const low = isLowPlaceSample(row);
  const moved = compared && !low ? beginningChange(row) : null;
  // Both numbers whole, as the share beside them is.
  const now = shares ? Math.round(shares.beginning) : null;
  const change =
    now === null || moved === null
      ? null
      : changeFrom(now, now - Math.min(100, Math.max(0, Math.round(now - moved))), words, {
          percent: true,
          short: true,
          locale,
        });
  return (
    <li
      data-place-row={row.key || 'own'}
      className={cn(
        'col-span-3 grid grid-cols-subgrid items-center gap-x-3 rounded-md px-2 py-1 text-xs',
        own && 'bg-muted/60 font-medium',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {avatar}
        <span className="truncate" title={name} dir="auto">
          {name}
        </span>
      </span>
      {!shares || low ? (
        <span className="col-span-2 text-muted-foreground">
          {tKpi('lowSample', { count: placedAnswers(row) })}
        </span>
      ) : (
        <>
          <span
            role="img"
            data-slot="place-bar"
            aria-label={ANSWER_PLACES.map((p) => `${tPlace(p)} ${f.percent(shares[p], 0)}`).join(
              ', ',
            )}
            className="flex h-2.5 overflow-hidden rounded-full bg-muted"
          >
            {ANSWER_PLACES.map((p) => (
              <span key={p} className={FILL[p]} style={{ width: `${shares[p]}%` }} />
            ))}
          </span>
          <span className="flex items-baseline justify-end gap-1.5 whitespace-nowrap tabular-nums">
            <span className="font-medium">{f.percent(shares.beginning, 0)}</span>
            {change && (
              <span
                className={cn(
                  'text-[11px] font-normal',
                  TONE_TEXT[rival ? 'neutral' : change.tone],
                )}
              >
                {change.text}
              </span>
            )}
          </span>
        </>
      )}
    </li>
  );
}
