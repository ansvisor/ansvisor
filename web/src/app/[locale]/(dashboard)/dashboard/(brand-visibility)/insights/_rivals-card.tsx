'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { CompetitorComparisonData, VisibilityRateTrendEntity } from '@/lib/actions/tracking';
import { numberFormat } from '@/lib/number-format';
import { RIVAL_METRICS, rivalTable, type RivalMetric } from '@/lib/rivals-table';
import { HEAT_PILL, amberHeat } from '@/lib/heat-pill';
import type { DataHealthFilters, DataHealthRun } from '@/lib/data-health';
import { cn } from '@/lib/utils';
import { ChosenFirstPanel } from './_chosen-first';
import { InfoTip } from './_kpi-cards';
import { PlatformHead, RivalName } from './_rival-cells';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

type RivalTab = RivalMetric | 'chosenFirst';
const RIVAL_TABS: readonly RivalTab[] = [...RIVAL_METRICS, 'chosenFirst'];

/**
 * "You vs. rivals" (owner's mockup, 21 Dec 2026): every tracked brand on one
 * metric, Visibility, Share of voice or Position, your row marked, each
 * with its logo. Visibility splits by AI platform, ChatGPT, Gemini and Google
 * AI Overviews first; the brand and its overall value stay in place while the
 * platforms scroll sideways. Position reads as a place, "#1.4", best first,
 * with each brand's gap to the leader (owner, 21 Dec 2026); no Sentiment tab,
 * as rivals' tone isn't measured. Chosen first (#3835) is a tab of its own
 * read, made when it opens (_chosen-first.tsx).
 */
export function RivalsCard({
  data,
  entities,
  brandId,
  filters,
  run,
  className,
}: {
  data: CompetitorComparisonData;
  /** The trend's brands, for each one's logo or domain. */
  entities: VisibilityRateTrendEntity[];
  /** For Chosen first's own read: the brand, the page's filters and its last run. */
  brandId: string;
  filters: DataHealthFilters & { model: string };
  run?: DataHealthRun | null;
  className?: string;
}) {
  const t = useTranslations('insights.rivals');
  const locale = useLocale();
  const f = numberFormat(locale);
  const [tab, setTab] = useState<RivalTab>('visibility');
  const [chosenFirstIn, setChosenFirstIn] = useState(false);
  const chosenFirst = tab === 'chosenFirst';
  const metric: RivalMetric = chosenFirst ? 'visibility' : tab;
  const table = rivalTable(data, metric);
  const values = table.rows.flatMap((r) => [r.all, ...r.cells]).filter((v) => v !== null);
  const max = Math.max(0, ...values);
  const position = metric === 'position';
  // The leader's place: the first row's, as position sorts best first.
  const leader = position ? (table.rows[0]?.all ?? null) : null;

  const show = (v: number | null) =>
    v === null ? '—' : position ? t('place', { place: f.number(v, 1) }) : f.percent(v, 0);

  return (
    <Card data-slot="rivals-card" className={className}>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 pb-2">
        <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
        <InfoTip content={t('tip')} />
        <div className="ms-auto flex max-w-full items-center gap-2">
          <div
            role="tablist"
            aria-label={t('metricLabel')}
            className="inline-flex min-w-0 flex-wrap rounded-2xl bg-muted p-0.5"
          >
            {RIVAL_TABS.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={tab === m}
                data-metric={m}
                onClick={() => setTab(m)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  tab === m
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(`metric.${m}`)}
              </button>
            ))}
          </div>
          {/* Chosen first is read when it opens: its picture shows once it's in. */}
          {(!chosenFirst || chosenFirstIn) && <CardImage card="you-vs-rivals" />}
        </div>
      </CardHeader>
      {chosenFirst ? (
        <ChosenFirstPanel
          brandId={brandId}
          filters={filters}
          run={run}
          brands={data.brands}
          entities={entities}
          onShown={setChosenFirstIn}
        />
      ) : (
        <CardContent className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">{t(`about.${metric}`)}</p>
          <div
            className={cn('overflow-x-auto rounded-lg border', TABLE_SURFACE)}
            data-slot="rivals-scroll"
          >
            <table className="w-full min-w-max text-sm" aria-label={t(`metric.${metric}`)}>
              <thead>
                <tr className="border-b text-[11px] text-muted-foreground">
                  <th className="sticky start-0 z-10 bg-card px-3 py-2 text-start font-medium">
                    {t('brand')}
                  </th>
                  <th className="sticky start-[11rem] z-10 bg-card px-3 py-2 text-end font-medium shadow-[6px_0_6px_-6px_rgba(0,0,0,0.15)] rtl:shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)]">
                    {t('all')}
                  </th>
                  {position && (
                    <th className="px-3 py-2 text-start font-medium">{t('vsLeader')}</th>
                  )}
                  {table.platforms.map((p) => (
                    <th
                      key={p}
                      data-platform={p}
                      className="min-w-[4.5rem] px-1.5 py-2 font-medium"
                    >
                      <PlatformHead name={p} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => {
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
                          row.all === null && 'font-normal text-muted-foreground',
                        )}
                      >
                        {show(row.all)}
                      </td>
                      {position && (
                        <td className="px-3 py-2" data-slot="rivals-gap">
                          {row.all !== null && leader !== null && (
                            <span className="flex items-center gap-2 text-xs tabular-nums">
                              {/* Full for the leader, shorter the further down the answers. */}
                              <span
                                className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                                aria-hidden
                              >
                                <span
                                  className="block h-full rounded-full bg-amber-500 dark:bg-amber-400"
                                  style={{ width: `${Math.round((leader / row.all) * 100)}%` }}
                                />
                              </span>
                              <span
                                className={
                                  row.all === leader ? 'font-medium' : 'text-muted-foreground'
                                }
                              >
                                {row.all === leader
                                  ? t('leader')
                                  : t('behind', { places: f.number(row.all - leader, 1) })}
                              </span>
                            </span>
                          )}
                        </td>
                      )}
                      {row.cells.map((v, i) => (
                        <td key={table.platforms[i]} className="px-1.5 py-1.5 text-center">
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
          {table.platforms.length > 0 && (
            <p
              className="text-xs text-muted-foreground"
              data-slot="rivals-platforms-note"
              data-card-image="skip"
            >
              {t('platformsNote', { count: table.platforms.length })}
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
