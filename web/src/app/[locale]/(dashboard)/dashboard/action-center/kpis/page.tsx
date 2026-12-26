'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { AlertCircle, ListFilter, Plus, Settings2, Sparkles, Target, X } from 'lucide-react';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';
import {
  getKpiPresetPreview,
  removeKpi,
  setKpiTarget,
  seedKpiPresets,
  type KpiSnapshot,
  type KpiSnapshotsResult,
  type KpiWindow,
} from '@/lib/actions/kpis';
import type { KpiCategory, KpiKey } from '@/lib/kpis/registry';
import type { KpiStatus } from '@/lib/kpis/status';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ActionCenterHeader } from '@/components/action-center/action-center-header';
import { ActionCenterTabs } from '@/components/action-center/action-center-tabs';
import { KpisBackLink } from '@/components/action-center/kpis-back-link';
import { KpiFrameworkDrawer } from '@/components/action-center/kpi-framework-drawer';
import { KpiTable } from '@/components/action-center/kpi-table';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CardImage, CardImageScope } from '@/components/card-image';
import { cn } from '@/lib/utils';
import { rangePresetShortLabel } from '@/lib/date-range-labels';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel, type ChatPageFilter } from '@/lib/chat/page-context';
import { viewRows } from '@/lib/chat/page-view';
import { getKpiSnapshots } from '@/lib/action-center-reads';

type KpiDatePreset = '7d' | '30d' | '90d';
const KPI_DATE_PRESETS: readonly KpiDatePreset[] = ['7d', '30d', '90d'];
const PRESET_DAYS: Record<KpiDatePreset, number> = { '7d': 7, '30d': 30, '90d': 90 };

/** How long a failed KPI read waits before it's read once more. */
const RETRY_AFTER_MS = 800;
const KPI_STATUSES: readonly KpiStatus[] = ['on_track', 'at_risk', 'off_track', 'goal_reached'];
const DAY_MS = 86_400_000;

function utcDay(offset = 0): string {
  return new Date(Date.now() - offset * DAY_MS).toISOString().slice(0, 10);
}

export default function ActionCenterKpisPage() {
  const brand = useBrandStore((s) => s.getActiveBrand());
  const t = useTranslations('actionCenter.kpis');
  // KPIs opens from Actions › Summary (History moved into Actions, PR 6b): the
  // tab shown above it is Actions, and a link leads back to the Summary.

  return (
    <div className="space-y-6">
      <ActionCenterHeader page={t('title')} subtitle={t('subtitle')} />
      {brand ? (
        // The tabs and views come with the content: the range and KPI actions sit at the tabs' right.
        <KpisContent key={brand.id} brand={brand} />
      ) : (
        <>
          <ActionCenterTabs />
          <KpisBackLink />
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <h2 className="text-lg font-semibold">{t('noBrand.title')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('noBrand.description')}</p>
          </div>
        </>
      )}
    </div>
  );
}

