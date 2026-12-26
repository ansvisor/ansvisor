'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  LayoutDashboard,
  Link2,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { ReadError } from '@/components/brand-visibility/read-error';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { StageFilter } from '@/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_stage-filter';
import { useServerErrorText } from '@/hooks/use-server-error';
import { useUserRole } from '@/hooks/use-user-role';
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  saveDashboard,
  type Dashboard,
  type DashboardSummary,
} from '@/lib/actions/dashboards';
import { DEFAULT_DASHBOARD_RANGE } from '@/lib/dashboards/reads';
import {
  addWidget,
  moveWidget,
  moveWidgetTo,
  removeWidget,
  resizeWidget,
  updateWidget,
} from '@/lib/dashboards/layout';
import {
  DASHBOARD_RANGES,
  DASHBOARD_TEMPLATES,
  MAX_DASHBOARD_NAME,
  MAX_WIDGETS,
  WIDGET_TYPES,
  dashboardNameSchema,
  type DashboardFilters,
  type DashboardTemplate,
  type DashboardVisibility,
  type DashboardWidget,
} from '@/lib/dashboards/schema';
import { modelFamilies, modelLabel } from '@/lib/model-families';
import { formatRegionDisplay } from '@/lib/region';
import { readUrlParam, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import { getBrandFilterOptions, getTopics, openDashboards } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Topic } from '@/types';
import { DashboardGrid, DashboardGridSkeleton } from './dashboard-grid';
import { useDashboardReads } from './use-dashboard-reads';
import { DashboardShareDialog } from './dashboard-share-dialog';
import { WidgetSettingsDialog } from './widget-settings-dialog';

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
  const [listFailed, setListFailed] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  // The dashboard that came with the list: opening it reads nothing more.
  const cameWithList = useRef('');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [bar, setBar] = useState<DashboardFilters>({});
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [options, setOptions] = useState<{ models: string[]; regions: string[] } | null>(null);
  // Null until read: the filter holds its place meanwhile.
  const [topics, setTopics] = useState<Topic[] | null>(null);
  // The editor's draft (PR 3): null while the dashboard is only viewed.
  const [draft, setDraft] = useState<{ name: string; widgets: DashboardWidget[] } | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const { canManage } = useUserRole();

  // The brand's dashboards with the one to open, in one read: the one in the
  // address, else the most recent.
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    setList(null);
    setListFailed(false);
    setDraft(null);
    setOpenId('');
    setDashboard(null);
    openDashboards(brandId, readUrlParam('id')).then(
      ({ list: rows, dashboard: open }) => {
        if (!live) return;
        cameWithList.current = open?.id ?? '';
        setList(rows);
        setDashboard(open);
        setBar(open?.filters ?? {});
        setOpenId(open?.id ?? '');
      },
      () => live && setListFailed(true),
    );
    return () => {
      live = false;
    };
  }, [brandId, listAttempt]);

  useEffect(() => {
    if (!openId) {
      setDashboard(null);
      setLoadingDashboard(false);
      return;
    }
    if (cameWithList.current === openId) {
      setLoadingDashboard(false);
      writeUrlParams({ id: openId });
      return;
    }
    cameWithList.current = '';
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
    setTopics(null);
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

  // Never the last brand's widgets, read for the brand just opened.
  const widgets = useMemo(
    () => (dashboard?.brandId === brandId ? (draft?.widgets ?? dashboard.widgets) : []),
    [draft, dashboard, brandId],
  );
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

  const createBlank = async () => {
    if (!brandId) return;
    setCreating(true);
    try {
      const result = await createDashboard(brandId, t('blank.name'));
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

  const startEditing = () => {
    if (!dashboard) return;
    setDraft({ name: dashboard.name, widgets: dashboard.widgets });
  };
  const cancelEditing = () => {
    setDraft(null);
    setBar(dashboard?.filters ?? {});
  };
  const changeWidgets = useCallback(
    (change: (ws: DashboardWidget[]) => DashboardWidget[]) =>
      setDraft((d) => (d ? { ...d, widgets: change(d.widgets) } : d)),
    [],
  );
  const changeWidget = useCallback(
    (next: DashboardWidget) => changeWidgets((ws) => updateWidget(ws, next)),
    [changeWidgets],
  );

  const reload = async (id: string) => {
    const fresh = await getDashboard(id);
    setDashboard(fresh);
    setBar(fresh?.filters ?? {});
    setDraft(null);
  };

  const save = async () => {
    if (!dashboard || !draft) return;
    const name = dashboardNameSchema.safeParse(draft.name);
    if (!name.success) {
      toast.error(t('errors.nameRequired'));
      return;
    }
    setSaving(true);
    try {
      const result = await saveDashboard(
        dashboard.id,
        { name: name.data, visibility: dashboard.visibility, filters: bar, widgets: draft.widgets },
        dashboard.updatedAt,
      );
      if (!result.ok) {
        if (result.error === 'conflict') {
          toast.error(t('errors.conflict'), {
            action: { label: t('reload'), onClick: () => void reload(dashboard.id) },
          });
        } else {
          toast.error(t(result.error === 'forbidden' ? 'errors.forbidden' : 'errors.saveFailed'));
        }
        return;
      }
      setDashboard({
        ...dashboard,
        name: name.data,
        filters: bar,
        widgets: draft.widgets,
        updatedAt: result.updatedAt,
      });
      setList(
        (rows) =>
          rows?.map((row) =>
            row.id === dashboard.id
              ? { ...row, name: name.data, updatedAt: result.updatedAt }
              : row,
          ) ?? rows,
      );
      setDraft(null);
      toast.success(t('saved'));
    } catch (err) {
      toast.error(serverError(err, t('errors.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  /** Only the creator changes who sees a dashboard (a trigger refuses anyone else). */
  const setVisibility = async (visibility: DashboardVisibility) => {
    if (!dashboard) return;
    try {
      const result = await saveDashboard(
        dashboard.id,
        {
          name: dashboard.name,
          visibility,
          filters: dashboard.filters,
          widgets: dashboard.widgets,
        },
        dashboard.updatedAt,
      );
      if (!result.ok) {
        if (result.error === 'conflict') {
          toast.error(t('errors.conflict'), {
            action: { label: t('reload'), onClick: () => void reload(dashboard.id) },
          });
        } else {
          toast.error(t('errors.saveFailed'));
        }
        return;
      }
      setDashboard({ ...dashboard, visibility, updatedAt: result.updatedAt });
      setList(
        (rows) =>
          rows?.map((row) =>
            row.id === dashboard.id ? { ...row, visibility, updatedAt: result.updatedAt } : row,
          ) ?? rows,
      );
      toast.success(t(visibility === 'team' ? 'team.shared' : 'team.private'));
    } catch (err) {
      toast.error(serverError(err, t('errors.saveFailed')));
    }
  };

  const remove = async () => {
    if (!dashboard) return;
    setDeleting(true);
    try {
      const result = await deleteDashboard(dashboard.id);
      if (!result.ok) {
        toast.error(t('errors.deleteFailed'));
        return;
      }
      setConfirmDelete(false);
      setDraft(null);
      const rows = await listDashboards(brandId);
      setList(rows);
      setOpenId(rows[0]?.id ?? '');
      toast.success(t('deleted'));
    } catch (err) {
      toast.error(serverError(err, t('errors.deleteFailed')));
    } finally {
      setDeleting(false);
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
        <DropdownMenuItem
          data-template="blank"
          onClick={guard(() => void createBlank(), { action: t('new') })}
        >
          <div className="flex flex-col">
            <span className="text-sm">{t('blank.name')}</span>
            <span className="text-xs text-muted-foreground">{t('blank.description')}</span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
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

      {listFailed ? (
        <ReadError onRetry={() => setListAttempt((n) => n + 1)} />
      ) : list === null ? (
        <div className="space-y-4" aria-hidden data-slot="dashboards-loading">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-8 w-28" />
          </div>
          <Skeleton className="h-8 w-full max-w-2xl" />
          <DashboardGridSkeleton />
        </div>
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
          {draft ? (
            <div
              className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed bg-muted/30 p-2"
              data-slot="dashboards-editbar"
            >
              <Input
                aria-label={t('edit.name')}
                value={draft.name}
                maxLength={MAX_DASHBOARD_NAME}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="h-8 w-64 max-w-full bg-card text-sm"
              />
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={draft.widgets.length >= MAX_WIDGETS}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {t('edit.add')}
                    </Button>
                  }
                />
                <DropdownMenuContent align="start" className="w-72">
                  {WIDGET_TYPES.map((type) => (
                    <DropdownMenuItem
                      key={type}
                      data-widget-type={type}
                      onClick={() => changeWidgets((ws) => addWidget(ws, type))}
                    >
                      <div className="flex flex-col">
                        <span className="text-sm">{t(`widgets.${type}`)}</span>
                        <span className="text-xs text-muted-foreground">
                          {t(`widgetHelp.${type}`)}
                        </span>
                      </div>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <p className="min-w-0 flex-1 text-xs text-muted-foreground">{t('edit.hint')}</p>
              <Button size="sm" variant="outline" onClick={cancelEditing} disabled={saving}>
                {t('edit.cancel')}
              </Button>
              <Button
                size="sm"
                onClick={guard(() => void save(), { action: t('edit.save') })}
                disabled={saving || !draft.name.trim()}
                data-action="dashboards.save"
              >
                {saving && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />}
                {t('edit.save')}
              </Button>
            </div>
          ) : (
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
              <div className="ms-auto flex items-center gap-2">
                {dashboard?.canEdit && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={guard(startEditing, { action: t('edit.start') })}
                    data-action="dashboards.edit"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    {t('edit.start')}
                  </Button>
                )}
                {dashboard && (dashboard.canEdit || dashboard.mine || canManage) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-muted"
                      aria-label={t('menu', { name: dashboard.name })}
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      {dashboard.mine && (
                        <DropdownMenuItem
                          data-action="dashboards.visibility"
                          onClick={guard(
                            () =>
                              void setVisibility(
                                dashboard.visibility === 'team' ? 'private' : 'team',
                              ),
                            { action: t('team.share') },
                          )}
                        >
                          {dashboard.visibility === 'team' ? (
                            <Lock className="h-4 w-4" aria-hidden />
                          ) : (
                            <Users className="h-4 w-4" aria-hidden />
                          )}
                          {t(dashboard.visibility === 'team' ? 'team.makePrivate' : 'team.share')}
                        </DropdownMenuItem>
                      )}
                      {canManage && (
                        <DropdownMenuItem
                          data-action="dashboards.publicLink"
                          onClick={guard(() => setSharing(true), { action: t('share.open') })}
                        >
                          <Link2 className="h-4 w-4" aria-hidden />
                          {t('share.open')}
                        </DropdownMenuItem>
                      )}
                      {dashboard.canEdit && (
                        <>
                          {(dashboard.mine || canManage) && <DropdownMenuSeparator />}
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={guard(() => setConfirmDelete(true), {
                              action: t('delete.action'),
                            })}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                            {t('delete.action')}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {templateMenu}
              </div>
            </div>
          )}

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
            {(topics === null || topics.length > 0) && (
              <FilterSelect
                label={t('filters.topic')}
                value={bar.topicId ?? ''}
                allLabel={t('filters.allTopics')}
                options={(topics ?? []).map((topic) => ({ value: topic.id, label: topic.name }))}
                // A saved topic's name once it is read, never its id.
                display={(id) => topics?.find((topic) => topic.id === id)?.name ?? '…'}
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
            <DashboardGridSkeleton />
          ) : widgets.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t(draft ? 'edit.empty' : 'noWidgets')}
              </CardContent>
            </Card>
          ) : (
            <DashboardGrid
              brandId={brandId}
              dashboardName={draft?.name || dashboard.name}
              widgets={widgets}
              bar={bar}
              reads={reads}
              onRetry={retry}
              editing={
                draft
                  ? {
                      onMove: (id, delta) => changeWidgets((ws) => moveWidget(ws, id, delta)),
                      onDrop: (id, target) => changeWidgets((ws) => moveWidgetTo(ws, id, target)),
                      onResize: (id, w) => changeWidgets((ws) => resizeWidget(ws, id, w)),
                      onSettings: setSettingsId,
                      onRemove: (id) => changeWidgets((ws) => removeWidget(ws, id)),
                      onChange: changeWidget,
                    }
                  : undefined
              }
            />
          )}
        </>
      )}

      {dashboard && canManage && (
        <DashboardShareDialog dashboardId={dashboard.id} open={sharing} onOpenChange={setSharing} />
      )}

      <WidgetSettingsDialog
        widget={draft?.widgets.find((w) => w.id === settingsId) ?? null}
        onClose={() => setSettingsId(null)}
        onApply={changeWidget}
      />

      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => !open && !deleting && setConfirmDelete(false)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('delete.title', { name: dashboard?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('delete.body')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={deleting} />}>
              {t('edit.cancel')}
            </DialogClose>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => void remove()}
              data-action="dashboards.delete"
            >
              {deleting && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />}
              {t('delete.action')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
