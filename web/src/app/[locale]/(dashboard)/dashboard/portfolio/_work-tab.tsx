'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { getPortfolioWork } from '@/lib/actions/portfolio-work';
import { monthSoFar } from '@/lib/insights-this-month';
import {
  ALL,
  NONE,
  NO_FILTER,
  clientGroups,
  filterPortfolio,
  type PortfolioFilter,
} from '@/lib/portfolio';
import {
  WORK_BRAND_HOME,
  WORK_SORTS,
  sortWork,
  summarizeWork,
  type PortfolioWorkBrand,
  type WorkSort,
} from '@/lib/portfolio-work';
import { BrandAvatar } from '@/components/brand-avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { FilterSelect } from './_filter-select';
import { SummaryCard } from './_summary-card';
import type { PortfolioPerson } from './_details-dialog';

/** The browser's date, as the due dates are kept (YYYY-MM-DD). */
function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Portfolio › Work (unified work, PR 7): each brand's work, as its own
 * Actions counts it, with Client and Owner filters as on Visibility. A row
 * opens the brand's Actions › Summary.
 */
export function PortfolioWorkTab({ people }: { people: PortfolioPerson[] }) {
  const t = useTranslations('brands.portfolio.work');
  const tPortfolio = useTranslations('brands.portfolio');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { setActiveBrand } = useBrandStore();
  const [rows, setRows] = useState<PortfolioWorkBrand[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<WorkSort>('stuck');
  const [filter, setFilter] = useState<PortfolioFilter>(NO_FILTER);

  useEffect(() => {
    let active = true;
    const now = new Date();
    getPortfolioWork({ ...monthSoFar(now), today: localDay(now) })
      .then((read) => {
        if (active) setRows(read);
      })
      .catch((err) => {
        console.error('[portfolio-work] load failed', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const groups = useMemo(() => clientGroups(rows ?? [], locale), [rows, locale]);
  // A filter on a client or a person no brand has any more lets go.
  const activeFilter = useMemo<PortfolioFilter>(() => {
    const clientGone =
      filter.client !== ALL && filter.client !== NONE && !groups.includes(filter.client);
    const ownerGone =
      filter.owner !== ALL &&
      filter.owner !== NONE &&
      !rows?.some((brand) => brand.ownerId === filter.owner);
    return { client: clientGone ? ALL : filter.client, owner: ownerGone ? ALL : filter.owner };
  }, [filter, groups, rows]);
  const filtered = useMemo(
    () => (rows ? filterPortfolio(rows, activeFilter, locale) : []),
    [rows, activeFilter, locale],
  );
  const sorted = useMemo(() => sortWork(filtered, sort, locale), [filtered, sort, locale]);
  const summary = useMemo(() => summarizeWork(filtered), [filtered]);
  const personName = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);

  if (failed) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 py-6 text-sm text-muted-foreground">
          {t('loadFailed')}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {tPortfolio('retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (rows === null) {
    return (
      <div className="space-y-6" data-testid="portfolio-work-loading">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const count = (value: number | null) => (value === null ? '—' : format.number(value));
  const month = format.dateTime(new Date(), { month: 'short' });
  const open = (brandId: string) => {
    setActiveBrand(brandId);
    router.push(WORK_BRAND_HOME);
  };
  const owners = people.filter((person) => rows.some((brand) => brand.ownerId === person.id));
  const clientItems = [
    { value: ALL, label: tPortfolio('filters.allClients') },
    ...groups.map((group) => ({ value: group, label: group })),
    { value: NONE, label: tPortfolio('filters.noClient') },
  ];
  const ownerItems = [
    { value: ALL, label: tPortfolio('filters.anyone') },
    ...owners.map((person) => ({ value: person.id, label: person.name })),
    { value: NONE, label: tPortfolio('filters.noOwner') },
  ];
  const filterable = rows.some((brand) => brand.clientGroup || brand.ownerId);
  const filteredOut = activeFilter.client !== ALL || activeFilter.owner !== ALL;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          title={t('cards.done', { month })}
          value={format.number(summary.done)}
          sub={t('cards.doneSub', {
            agents: summary.byAgents,
            team: summary.done - summary.byAgents,
          })}
        />
        <SummaryCard
          title={t('cards.suggested')}
          value={format.number(summary.suggested)}
          sub={t('cards.suggestedSub', { count: summary.suggestedBrands })}
        />
        <SummaryCard
          title={t('cards.review')}
          value={format.number(summary.inReview)}
          sub={t('cards.reviewSub')}
        />
        <SummaryCard
          title={t('cards.stuck')}
          value={format.number(summary.stuck)}
          sub={t('cards.stuckSub')}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-base">{t('tableTitle')}</CardTitle>
          <div role="group" aria-label={t('sortLabel')} className="flex flex-wrap gap-1.5">
            {WORK_SORTS.map((key) => (
              <button
                key={key}
                type="button"
                data-sort={key}
                aria-pressed={sort === key}
                onClick={() => setSort(key)}
                className={cn(
                  'inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition-colors',
                  sort === key
                    ? 'border-foreground bg-foreground text-background'
                    : 'hover:bg-muted/50',
                )}
              >
                {t(`sorts.${key}`)}
              </button>
            ))}
          </div>
          {filterable && (
            <div
              className="flex w-full flex-wrap items-center gap-2"
              data-testid="portfolio-work-filters"
            >
              <FilterSelect
                label={tPortfolio('filters.client')}
                items={clientItems}
                value={activeFilter.client}
                onChange={(client) => setFilter({ ...activeFilter, client })}
              />
              <FilterSelect
                label={tPortfolio('filters.owner')}
                items={ownerItems}
                value={activeFilter.owner}
                onChange={(owner) => setFilter({ ...activeFilter, owner })}
              />
              {filteredOut && (
                <Button variant="ghost" size="sm" onClick={() => setFilter(NO_FILTER)}>
                  {tPortfolio('filters.clear')}
                </Button>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="py-2 pe-3 text-start font-medium">{tPortfolio('columns.brand')}</th>
                <th className="py-2 pe-3 text-start font-medium">{tPortfolio('columns.owner')}</th>
                <th className="py-2 pe-3 text-end font-medium">{t('columns.suggested')}</th>
                <th className="py-2 pe-3 text-end font-medium">{t('columns.toDo')}</th>
                <th className="py-2 pe-3 text-end font-medium">{t('columns.inProgress')}</th>
                <th className="py-2 pe-3 text-end font-medium">{t('columns.done', { month })}</th>
                <th className="py-2 pe-3 text-start font-medium">{t('columns.split')}</th>
                <th className="py-2 pe-3 text-end font-medium">{t('columns.measured')}</th>
                <th className="py-2 text-end font-medium">{t('columns.stuck')}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
                    {tPortfolio('filters.empty')}
                  </td>
                </tr>
              )}
              {sorted.map((brand) => (
                <tr
                  key={brand.id}
                  data-brand={brand.id}
                  tabIndex={0}
                  aria-label={t('openBrand', { name: brand.name })}
                  onClick={() => open(brand.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      open(brand.id);
                    }
                  }}
                  className="cursor-pointer border-b last:border-0 hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                >
                  <td className="py-3 pe-3">
                    <div className="flex items-center gap-2.5">
                      <BrandAvatar
                        logoUrl={brand.logoUrl ?? undefined}
                        name={brand.name}
                        primaryDomain={brand.domain ?? undefined}
                        className="h-7 w-7 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{brand.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {brand.failed ? t('rowFailed') : brand.domain}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="max-w-40 truncate py-3 pe-3" data-col="owner">
                    {(brand.ownerId && personName.get(brand.ownerId)) ?? (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-3 pe-3 text-end tabular-nums" data-col="suggested">
                    {count(brand.suggested)}
                  </td>
                  <td className="py-3 pe-3 text-end tabular-nums" data-col="toDo">
                    {count(brand.toDo)}
                  </td>
                  <td className="py-3 pe-3 text-end tabular-nums" data-col="inProgress">
                    {count(brand.inProgress)}
                    {(brand.inReview ?? 0) > 0 && (
                      <span className="ms-1.5 rounded bg-amber-500/15 px-1 py-px text-[10px] font-medium text-amber-700 dark:text-amber-400">
                        {t('inReview', { count: brand.inReview ?? 0 })}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pe-3 text-end font-semibold tabular-nums" data-col="done">
                    {count(brand.done)}
                  </td>
                  <td className="py-3 pe-3" data-col="split">
                    <Split brand={brand} />
                  </td>
                  <td className="py-3 pe-3 text-end tabular-nums" data-col="measured">
                    {count(brand.measured)}
                  </td>
                  <td
                    className={cn(
                      'py-3 text-end tabular-nums',
                      brand.stuck
                        ? 'font-medium text-red-600 dark:text-red-400'
                        : 'text-muted-foreground',
                    )}
                    data-col="stuck"
                  >
                    {brand.stuck === 0 ? '—' : count(brand.stuck)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted-foreground">{t('footer')}</p>
        </CardContent>
      </Card>
    </div>
  );
}

/** This month's done work: by agents, then by the team, as a short bar with its counts. */
function Split({ brand }: { brand: PortfolioWorkBrand }) {
  const t = useTranslations('brands.portfolio.work');
  const format = useFormatter();
  if (!brand.done || brand.byAgents === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  const agents = brand.byAgents;
  const team = brand.done - agents;
  const label = t('splitLabel', { agents, team });
  return (
    <div className="flex items-center gap-2" aria-label={label} title={label}>
      <div className="flex h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="bg-foreground" style={{ width: `${(agents / brand.done) * 100}%` }} />
        <div
          className="bg-muted-foreground/40"
          style={{ width: `${(team / brand.done) * 100}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">
        {format.number(agents)} · {format.number(team)}
      </span>
    </div>
  );
}
