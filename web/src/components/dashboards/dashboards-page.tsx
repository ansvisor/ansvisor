'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LayoutDashboard, Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { StageFilter } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_stage-filter';
import { useServerErrorText } from '@/hooks/use-server-error';
import {
  createDashboard,
  getDashboard,
  listDashboards,
  type Dashboard,
  type DashboardSummary,
} from '@/lib/actions/dashboards';
import { DEFAULT_DASHBOARD_RANGE } from '@/lib/dashboards/reads';
import {
  DASHBOARD_RANGES,
  DASHBOARD_TEMPLATES,
  type DashboardFilters,
  type DashboardTemplate,
} from '@/lib/dashboards/schema';
import { modelFamilies, modelLabel } from '@/lib/model-families';
import { formatRegionDisplay } from '@/lib/region';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { getBrandFilterOptions, getTopics } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Topic } from '@/types';
import { DashboardGrid } from './dashboard-grid';
import { useDashboardReads } from './use-dashboard-reads';

const modelName = (value: string) => modelLabel(value.split(',')[0]);

/**
 * Dashboards (#3643): a brand's own views built from widgets, each the same
 * card its page shows. The dashboard open is in the address (?id=); its
 * filter bar starts from what the dashboard saved and applies to every
 * widget that has no filters of its own.
 */
