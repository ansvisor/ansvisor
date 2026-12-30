'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  languageListWindow,
  languageRowsToShow,
  OTHER_LANGUAGE,
  otherShare,
  type AnswerLanguages,
} from '@/lib/answer-language';
import type { MentionsFilters, MentionsQuery } from '@/lib/mentions-filters';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import { numberFormat } from '@/lib/number-format';
import { regionLabel } from '@/lib/region';
import { getMentionsAnswerLanguage } from '@/lib/visibility-reads';
import { AnswersTab } from '../insights/_answers-tab';
import { InfoTip } from '../insights/_kpi-cards';
import { dayLabel } from '../insights/kpi-format';

/** The answers the panel lists: all of the page's, or one platform and market's. */
interface Listed {
  platform?: string;
  region?: string;
}

/**
 * "Answers in another language" (#4237): how many answers came in another
 * language than their prompt, and the platforms and markets where that is
 * worth a look, over the page's filters. Every answer counts, naming you or
 * not. Read when the view opens.
 */
export function AnswerLanguageCard({
  brandId,
  query,
  filters,
  views,
}: {
  brandId: string;
  query: MentionsQuery;
  filters: MentionsFilters;
  /** The card's switch between its views. */
  views?: React.ReactNode;
}) {
  const { cache } = useBrandVisibilityShell();
  const key = JSON.stringify([brandId, query]);
  const keptKey = readKey('mentionsAnswerLanguage', brandId, filters);
  const [read, setRead] = useState<{
    brandId: string;
    key: string;
    languages: AnswerLanguages | null;
    failed?: boolean;
  }>();
  const [listed, setListed] = useState<Listed | null>(null);
  const t = useTranslations('mentions.overview.language');

  useEffect(() => {
    let cancelled = false;
    getMentionsAnswerLanguage(brandId, query)
      .then((languages) => {
        cache.set(keptKey, languages);
        if (!cancelled) setRead({ brandId, key, languages });
      })
      .catch(() => {
        if (!cancelled) setRead({ brandId, key, languages: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // `key` is the query's own text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, keptKey, cache]);

  const kept = read?.key === key ? undefined : cache.get<AnswerLanguages | null>(keptKey);
  const languages =
    kept !== undefined ? kept : read?.brandId === brandId ? read.languages : undefined;
  return (
    <>
      <AnswerLanguageView
        languages={languages}
        failed={read?.key === key && read.failed}
        views={views}
        onSee={setListed}
      />
      <Sheet open={listed !== null} onOpenChange={(open) => !open && setListed(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{t('title')}</SheetTitle>
            <SheetDescription>{t('tip')}</SheetDescription>
          </SheetHeader>
          {listed && (
            <div className="px-4 pb-4">
              <AnswersTab
                brandId={brandId}
                metric="visibility"
                filters={{
                  ...languageListWindow(query),
                  region: listed.region ?? query.region,
                  topicId: query.topicId,
                }}
                scope={{ platform: listed.platform ?? query.platform, search: query.search }}
                initialNaming={{ language: OTHER_LANGUAGE }}
                hint={null}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

/** `languages` undefined while it is read, null when there is nothing to show. */
export function AnswerLanguageView({
  languages,
  failed = false,
  views,
  onSee,
}: {
  languages: AnswerLanguages | null | undefined;
  failed?: boolean;
  views?: React.ReactNode;
  onSee: (listed: Listed) => void;
}) {
  const t = useTranslations('mentions.overview.language');
  const tForms = useTranslations('mentions.overview.forms');
  const tPlace = useTranslations('mentions.overview.place');
  const locale = useLocale();
  const f = numberFormat(locale);
  const unread = !languages || languages.read === 0;
  const rows = languages ? languageRowsToShow(languages.rows) : [];
  return (
    <Card data-slot="answer-language">
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 data-slot="card-title" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <InfoTip content={t('tip')} />
          {views}
          {!unread && languages.countedFrom && (
            <span className="rounded-md border border-dashed px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {tPlace('countedFrom', { day: dayLabel(languages.countedFrom, locale) })}
            </span>
          )}
          {!unread && <CardImage card="answer-language" className="ms-auto" />}
        </div>
        {languages === undefined ? (
          <Skeleton className="h-[120px] rounded-lg" aria-hidden />
        ) : unread ? (
          <p className="text-sm text-muted-foreground">
            {failed ? tForms('failed') : tPlace('notYet')}
          </p>
        ) : languages.other === 0 ? (
          <p className="text-sm">{t('none', { read: languages.read })}</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-sm">
                {t('lead', { other: languages.other, read: f.number(languages.read) })}
              </p>
              <Button
                variant="outline"
                size="sm"
                data-card-image="skip"
                className="h-7 shrink-0 px-3 text-xs"
                onClick={() => onSee({})}
              >
                {t('see')}
              </Button>
            </div>
            {rows.length > 0 && (
              <ul className="divide-y rounded-md border">
                {rows.map((row) => {
                  const name = [
                    mentionPlatformLabel(row.platform),
                    row.region && regionLabel(row.region, locale),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <li
                      key={`${row.platform}|${row.region}`}
                      data-language-row={`${row.platform}|${row.region ?? ''}`}
                      className="flex items-center gap-3 px-3 py-1.5 text-xs"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <AIProviderAvatar
                          plain
                          provider={resolveAIProvider(row.platform, row.platform)}
                          className="h-4 w-4 shrink-0"
                        />
                        <span className="truncate" title={name}>
                          {name}
                        </span>
                      </span>
                      <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                        {t('of', { other: f.number(row.other), read: f.number(row.read) })}
                      </span>
                      <span className="w-10 text-end font-medium tabular-nums">
                        {f.percent(otherShare(row), 0)}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        data-card-image="skip"
                        className="h-7 shrink-0 px-2 text-xs"
                        aria-label={t('seeRow', { name })}
                        onClick={() =>
                          onSee({ platform: row.platform, region: row.region ?? undefined })
                        }
                      >
                        {t('see')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
