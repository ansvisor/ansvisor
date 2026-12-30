'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { CardImage } from '@/components/card-image';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ANSWER_FORMS,
  formShares,
  isFormUnknown,
  isLowFormSample,
  type AnswerFormsData,
  type FormRow,
} from '@/lib/answer-forms';
import { amberHeat, HEAT_PILL } from '@/lib/heat-pill';
import type { MentionsFilters, MentionsQuery } from '@/lib/mentions-filters';
import { mentionPlatformLabel } from '@/lib/mentions-headline';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { getMentionsAnswerForms } from '@/lib/visibility-reads';
import { FullAnswerDialog } from '../insights/_answers-tab';
import { InfoTip } from '../insights/_kpi-cards';
import { dayLabel } from '../insights/kpi-format';

/** Competitors shown before "Show all", as in the place view. */
const TOP_COMPETITORS = 5;

/**
 * "How answers name you" (#4242): the share of the answers naming you that do
 * it in a list, a sentence or a table, by platform and beside your
 * competitors, over the page's filters, with the prompts that list a
 * competitor and never you. Read when the view opens.
 */
export function AnswerFormsCard({
  brandId,
  brand,
  query,
  filters,
  views,
}: {
  brandId: string;
  brand: string;
  query: MentionsQuery;
  filters: MentionsFilters;
  /** The card's switch between its views. */
  views?: React.ReactNode;
}) {
  const { cache } = useBrandVisibilityShell();
  const key = JSON.stringify([brandId, query]);
  const keptKey = readKey('mentionsAnswerForms', brandId, filters);
  const [read, setRead] = useState<{
    brandId: string;
    key: string;
    forms: AnswerFormsData | null;
    failed?: boolean;
  }>();

  useEffect(() => {
    let cancelled = false;
    getMentionsAnswerForms(brandId, query)
      .then((forms) => {
        cache.set(keptKey, forms);
        if (!cancelled) setRead({ brandId, key, forms });
      })
      .catch(() => {
        if (!cancelled) setRead({ brandId, key, forms: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // `key` is the query's own text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, keptKey, cache]);

  const kept = read?.key === key ? undefined : cache.get<AnswerFormsData | null>(keptKey);
  const forms = kept !== undefined ? kept : read?.brandId === brandId ? read.forms : undefined;
  return (
    <AnswerFormsView
      forms={forms}
      failed={read?.key === key && read.failed}
      brand={brand}
      views={views}
    />
  );
}

/** `forms` undefined while it is read, null when there is nothing to show. */
export function AnswerFormsView({
  forms,
  failed = false,
  brand,
  views,
}: {
  forms: AnswerFormsData | null | undefined;
  failed?: boolean;
  brand: string;
  views?: React.ReactNode;
}) {
  const t = useTranslations('mentions.overview.forms');
  const tPlace = useTranslations('mentions.overview.place');
  const locale = useLocale();
  const [all, setAll] = useState(false);

  const rows = forms ? [...forms.platforms, ...forms.brands] : [];
  // Nothing read yet: every answer in the period was saved before the form was.
  const unread = rows.every((r) => r.read === 0);
  const rivals = forms?.brands.filter((r) => r.key !== '') ?? [];
  const own = forms?.brands.find((r) => r.key === '');
  const brands = [...(own ? [own] : []), ...(all ? rivals : rivals.slice(0, TOP_COMPETITORS))];

  return (
    <Card data-slot="answer-forms">
      <CardContent className="flex flex-col gap-3 py-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 data-slot="card-title" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <InfoTip content={t('tip')} />
          {views}
          {!unread && forms?.countedFrom && (
            <span className="rounded-md border border-dashed px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {tPlace('countedFrom', { day: dayLabel(forms.countedFrom, locale) })}
            </span>
          )}
          {forms && !unread && <CardImage card="answer-forms" className="ms-auto" />}
        </div>
        {forms === undefined ? (
          <Skeleton className="h-[220px] rounded-lg" aria-hidden />
        ) : !forms || unread ? (
          <p className="text-sm text-muted-foreground">{failed ? t('failed') : tPlace('notYet')}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t('meaning')}</p>
            <div className="@container">
              <div className="grid items-start gap-x-8 gap-y-5 @2xl:grid-cols-2">
                {forms.platforms.length > 0 && (
                  <FormTable title={tPlace('byPlatform')}>
                    {forms.platforms.map((row) => (
                      <FormLine
                        key={row.key}
                        row={row}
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
                  </FormTable>
                )}
                {rivals.length > 0 && (
                  <div className="min-w-0">
                    <FormTable title={tPlace('withCompetitors')}>
                      {brands.map((row) => (
                        <FormLine
                          key={row.key}
                          row={row}
                          name={row.key === '' ? brand : (row.name ?? '')}
                          own={row.key === ''}
                        />
                      ))}
                    </FormTable>
                    {rivals.length > TOP_COMPETITORS && (
                      <Button
                        variant="ghost"
                        size="sm"
                        data-card-image="skip"
                        className="h-7 px-2 text-xs"
                        aria-expanded={all}
                        onClick={() => setAll((v) => !v)}
                      >
                        {all ? tPlace('less') : tPlace('all')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
            {forms.gapsTotal > 0 && <FormGaps forms={forms} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function FormTable({ title, children }: { title: string; children: React.ReactNode }) {
  const tForm = useTranslations('mentions.inAnswer.form');
  return (
    <table className="w-full table-fixed text-xs">
      <thead>
        <tr className="align-bottom text-muted-foreground">
          <th scope="col" className="px-2 pb-1.5 text-start font-medium">
            {title}
          </th>
          {ANSWER_FORMS.map((form) => (
            <th key={form} scope="col" className="w-[4.5rem] px-1 pb-1.5 text-center font-medium">
              {tForm(form)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** One platform or brand: its name and the share of its answers in each form. */
function FormLine({
  row,
  name,
  avatar,
  own = false,
}: {
  row: FormRow;
  name: string;
  avatar?: React.ReactNode;
  own?: boolean;
}) {
  const t = useTranslations('mentions.overview.forms');
  const tKpi = useTranslations('mentions.overview.kpi');
  const f = numberFormat(useLocale());
  const shares = formShares(row);
  const unknown = isFormUnknown(row);
  return (
    <tr data-form-row={row.key || 'own'} className={cn(own && 'bg-muted/60 font-medium')}>
      <th
        scope="row"
        className={cn('rounded-s-md px-2 py-1 text-start', own ? 'font-medium' : 'font-normal')}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {avatar}
          <span className="truncate" title={name} dir="auto">
            {name}
          </span>
        </span>
      </th>
      {unknown || !shares || isLowFormSample(row) ? (
        <td
          colSpan={ANSWER_FORMS.length}
          className="rounded-e-md px-1 py-1 text-center font-normal text-muted-foreground"
        >
          {unknown ? (
            <span className="inline-flex items-center gap-1">
              <span className="rounded-md border border-dashed px-1.5 py-0.5 text-[11px]">
                {t('unknown')}
              </span>
              <InfoTip content={t('unknownTip')} />
            </span>
          ) : (
            tKpi('lowSample', { count: row.known })
          )}
        </td>
      ) : (
        ANSWER_FORMS.map((form) => (
          <td key={form} className="px-1 py-1 text-center last:rounded-e-md">
            <span className={HEAT_PILL} style={amberHeat(shares[form], 100)}>
              {f.percent(shares[form], 0)}
            </span>
          </td>
        ))
      )}
    </tr>
  );
}

/** The prompts whose answers put a competitor in a list or table and never you. */
function FormGaps({ forms }: { forms: AnswerFormsData }) {
  const t = useTranslations('mentions.overview.forms');
  const [shown, setShown] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div data-slot="form-gaps" data-card-image="skip" className="border-t pt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm">{t('gaps', { count: forms.gapsTotal })}</p>
        <Button
          variant="outline"
          size="sm"
          className="h-7 shrink-0 px-3 text-xs"
          aria-expanded={shown}
          onClick={() => setShown((v) => !v)}
        >
          {shown ? t('hide') : t('show')}
        </Button>
      </div>
      {shown && (
        <>
          <ul className="mt-2 divide-y rounded-md border">
            {forms.gaps.map((gap) => (
              <li key={gap.promptId} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm" dir="auto">
                    {gap.text}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[mentionPlatformLabel(gap.platform), gap.names.join(', ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs"
                  aria-label={t('openPrompt', { prompt: gap.text })}
                  onClick={() => setOpenId(gap.resultId)}
                >
                  {t('open')}
                </Button>
              </li>
            ))}
          </ul>
          {forms.gapsTotal > forms.gaps.length && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              {t('first', { count: forms.gaps.length })}
            </p>
          )}
        </>
      )}
      <FullAnswerDialog resultId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
