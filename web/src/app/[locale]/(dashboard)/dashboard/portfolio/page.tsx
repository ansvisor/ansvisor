'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, Pencil } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { getPortfolio } from '@/lib/actions/portfolio';
import { listMembers } from '@/lib/actions/team';
import { useUserRole } from '@/hooks/use-user-role';
import {
  ALL,
  NONE,
  NO_FILTER,
  PORTFOLIO_SORTS,
  PORTFOLIO_WEEKS,
  clientGroups,
  filterPortfolio,
  hasPortfolio,
  revenueChange,
  sortPortfolio,
  summarizePortfolio,
  type PortfolioBrand,
  type PortfolioBulkAction,
  type PortfolioBulkResult,
  type PortfolioFilter,
  type PortfolioSort,
} from '@/lib/portfolio';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { PORTFOLIO_TABS, portfolioTabOf, type PortfolioTab } from '@/lib/portfolio-work';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { CardImage, CardImageRow, CardImageScope } from '@/components/card-image';
import { BrandAvatar } from '@/components/brand-avatar';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PortfolioDetailsDialog, type PortfolioPerson } from './_details-dialog';
import { PortfolioBulkBar } from './_bulk-actions';
import { FilterSelect } from './_filter-select';
import { SummaryCard } from './_summary-card';
import { PortfolioWorkTab } from './_work-tab';
import { cn } from '@/lib/utils';

/** Where a row opens: the brand's Visibility. */
const BRAND_HOME = '/dashboard/insights';

/**
 * Portfolio (development plan, item 06): every brand of the account on one
 * screen, for an account with two brands or more. With fewer it isn't
 * offered, and its address opens Visibility.
 */
