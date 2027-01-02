'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { BrandAvatar } from '@/components/brand-avatar';
import { ReadError } from '@/components/brand-visibility/read-error';
import { buttonVariants } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Link } from '@/i18n/navigation';
import type { CompetitorComparisonEntry, VisibilityRateTrendEntity } from '@/lib/actions/tracking';
import { chosenFirstRows, type ChosenFirst, type ChosenFirstArgs } from '@/lib/chosen-first';
import { dataHealthArgs, type DataHealthFilters, type DataHealthRun } from '@/lib/data-health';
import { HEAT_PILL, amberHeat } from '@/lib/heat-pill';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { getChosenFirst } from '@/lib/visibility-reads';
import { InfoTip } from './_kpi-cards';
import { PlatformHead, RivalName, rivalEntity } from './_rival-cells';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

/** Prompts listed before "Show all". */
const PROMPTS_SHOWN = 5;

/**
 * You vs. rivals › Chosen first (#3835, the owner's mockup, 25 Dec 2026): of
 * all answers to the Choose prompts, the share naming each brand first,
 * overall and per AI platform, then the prompts where a rival is first in
 * more answers than you, as counts. Its own read, made when the tab opens,
 * on the page's dates, topic, region and model; the funnel stage filter
 * doesn't apply, as it always counts Choose. Under 20 answers there is no
 * rate: Low sample for the tab, or an empty column for one platform.
 */
export function ChosenFirstPanel({
  brandId,
  filters,
  run,
  brands,
  entities,
  read = getChosenFirst,
  onShown,
}: {
  brandId: string;
  filters: DataHealthFilters & { model: string };
  /** The page's last finished run, the 24-hour view's window; undefined until it is read. */
  run?: DataHealthRun | null;
  brands: CompetitorComparisonEntry[];
  entities: VisibilityRateTrendEntity[];
  /** The read; tests pass their own. */
  read?: typeof getChosenFirst;
  /** Whether the table is on screen, not its loading, empty or failed state. */
  onShown?: (shown: boolean) => void;
}) {
  const t = useTranslations('insights.chosenFirst');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: ChosenFirst | null } | null>(null);
  const { datePreset, dateFrom, dateTo, region, topic, model } = filters;
  const waiting = datePreset === '24h' && run === undefined;
  const runFrom = run?.runDays?.dayFrom;
  const runTo = run?.runDays?.dayTo;
  const lastRunAt = run?.lastRunAt ?? null;
  const args = useMemo((): ChosenFirstArgs => {
    // The window the page's other cards count: on 24h, the last run's day(s).
    const { dayFrom, dayTo } = dataHealthArgs(
      { datePreset, dateFrom, dateTo, region, topic },
      new Date(),
      { runDays: { dayFrom: runFrom, dayTo: runTo }, lastRunAt },
    );
    return {
      ...(dayFrom ? { dayFrom } : {}),
      ...(dayTo ? { dayTo } : {}),
      ...(model ? { model } : {}),
      ...(region ? { region } : {}),
      ...(topic ? { topicId: topic } : {}),
    };
  }, [datePreset, dateFrom, dateTo, region, topic, model, runFrom, runTo, lastRunAt]);
  const key = `${brandId}|${JSON.stringify(args)}|${attempt}`;

  useEffect(() => {
    if (waiting) return;
    let live = true;
    read(brandId, args).then(
      (data) => live && setResult({ key, data }),
      () => live && setResult({ key, data: null }),
    );
    return () => {
      live = false;
    };
  }, [brandId, args, read, key, waiting]);

  const current = result?.key === key ? result : null;
  const shown = (current?.data?.answers ?? 0) >= LOW_SAMPLE_ANSWERS;
  useEffect(() => {
    onShown?.(shown);
    return () => onShown?.(false);
  }, [shown, onShown]);
  if (!current) {
    return (
      <CardContent className="flex flex-col gap-2" aria-busy="true" aria-label={t('loading')}>
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-64 w-full" />
      </CardContent>
    );
  }
  if (!current.data) {
    return (
      <CardContent>
        <ReadError compact title={t('loadFailed')} onRetry={() => setAttempt((n) => n + 1)} />
      </CardContent>
    );
  }
  return (
    <ChosenFirstBody
      key={key}
      data={current.data}
      brands={brands}
      entities={entities}
      inTopic={Boolean(topic)}
    />
  );
}