export function DashboardsPage() {
  const t = useTranslations('dashboards');
  const locale = useLocale();
  const brand = useBrandStore((s) => s.getActiveBrand());
  const brandId = brand?.id ?? '';
  const serverError = useServerErrorText();
  const { guard } = useUpgradeGate();

  const [list, setList] = useState<DashboardSummary[] | null>(null);
  const [openId, setOpenId] = useState('');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [bar, setBar] = useState<DashboardFilters>({});
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [options, setOptions] = useState<{ models: string[]; regions: string[] } | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);

  // The brand's dashboards; the one in the address, else the most recent.
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    setList(null);
    void listDashboards(brandId).then((rows) => {
      if (!live) return;
      setList(rows);
      const asked = readUrlParam('id');
      setOpenId(rows.some((d) => d.id === asked) ? asked : (rows[0]?.id ?? ''));
    });
    return () => {
      live = false;
    };
  }, [brandId]);

  useEffect(() => {
    if (!openId) {
      setDashboard(null);
      return;
    }
    let live = true;
    setLoadingDashboard(true);
    void getDashboard(openId)
      .then((d) => {
        if (!live) return;
        setDashboard(d);
        setBar(d?.filters ?? {});
      })
      .finally(() => {
        if (live) setLoadingDashboard(false);
      });
    writeUrlParams({ id: openId });
    return () => {
      live = false;
    };
  }, [openId]);

  // The filter bar's choices, as the Overview's.
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    void getBrandFilterOptions(brandId)
      .then((o) => live && setOptions(o))
      .catch(() => live && setOptions({ models: [], regions: [] }));
    void getTopics(brandId)
      .then((rows) => live && setTopics(rows))
      .catch(() => live && setTopics([]));
    return () => {
      live = false;
    };
  }, [brandId]);

  const widgets = useMemo(() => dashboard?.widgets ?? [], [dashboard]);
  const reads = useDashboardReads(brandId, widgets, bar, attempt);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const set = (patch: Partial<DashboardFilters>) => {
    const next: DashboardFilters = { ...bar, ...patch };
    for (const key of Object.keys(next) as (keyof DashboardFilters)[]) {
      if (!next[key]) delete next[key];
    }
    setBar(next);
  };

  const create = async (template: DashboardTemplate) => {
    if (!brandId) return;
    setCreating(true);
    try {
      const result = await createDashboard(brandId, t(`templates.${template}.name`), template);
      if (!result.ok) {
        toast.error(t(result.error === 'limit' ? 'errors.limit' : 'errors.createFailed'));
        return;
      }
      setList(await listDashboards(brandId));
      setOpenId(result.id);
    } catch (err) {
      toast.error(serverError(err, t('errors.createFailed')));
    } finally {
      setCreating(false);
    }
  };

  const models = useMemo(
    () => modelFamilies(options?.models ?? []).sort((a, b) => a.localeCompare(b)),
    [options],
  );
  const range = bar.range ?? DEFAULT_DASHBOARD_RANGE;

  const templateMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" variant="outline" className="gap-1.5" disabled={creating}>
            {creating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden />
            )}
            {t('new')}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-64">
        {DASHBOARD_TEMPLATES.map((template) => (
          <DropdownMenuItem
            key={template}
            data-template={template}
            onClick={guard(() => void create(template), { action: t('new') })}
          >
            <div className="flex flex-col">
              <span className="text-sm">{t(`templates.${template}.name`)}</span>
              <span className="text-xs text-muted-foreground">
                {t(`templates.${template}.description`)}
              </span>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4">
      <HeaderWithAiUsage>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
      </HeaderWithAiUsage>

      {list === null ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : list.length === 0 ? (
        <Card data-slot="dashboards-empty" className="border-dashed">
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <LayoutDashboard className="h-8 w-8 text-muted-foreground" aria-hidden />
            <h2 className="text-lg font-semibold">{t('empty.title')}</h2>
            <p className="max-w-md text-sm text-muted-foreground">{t('empty.body')}</p>
            <p className="mt-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('empty.templates')}
            </p>
            <div className="grid w-full max-w-3xl grid-cols-1 gap-3 text-start sm:grid-cols-3">
              {DASHBOARD_TEMPLATES.map((template) => (
                <button
                  key={template}
                  type="button"
                  data-template={template}
                  disabled={creating}
                  onClick={guard(() => void create(template), { action: t('new') })}
                  className="rounded-xl border bg-card p-3 text-start transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <span className="block text-sm font-medium">
                    {t(`templates.${template}.name`)}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t(`templates.${template}.description`)}
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" data-slot="dashboards-toolbar">
            <FilterSelect
              label={t('dashboard')}
              value={openId}
              options={list.map((d) => ({ value: d.id, label: d.name }))}
              onChange={(id) => id && setOpenId(id)}
            />
            {dashboard && (
              <Badge variant="outline" className="text-xs font-normal">
                {t(`visibility.${dashboard.visibility}`)}
              </Badge>
            )}
            <div className="ms-auto">{templateMenu}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2" data-slot="dashboards-filters">
            <div
              role="group"
              aria-label={t('range')}
              className="flex overflow-hidden rounded-lg border bg-transparent text-xs dark:bg-muted/40"
            >
              {DASHBOARD_RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={range === r}
                  onClick={() => set({ range: r })}
                  className={cn('px-3 py-1.5', range === r ? SEGMENT_ON : SEGMENT_OFF)}
                >
                  {t(`ranges.${r}`)}
                </button>
              ))}
            </div>
            <StageFilter
              value={bar.stage ?? ''}
              onChange={(stage) => set({ stage: stage || undefined })}
            />
            {topics.length > 0 && (
              <FilterSelect
                label={t('filters.topic')}
                value={bar.topicId ?? ''}
                allLabel={t('filters.allTopics')}
                options={topics.map((topic) => ({ value: topic.id, label: topic.name }))}
                onChange={(topicId) => set({ topicId })}
              />
            )}
            <FilterSelect
              label={t('filters.region')}
              value={bar.region ?? ''}
              allLabel={t('filters.allRegions')}
              options={(options?.regions ?? []).map((r) => ({
                value: r,
                label: formatRegionDisplay(r, locale),
              }))}
              display={(r) => formatRegionDisplay(r, locale)}
              onChange={(region) => set({ region })}
            />
            <FilterSelect
              label={t('filters.platform')}
              value={bar.platform ?? ''}
              allLabel={t('filters.allPlatforms')}
              options={models.map((m) => ({ value: m, label: modelName(m) }))}
              display={modelName}
              onChange={(platform) => set({ platform })}
            />
          </div>

          {loadingDashboard || !dashboard ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : dashboard.widgets.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t('noWidgets')}
              </CardContent>
            </Card>
          ) : (
            <DashboardGrid
              brandId={brandId}
              widgets={dashboard.widgets}
              bar={bar}
              reads={reads}
              onRetry={retry}
            />
          )}
        </>
      )}
    </div>
  );
}