export default function PortfolioPage() {
  const t = useTranslations('brands.portfolio');
  const tBrands = useTranslations('brands');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const { brands, loaded, setActiveBrand } = useBrandStore();
  const shown = hasPortfolio(brands);
  const [rows, setRows] = useState<PortfolioBrand[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<PortfolioSort>('drops');
  const [filter, setFilter] = useState<PortfolioFilter>(NO_FILTER);
  // The workspace's members, for owners' names; empty when they couldn't be read.
  const [people, setPeople] = useState<PortfolioPerson[]>([]);
  const [editing, setEditing] = useState<PortfolioBrand | null>(null);
  // Brands ticked for a bulk action (Admins and Managers); a filter change clears them.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const { canManage } = useUserRole();
  // Visibility or Work (unified work, PR 7), kept in the address as ?tab=work;
  // null until the address is read, so neither tab reads before it is known.
  const [tab, setTab] = useState<PortfolioTab | null>(null);

  useEffect(() => {
    if (loaded && !shown) router.replace(BRAND_HOME);
  }, [loaded, shown, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setTab(portfolioTabOf(readUrlParam('tab')));
  }, []);

  const visibilityTab = tab === 'visibility';
  const visibilityRead = rows !== null;
  useEffect(() => {
    // Visibility's figures are read the first time its tab shows.
    if (!shown || !visibilityTab || visibilityRead) return;
    let active = true;
    getPortfolio()
      .then((read) => {
        if (active) setRows(read);
      })
      .catch((err) => {
        console.error('[portfolio] load failed', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [shown, attempt, visibilityTab, visibilityRead]);

  useEffect(() => {
    if (!shown) return;
    let active = true;
    listMembers()
      .then((members) => {
        if (active) {
          setPeople(members.map((m) => ({ id: m.userId, name: m.fullName || m.email })));
        }
      })
      .catch((err) => console.error('[portfolio] members load failed', err));
    return () => {
      active = false;
    };
  }, [shown]);

  const groups = useMemo(() => clientGroups(rows ?? [], locale), [rows, locale]);
  // A filter on a client or a person no brand has any more (after an edit) lets go.
  const activeFilter = useMemo<PortfolioFilter>(() => {
    const clientGone =
      filter.client !== ALL && filter.client !== NONE && !groups.includes(filter.client);
    const ownerGone =
      filter.owner !== ALL &&
      filter.owner !== NONE &&
      !rows?.some((brand) => brand.ownerId === filter.owner);
    return {
      client: clientGone ? ALL : filter.client,
      owner: ownerGone ? ALL : filter.owner,
    };
  }, [filter, groups, rows]);
  const filtered = useMemo(
    () => (rows ? filterPortfolio(rows, activeFilter, locale) : []),
    [rows, activeFilter, locale],
  );
  const sorted = useMemo(() => sortPortfolio(filtered, sort, locale), [filtered, sort, locale]);
  // The cards follow the filter: one client's brands, or one person's.
  const summary = useMemo(() => summarizePortfolio(filtered), [filtered]);
  const personName = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  // Only ticked brands the table shows: a bulk action never reaches a hidden one.
  const chosen = useMemo(
    () => sorted.filter((brand) => selected.has(brand.id)),
    [sorted, selected],
  );

  if (!shown) return null;

  const changeTab = (next: PortfolioTab) => {
    setTab(next);
    writeUrlParams({ tab: next }, { tab: 'visibility' });
  };

  const score = (value: number | null) =>
    value === null
      ? '—'
      : format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const open = (brandId: string) => {
    setActiveBrand(brandId);
    router.push(BRAND_HOME);
  };
  const owners = people.filter((person) => rows?.some((brand) => brand.ownerId === person.id));
  const clientItems = [
    { value: ALL, label: t('filters.allClients') },
    ...groups.map((group) => ({ value: group, label: group })),
    { value: NONE, label: t('filters.noClient') },
  ];
  const ownerItems = [
    { value: ALL, label: t('filters.anyone') },
    ...owners.map((person) => ({ value: person.id, label: person.name })),
    { value: NONE, label: t('filters.noOwner') },
  ];
  // Filters show once a brand has a client group or an owner.
  const filterable = Boolean(rows?.some((brand) => brand.clientGroup || brand.ownerId));
  const filteredOut = activeFilter.client !== ALL || activeFilter.owner !== ALL;
  const changeFilter = (next: PortfolioFilter) => {
    setFilter(next);
    setSelected(new Set());
  };
  const toggle = (brandId: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(brandId);
      else next.delete(brandId);
      return next;
    });
  const allChosen = sorted.length > 0 && chosen.length === sorted.length;
  // What a bulk action changed shows in the table at once.
  const bulkFinished = (action: PortfolioBulkAction, results: Map<string, PortfolioBulkResult>) => {
    const now = new Date().toISOString();
    setRows((current) =>
      current
        ? current.map((brand) =>
            results.get(brand.id)?.outcome !== 'done'
              ? brand
              : action === 'pause'
                ? { ...brand, isActive: false }
                : { ...brand, lastReport: now },
          )
        : current,
    );
  };

  // The filters picked, on the pictures: whose brands these are.
  const imageRange = [
    activeFilter.client !== ALL && clientItems.find((i) => i.value === activeFilter.client)?.label,
    activeFilter.owner !== ALL && ownerItems.find((i) => i.value === activeFilter.owner)?.label,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>

      <div
        role="tablist"
        aria-label={t('tabs.label')}
        className="flex h-8 w-fit items-center gap-0.5 rounded-md border p-0.5 dark:bg-muted/40"
      >
        {PORTFOLIO_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            data-action={`portfolio.tab.${key}`}
            onClick={() => changeTab(key)}
            className={cn(
              'flex h-full items-center rounded-[5px] px-3 text-xs font-medium transition-colors',
              tab === key ? SEGMENT_ON : SEGMENT_OFF,
            )}
          >
            {t(`tabs.${key}`)}
          </button>
        ))}
      </div>

      {tab === null ? null : tab === 'work' ? (
        <PortfolioWorkTab people={people} />
      ) : failed ? (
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
              {t('retry')}
            </Button>
          </CardContent>
        </Card>
      ) : rows === null ? (
        <div className="space-y-6" data-testid="portfolio-loading">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : (
        <CardImageScope range={imageRange} brandId={null}>
          <CardImageRow
            card="portfolio-figures"
            title={t('title')}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <SummaryCard
              title={t('cards.brands')}
              value={format.number(summary.brands)}
              sub={t('cards.brandsSub')}
            />
            <SummaryCard
              title={t('cards.visibility')}
              value={score(summary.averageVisibility)}
              sub={
                summary.averageChange === null ? (
                  t('cards.visibilityNoChange')
                ) : (
                  <Change value={summary.averageChange} suffix={t('cards.thisWeek')} />
                )
              }
            />
            <SummaryCard
              title={t('cards.down')}
              value={format.number(summary.down)}
              sub={t('cards.downSub', { count: summary.lostPrompts })}
            />
            <SummaryCard
              title={t('cards.actions')}
              value={format.number(summary.openActions)}
              sub={t('cards.actionsSub')}
            />
          </CardImageRow>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-base">{t('tableTitle')}</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <div role="group" aria-label={t('sortLabel')} className="flex flex-wrap gap-1.5">
                  {PORTFOLIO_SORTS.map((key) => (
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
                {sorted.length > 0 && <CardImage card="portfolio-brands" />}
              </div>
              {filterable && (
                <div
                  className="flex w-full flex-wrap items-center gap-2"
                  data-testid="portfolio-filters"
                >
                  <FilterSelect
                    label={t('filters.client')}
                    items={clientItems}
                    value={activeFilter.client}
                    onChange={(client) => changeFilter({ ...activeFilter, client })}
                  />
                  <FilterSelect
                    label={t('filters.owner')}
                    items={ownerItems}
                    value={activeFilter.owner}
                    onChange={(owner) => changeFilter({ ...activeFilter, owner })}
                  />
                  {filteredOut && (
                    <Button variant="ghost" size="sm" onClick={() => changeFilter(NO_FILTER)}>
                      {t('filters.clear')}
                    </Button>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {canManage && chosen.length > 0 && (
                <div data-card-image="skip">
                  <PortfolioBulkBar
                    brands={chosen}
                    onClear={() => setSelected(new Set())}
                    onFinished={bulkFinished}
                  />
                </div>
              )}
              <table className="w-full min-w-[980px] text-sm">
                <thead>
                  <tr className="border-b text-start text-xs text-muted-foreground">
                    {canManage && (
                      <th data-card-image="skip" className="w-8 py-2 pe-2">
                        <Checkbox
                          aria-label={t('bulk.selectAll')}
                          data-action="portfolio.selectAll"
                          disabled={sorted.length === 0}
                          checked={allChosen ? true : chosen.length > 0 ? 'indeterminate' : false}
                          onCheckedChange={() =>
                            setSelected(
                              allChosen ? new Set() : new Set(sorted.map((brand) => brand.id)),
                            )
                          }
                        />
                      </th>
                    )}
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.brand')}</th>
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.client')}</th>
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.owner')}</th>
                    <th className="py-2 pe-3 text-start font-medium">
                      {t('columns.visibility', { weeks: PORTFOLIO_WEEKS })}
                    </th>
                    <th className="py-2 pe-3 text-start font-medium">{t('columns.change')}</th>
                    <th className="py-2 pe-3 text-end font-medium">
                      <span className="inline-flex items-center gap-1">
                        {t('columns.aiRevenue', { weeks: PORTFOLIO_WEEKS })}
                        <InfoTip
                          label={t('columns.aiRevenueWhy')}
                          text={t('columns.aiRevenueInfo', { weeks: PORTFOLIO_WEEKS })}
                        />
                      </span>
                    </th>
                    <th className="py-2 pe-3 text-end font-medium">{t('columns.lost')}</th>
                    <th className="py-2 pe-3 text-end font-medium">{t('columns.actions')}</th>
                    <th className="py-2 text-start font-medium">{t('columns.report')}</th>
                    {canManage && (
                      <th data-card-image="skip" className="w-10 py-2">
                        <span className="sr-only">{t('columns.edit')}</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sorted.length === 0 && (
                    <tr>
                      <td
                        colSpan={canManage ? 11 : 9}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {t('filters.empty')}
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
                      {canManage && (
                        // Ticking, or a click beside the box, never opens the brand.
                        <td
                          data-card-image="skip"
                          className="py-3 pe-2"
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          <Checkbox
                            aria-label={t('bulk.select', { name: brand.name })}
                            data-action="portfolio.select"
                            checked={selected.has(brand.id)}
                            onCheckedChange={(on) => toggle(brand.id, on === true)}
                          />
                        </td>
                      )}
                      <td className="py-3 pe-3">
                        <div className="flex items-center gap-2.5">
                          <BrandAvatar
                            logoUrl={brand.logoUrl ?? undefined}
                            name={brand.name}
                            primaryDomain={brand.domain ?? undefined}
                            className="h-7 w-7 shrink-0 rounded-md bg-zinc-50 dark:bg-zinc-100"
                          />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate font-medium">
                              <span className="truncate">{brand.name}</span>
                              {!brand.isActive && (
                                <span className="shrink-0 rounded bg-amber-500/15 px-1 py-px text-[9px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">
                                  {tBrands('paused')}
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {brand.failed ? t('rowFailed') : brand.domain}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="max-w-40 truncate py-3 pe-3" data-col="client">
                        {brand.clientGroup ?? <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="max-w-40 truncate py-3 pe-3" data-col="owner">
                        {(brand.ownerId && personName.get(brand.ownerId)) ?? (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-3 pe-3">
                        <div className="flex items-center gap-3">
                          <span className="w-10 font-semibold tabular-nums">
                            {score(brand.visibility)}
                          </span>
                          <Sparkline
                            values={brand.trend}
                            label={t('trendLabel', {
                              values: brand.trend.map(score).join(', '),
                            })}
                          />
                        </div>
                      </td>
                      <td className="py-3 pe-3">
                        {brand.change === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <Change value={brand.change} />
                        )}
                      </td>
                      <td className="py-3 pe-3 text-end" data-col="aiRevenue">
                        <Revenue brand={brand} locale={locale} />
                      </td>
                      <td
                        className={cn(
                          'py-3 pe-3 text-end tabular-nums',
                          brand.lostPrompts ? 'font-medium' : 'text-muted-foreground',
                        )}
                      >
                        {brand.lostPrompts === null ? '—' : format.number(brand.lostPrompts)}
                      </td>
                      <td className="py-3 pe-3 text-end tabular-nums">
                        {brand.openActions === null ? '—' : format.number(brand.openActions)}
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {brand.lastReport
                          ? format.dateTime(new Date(brand.lastReport), {
                              month: 'short',
                              day: 'numeric',
                            })
                          : t('noReport')}
                      </td>
                      {canManage && (
                        <td data-card-image="skip" className="py-3 text-end">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t('details.edit', { name: brand.name })}
                            data-action="portfolio.details"
                            onClick={(event) => {
                              event.stopPropagation();
                              setEditing(brand);
                            }}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted-foreground">
                {t('footer', { weeks: PORTFOLIO_WEEKS })}
              </p>
            </CardContent>
          </Card>
        </CardImageScope>
      )}

      {canManage && (
        <PortfolioDetailsDialog
          brand={editing}
          groups={groups}
          people={people}
          onClose={() => setEditing(null)}
          onSaved={(brandId, details) =>
            setRows((current) =>
              current
                ? current.map((brand) => (brand.id === brandId ? { ...brand, ...details } : brand))
                : current,
            )
          }
        />
      )}
    </div>
  );
}

/** A change in points: an arrow and a sign, red down and green up, never colour alone. */
function Change({ value, suffix }: { value: number; suffix?: string }) {
  const format = useFormatter();
  const t = useTranslations('brands.portfolio');
  const text = format.number(value, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });
  const Icon = value < 0 ? ArrowDown : value > 0 ? ArrowUp : null;
  return (
    <span
      data-change={value}
      aria-label={t('changeLabel', { change: text })}
      className={cn(
        'inline-flex items-center gap-0.5 font-medium tabular-nums',
        value < 0
          ? 'text-red-600 dark:text-red-400'
          : value > 0
            ? 'text-green-700 dark:text-green-400'
            : 'text-muted-foreground',
      )}
    >
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {text}
      {suffix && <span className="ms-1 font-normal text-muted-foreground">{suffix}</span>}
    </span>
  );
}

/**
 * AI revenue over the last weeks, in the brand's own Analytics currency (said
 * to be unknown until the sync has read it), with the change against the
 * weeks before.
 */
function Revenue({ brand, locale }: { brand: PortfolioBrand; locale: string }) {
  const format = useFormatter();
  const t = useTranslations('brands.portfolio');
  const tCurrency = useTranslations('traffic.currency');
  if (!brand.aiRevenue) return <span className="text-muted-foreground">—</span>;
  const change = revenueChange(brand.aiRevenue);
  const changeText =
    change === null
      ? null
      : format.number(change / 100, { style: 'percent', signDisplay: 'exceptZero' });
  return (
    <div className="flex flex-col items-end tabular-nums">
      <span className="font-semibold">
        {formatMoneyIn(brand.aiRevenue.current, brand.aiRevenue.currency, 0, locale)}
      </span>
      {!brand.aiRevenue.currency && (
        <span className="text-xs text-muted-foreground">{tCurrency('short')}</span>
      )}
      {changeText && change !== null && (
        <span
          data-change={change}
          aria-label={t('revenueChangeLabel', { change: changeText })}
          className={cn(
            'text-xs',
            change < 0
              ? 'text-red-600 dark:text-red-400'
              : change > 0
                ? 'text-green-700 dark:text-green-400'
                : 'text-muted-foreground',
          )}
        >
          {changeText}
        </span>
      )}
    </div>
  );
}

/**
 * The last weeks' scores as a line, each brand on its own scale: a 2px line
 * with a dot on this week. A week with no answers leaves a gap.
 */
function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const known = values.filter((v): v is number => v !== null);
  const width = 72;
  const height = 22;
  if (known.length < 2) {
    return <span className="inline-block w-[72px] text-xs text-muted-foreground">—</span>;
  }
  const min = Math.min(...known);
  const max = Math.max(...known);
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) =>
    max === min ? height / 2 : height - 3 - ((v - min) / (max - min)) * (height - 6);
  const segments: string[] = [];
  let path = '';
  values.forEach((v, i) => {
    if (v === null) {
      if (path) segments.push(path);
      path = '';
      return;
    }
    path += `${path ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
  });
  if (path) segments.push(path);
  const lastIndex = values.length - 1;
  const last = values[lastIndex];
  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 text-foreground"
    >
      <title>{label}</title>
      {segments.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {last !== null && <circle cx={x(lastIndex)} cy={y(last)} r={2.5} fill="currentColor" />}
    </svg>
  );
}