function KpisContent({ brand }: { brand: Brand }) {
  const t = useTranslations('actionCenter.kpis');
  const tCategories = useTranslations('actionCenter.categories');

  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): Edit, Add and Remove open the
  // upgrade dialog instead, and a brand that never had a KPI is shown the
  // ready-made set unsaved, as a member is.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  const [result, setResult] = useState<KpiSnapshotsResult | null>(null);
  // A brand that never had a KPI opens on the ready-made set: saved for an
  // admin or manager (and said so once), shown unsaved to everyone else.
  const [preview, setPreview] = useState<KpiSnapshot[] | null>(null);
  const [justSetUp, setJustSetUp] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [category, setCategory] = useState<KpiCategory | 'all'>('all');
  const [busyKey, setBusyKey] = useState<KpiKey | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editKey, setEditKey] = useState<KpiKey | null>(null);
  const [datePreset, setDatePreset] = useState<KpiDatePreset>('30d');
  const [statusFilter, setStatusFilter] = useState<Set<KpiStatus>>(new Set());

  const window = useMemo<KpiWindow>(() => {
    const days = PRESET_DAYS[datePreset];
    return { dayFrom: utcDay(days - 1), dayTo: utcDay() };
  }, [datePreset]);

  const openDrawer = guard(
    (key: KpiKey | null = null) => {
      setEditKey(key);
      setIsDrawerOpen(true);
    },
    { action: tActions('editKpis') },
  );

  // Each load has its number: only the latest one's result or failure is
  // shown, so a range picked while another was loading can't be overwritten
  // by the older one coming back late (or failing).
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const current = () => seq === loadSeq.current;
    setIsLoading(true);
    setLoadFailed(false);
    // One read failing at random (a slow query on a busy database) is read
    // once more before the page says it couldn't load.
    const read = () =>
      getKpiSnapshots(brand.id, window).catch(async () => {
        await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
        if (!current()) throw new Error('stale');
        return getKpiSnapshots(brand.id, window);
      });
    try {
      let next = await read();
      if (!current()) return;
      let unsaved: KpiSnapshot[] | null = null;
      if (!next.configured && next.everSetUp === false) {
        if (canManage && !isLocked) {
          // Once per brand (00163): a failed setup leaves the empty state.
          // Read again either way: a colleague may have set it up meanwhile.
          // Only a setup that happened says so: a second read racing it (as
          // React's development double run does) must not hide the note.
          const seeded = await seedKpiPresets(brand.id).catch(() => false);
          if (seeded) setJustSetUp(true);
          next = await read();
        } else {
          unsaved = await getKpiPresetPreview(brand.id, window).catch(() => null);
        }
        if (!current()) return;
      }
      setPreview(unsaved);
      setResult(next);
    } catch {
      if (current()) setLoadFailed(true);
    } finally {
      if (current()) setIsLoading(false);
    }
  }, [brand.id, window, canManage, isLocked]);

  useEffect(() => {
    void load();
  }, [load]);

  const previewing = !result?.configured && (preview?.length ?? 0) > 0;
  // Without sentiment (staff turned it off for the brand, 00622) there is no
  // Positive sentiment row: its answers are saved neutral.
  const sentimentOff = brand.sentimentEnabled === false;
  const kpis = useMemo(() => {
    const all = result?.configured ? result.kpis : (preview ?? []);
    return sentimentOff ? all.filter((k) => k.key !== 'positive_sentiment') : all;
  }, [result, preview, sentimentOff]);
  const categories = useMemo(() => {
    const counts = new Map<KpiCategory, number>();
    for (const kpi of kpis) counts.set(kpi.category, (counts.get(kpi.category) ?? 0) + 1);
    return [...counts.entries()];
  }, [kpis]);
  const visible = kpis.filter(
    (k) =>
      (category === 'all' || k.category === category) &&
      // A row with a note (AI Revenue without e-commerce) has no status to match.
      (statusFilter.size === 0 || (!k.note && statusFilter.has(k.status))),
  );

  const toggleStatus = (status: KpiStatus) => {
    setStatusFilter((prev) => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  };

  // "Goal passed · Set a new goal" (UX audit AC-62): saved only once confirmed.
  const handleSetGoal = async (key: KpiKey, target: number) => {
    setBusyKey(key);
    try {
      await setKpiTarget(brand.id, key, target);
      await load();
      toast.success(t('newGoal.saved'));
    } catch {
      toast.error(t('newGoal.failed'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemove = async (key: KpiKey) => {
    setBusyKey(key);
    try {
      await removeKpi(brand.id, key);
      await load();
    } catch (err) {
      toast.error(serverError(err, t('removeFailed')));
    } finally {
      setBusyKey(null);
    }
  };

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): its range, its
  // filters, and once read the KPIs listed by key, with how many.
  const tChatRange = useTranslations('chatPanel.range');
  const tRegistry = useTranslations('actionCenter.registry');
  const tCommon = useTranslations('common');
  const statuses = KPI_STATUSES.filter((status) => statusFilter.has(status));
  const chatFilters: ChatPageFilter[] = [
    ...(category !== 'all'
      ? [{ key: 'category', label: tCategories(category), value: category }]
      : []),
    ...(statuses.length > 0
      ? [
          {
            key: 'status',
            label: statuses.map((status) => t(`status.${status}`)).join(', '),
            value: statuses.join(','),
          },
        ]
      : []),
  ];
  useChatPageContext({
    pageName: t('title'),
    dateRange: {
      from: datePreset,
      to: null,
      label: rangeChipLabel(datePreset, {}, (key, values) => tChatRange(key, values)),
    },
    filters: chatFilters,
    view:
      isLoading || loadFailed
        ? {}
        : {
            rows: viewRows(visible, (kpi) => ({
              ref: kpi.key,
              label: tRegistry(`${kpi.key}.name`),
            })),
            total: visible.length,
          },
  });

  // At the tabs' right (the redesign's header): the date range, then once the
  // KPIs are set up, Edit KPIs as an icon named on hover and Add KPI, the one
  // word button. Both open the KPI drawer, as they did.
  const canEdit = !isLoading && !loadFailed && !previewing && Boolean(result?.configured);
  const headerActions = (
    <>
      <div
        className="flex h-8 overflow-hidden rounded-md border"
        role="group"
        aria-label={t('dateRangeAria')}
      >
        {KPI_DATE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setDatePreset(preset)}
            aria-pressed={datePreset === preset}
            className={cn(
              'px-3 text-xs font-medium transition-colors',
              datePreset === preset
                ? 'bg-primary text-primary-foreground'
                : 'bg-card text-foreground hover:bg-muted',
            )}
          >
            {rangePresetShortLabel(preset, tCommon)}
          </button>
        ))}
      </div>
      {canEdit && (
        <>
          <HeaderIconAction label={t('editKpis')}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('editKpis')}
              data-action="kpis.edit"
              className="ms-1 text-muted-foreground"
              onClick={() => openDrawer()}
            >
              <Settings2 className="h-4 w-4" />
            </Button>
          </HeaderIconAction>
          <Button
            type="button"
            data-action="kpis.add"
            className="ms-1 gap-2"
            onClick={() => openDrawer()}
          >
            <Plus className="h-4 w-4" />
            {t('addKpi')}
          </Button>
        </>
      )}
    </>
  );
  const frame = (body: React.ReactNode) => (
    <CardImageScope
      range={[
        rangeChipLabel(datePreset, {}, (key, values) => tChatRange(key, values)),
        ...chatFilters.map((filter) => filter.label),
      ].join(' · ')}
    >
      <ActionCenterTabs actions={headerActions} />
      <KpisBackLink />
      {body}
    </CardImageScope>
  );

  if (isLoading) {
    return frame(
      <div className="space-y-3">
        <div className="flex gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-8 w-24" />
          ))}
        </div>
        <div className="space-y-2 rounded-lg border p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>,
    );
  }

  if (loadFailed) {
    return frame(
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
        <AlertCircle className="h-8 w-8 text-muted-foreground" />
        <h2 className="mt-4 font-semibold">{t('error.title')}</h2>
        <Button variant="outline" className="mt-4" onClick={() => void load()}>
          {t('error.retry')}
        </Button>
      </div>,
    );
  }

  const drawer = (
    <KpiFrameworkDrawer
      brandId={brand.id}
      open={isDrawerOpen}
      onOpenChange={setIsDrawerOpen}
      onSaved={() => void load()}
      focusKpi={editKey}
    />
  );

  if (!result?.configured && !previewing) {
    return frame(
      <>
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-20 text-center">
          <Target className="h-8 w-8 text-muted-foreground" />
          <h2 className="mt-4 font-semibold">{t('empty.title')}</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{t('empty.description')}</p>
          <Button className="mt-4" onClick={() => openDrawer()}>
            <Plus className="h-4 w-4" />
            {t('empty.cta')}
          </Button>
        </div>
        {drawer}
      </>,
    );
  }

  return frame(
    <div className="space-y-4">
      {(justSetUp || previewing) && (
        <div className="flex items-start gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="flex-1">
            {previewing
              ? t(isLocked ? 'presets.previewReadOnly' : 'presets.preview')
              : t('presets.setUp')}
          </p>
          {justSetUp && (
            <button
              type="button"
              onClick={() => setJustSetUp(false)}
              aria-label={t('presets.dismiss')}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
      {result?.unread && result.unread.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <p className="flex-1">
            {t('unread', {
              names: result.unread.map((key) => tRegistry(`${key}.name`)).join(', '),
              count: result.unread.length,
            })}
          </p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            {t('error.retry')}
          </Button>
        </div>
      )}
      <div data-card="box" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryPill
              label={t('allKpis')}
              count={kpis.length}
              isActive={category === 'all'}
              onClick={() => setCategory('all')}
            />
            {categories.map(([key, count]) => (
              <CategoryPill
                key={key}
                label={tCategories(key)}
                count={count}
                isActive={category === key}
                onClick={() => setCategory(key)}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  'flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors hover:bg-muted/50',
                  statusFilter.size > 0 && 'border-foreground/30 bg-muted',
                )}
              >
                <ListFilter className="h-3.5 w-3.5" />
                {t('filters')}
                {statusFilter.size > 0 && (
                  <span className="text-xs text-muted-foreground">{statusFilter.size}</span>
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{t('table.status')}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {KPI_STATUSES.map((status) => (
                    <DropdownMenuCheckboxItem
                      key={status}
                      checked={statusFilter.has(status)}
                      onCheckedChange={() => toggleStatus(status)}
                    >
                      {t(`status.${status}`)}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {visible.length > 0 && <CardImage card="kpis" title={t('title')} />}
          </div>
        </div>

        {visible.length > 0 ? (
          <KpiTable
            kpis={visible}
            onEdit={previewing ? undefined : (key) => openDrawer(key)}
            onRemove={
              previewing
                ? undefined
                : guard((key: KpiKey) => void handleRemove(key), { action: tActions('removeKpis') })
            }
            onSetGoal={
              previewing
                ? undefined
                : guard((key: KpiKey, target: number) => void handleSetGoal(key, target), {
                    action: tActions('editKpis'),
                  })
            }
            busyKey={busyKey}
          />
        ) : kpis.length > 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-center">
            <p className="text-sm text-muted-foreground">{t('noResults')}</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setCategory('all');
                setStatusFilter(new Set());
              }}
            >
              {t('clearFilter')}
            </Button>
          </div>
        ) : (
          // Configured but nothing active/computable — distinct from the
          // never-configured empty state.
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-center">
            <p className="text-sm text-muted-foreground">{t('allInactive')}</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => openDrawer()}>
              {t('editKpis')}
            </Button>
          </div>
        )}
      </div>

      {drawer}
    </div>,
  );
}

function CategoryPill({
  label,
  count,
  isActive,
  onClick,
}: {
  label: string;
  count: number;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors',
        isActive
          ? 'border-foreground/20 bg-muted text-foreground'
          : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
      )}
    >
      {label}
      <span className="text-xs text-muted-foreground">{count}</span>
    </button>
  );
}
