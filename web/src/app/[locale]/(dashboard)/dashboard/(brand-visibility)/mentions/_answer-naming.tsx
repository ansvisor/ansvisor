'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import type { MentionsFilters, MentionsQuery } from '@/lib/mentions-filters';
import { cn } from '@/lib/utils';
import { AnswerFormsCard } from './_answer-forms';
import { AnswerLanguageCard } from './_answer-language';
import { AnswerPlaceCard } from './_answer-place';

const VIEWS = ['where', 'how', 'language'] as const;
type View = (typeof VIEWS)[number];

/**
 * How the answers name you, one card with three views: where in the text (#4241),
 * in which form (#4242), and the answers in another language (#4237). Each view reads its own figures when it opens.
 */
export function AnswerNamingCard(props: {
  brandId: string;
  brand: string;
  query: MentionsQuery;
  filters: MentionsFilters;
  stale?: boolean;
}) {
  const t = useTranslations('mentions.overview.naming');
  const [view, setView] = useState<View>('where');
  const views = (
    <div
      role="group"
      aria-label={t('view')}
      data-card-image="skip"
      className="flex gap-0.5 rounded-lg bg-transparent p-0.5 dark:bg-muted/40"
    >
      {VIEWS.map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === view}
          onClick={() => setView(v)}
          className={cn(
            'rounded-md px-2.5 py-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            v === view ? SEGMENT_ON : SEGMENT_OFF,
          )}
        >
          {t(v)}
        </button>
      ))}
    </div>
  );
  if (view === 'language') {
    return (
      <AnswerLanguageCard
        brandId={props.brandId}
        query={props.query}
        filters={props.filters}
        views={views}
      />
    );
  }
  return view === 'where' ? (
    <AnswerPlaceCard {...props} views={views} />
  ) : (
    <AnswerFormsCard
      brandId={props.brandId}
      brand={props.brand}
      query={props.query}
      filters={props.filters}
      views={views}
    />
  );
}