function ChosenFirstBody({
  data,
  brands,
  entities,
  inTopic,
}: {
  data: ChosenFirst;
  brands: CompetitorComparisonEntry[];
  entities: VisibilityRateTrendEntity[];
  /** The page is narrowed to a topic: it may be the one with no Choose prompts. */
  inTopic: boolean;
}) {
  const t = useTranslations('insights.chosenFirst');
  const tRivals = useTranslations('insights.rivals');
  const f = numberFormat(useLocale());

  if (data.tracked === 0 && data.answers === 0) {
    return (
      <CardContent>
        <div
          data-slot="chosen-first-empty"
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center"
        >
          <p className="text-sm font-medium">{t(inTopic ? 'emptyTopic' : 'empty')}</p>
          <p className="max-w-sm text-sm text-muted-foreground">{t('emptyBody')}</p>
          <Link
            href="/dashboard/prompts/suggestions"
            className={cn(buttonVariants({ size: 'sm' }), 'mt-1')}
          >
            {t('add')}
          </Link>
        </div>
      </CardContent>
    );
  }

  const lowSample = data.answers < LOW_SAMPLE_ANSWERS;
  const rows = chosenFirstRows(data, brands);
  const max = Math.max(0, ...rows.flatMap((r) => [r.all, ...r.cells]).map((v) => v ?? 0));
  const show = (v: number | null) => (v === null ? '—' : f.percent(v, 0));

  return (
    <CardContent className="@container flex flex-col gap-2">
      <p
        className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
        data-slot="chosen-first-base"
      >
        {t('base', { prompts: data.prompts || data.tracked, answers: data.answers })}
        <InfoTip content={t('tip')} />
      </p>
      {lowSample ? (
        <div
          data-slot="chosen-first-low"
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center"
        >
          <span className="inline-flex rounded-full bg-muted px-2 py-px text-[11.5px] text-muted-foreground">
            {t('lowSample', { count: data.answers })}
          </span>
          <p className="max-w-sm text-sm text-muted-foreground">
            {t('lowSampleBody', { count: LOW_SAMPLE_ANSWERS })}
          </p>
        </div>
      ) : (
        <>
          <div className={cn('overflow-x-auto rounded-lg border', TABLE_SURFACE)}>
            <table className="w-full min-w-max text-sm" aria-label={tRivals('metric.chosenFirst')}>
              <thead>
                <tr className="border-b text-[11px] text-muted-foreground">
                  <th className="sticky start-0 z-10 bg-card px-3 py-2 text-start font-medium">
                    {tRivals('brand')}
                  </th>
                  <th className="sticky start-[11rem] z-10 bg-card px-3 py-2 text-end font-medium shadow-[6px_0_6px_-6px_rgba(0,0,0,0.15)] rtl:shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)]">
                    {tRivals('all')}
                  </th>
                  {data.platforms.map((p) => (
                    <th
                      key={p.name}
                      data-platform={p.name}
                      className="min-w-[4.5rem] px-1.5 py-2 align-top font-medium"
                    >
                      <PlatformHead
                        name={p.name}
                        note={p.answers < LOW_SAMPLE_ANSWERS ? t('lowSampleShort') : undefined}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const rowBg = row.isOwnBrand ? 'bg-amber-50 dark:bg-amber-950/40' : 'bg-card';
                  return (
                    <tr
                      key={row.competitorId ?? 'you'}
                      data-own={row.isOwnBrand ? '' : undefined}
                      className="border-b last:border-b-0"
                    >
                      <td
                        className={cn(
                          'sticky start-0 z-10 w-[11rem] max-w-[11rem] px-3 py-2',
                          rowBg,
                        )}
                      >
                        <RivalName row={row} entities={entities} />
                      </td>
                      <td
                        className={cn(
                          'sticky start-[11rem] z-10 px-3 py-2 text-end font-semibold tabular-nums shadow-[6px_0_6px_-6px_rgba(0,0,0,0.15)] rtl:shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)]',
                          rowBg,
                        )}
                      >
                        {show(row.all)}
                      </td>
                      {row.cells.map((v, i) => (
                        <td key={data.platforms[i].name} className="px-1.5 py-1.5 text-center">
                          <span className={HEAT_PILL} style={amberHeat(v, max)}>
                            {show(v)}
                          </span>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground" data-slot="chosen-first-none">
            {t('none', { share: f.percent((data.none / data.answers) * 100, 0) })}
          </p>
          {data.behindTotal > 0 && (
            <RivalFirstPrompts data={data} brands={brands} entities={entities} />
          )}
        </>
      )}
    </CardContent>
  );
}

/** The Choose prompts where a rival is first in more answers than you, widest gap first. */
function RivalFirstPrompts({
  data,
  brands,
  entities,
}: {
  data: ChosenFirst;
  brands: CompetitorComparisonEntry[];
  entities: VisibilityRateTrendEntity[];
}) {
  const t = useTranslations('insights.chosenFirst');
  const tFunnel = useTranslations('insights.funnel');
  const f = numberFormat(useLocale());
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data.behind : data.behind.slice(0, PROMPTS_SHOWN);

  return (
    <section className="mt-2 flex flex-col gap-1" data-slot="chosen-first-prompts">
      <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
        {t('behind')}
        <span className="text-xs font-normal text-muted-foreground">
          {t('behindCount', { count: data.behindTotal, total: data.prompts })}
        </span>
      </h3>
      <ul>
        {shown.map((p) => {
          const rival = { isOwnBrand: false, competitorId: p.competitorId };
          const entity = rivalEntity(entities, rival);
          const name =
            brands.find((b) => b.competitorId === p.competitorId)?.name ??
            entity?.name ??
            tFunnel('aCompetitor');
          return (
            <li key={p.promptId} className="border-b last:border-b-0">
              <Link
                href={`/dashboard/prompts/${p.promptId}`}
                className="group flex flex-col gap-1.5 py-2.5 @xl:flex-row @xl:items-center @xl:gap-4"
              >
                <span className="min-w-0 flex-1 text-sm font-medium break-words group-hover:underline">
                  {p.text}
                </span>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="flex min-w-24 gap-1 @xl:justify-end">
                    {p.platforms.map((platform) => (
                      <span key={platform} title={platform}>
                        <AIProviderAvatar
                          provider={resolveAIProvider(platform)}
                          plain
                          className="h-3.5 w-3.5"
                        />
                        <span className="sr-only">{platform}</span>
                      </span>
                    ))}
                  </span>
                  <span className="flex w-44 items-center gap-1.5">
                    <BrandAvatar
                      name={name}
                      logoUrl={entity?.logoUrl ?? undefined}
                      primaryDomain={entity?.domain ?? undefined}
                      className="h-4 w-4 shrink-0 rounded border"
                    />
                    <span className="truncate" title={name}>
                      {name}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
                      {t.rich('ofAnswers', {
                        count: f.number(p.rival),
                        total: f.number(p.answers),
                        b: (chunks) => (
                          <span className="font-semibold text-foreground">{chunks}</span>
                        ),
                      })}
                    </span>
                  </span>
                  <span className="min-w-14 whitespace-nowrap text-muted-foreground tabular-nums">
                    {t.rich('you', {
                      count: f.number(p.brand),
                      b: (chunks) => (
                        <span className="font-semibold text-foreground">{chunks}</span>
                      ),
                    })}
                  </span>
                  <ChevronRight
                    className="hidden h-3.5 w-3.5 shrink-0 text-muted-foreground @xl:block rtl:rotate-180"
                    aria-hidden
                  />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {data.behind.length > PROMPTS_SHOWN && (
        <button
          type="button"
          onClick={() => setExpanded((on) => !on)}
          aria-expanded={expanded}
          className="w-full py-1 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {expanded
            ? t('showLess')
            : t(data.behind.length < data.behindTotal ? 'showTop' : 'showAll', {
                count: f.number(data.behind.length),
              })}
        </button>
      )}
    </section>
  );
}
