'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ChevronDown, ChevronUp, Columns3, GripVertical, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import {
  removePromptTableView,
  savePromptTableView,
  type PromptTableViews,
} from '@/lib/actions/prompt-table-views';
import {
  MAX_LOCATION_COLUMNS,
  addLocationColumn,
  addableColumns,
  effectiveView,
  isLocationColumn,
  moveColumn,
  parseLocationColumn,
  removeColumn,
  sameView,
  toggleColumn,
  visibleColumns,
  type PromptColumnsView,
  type TableColumnId,
} from '@/lib/prompt-table-columns';
import { LOCATION_METRICS, type LocationMetric } from '@/lib/prompt-location-matrix';
import { regionLabel } from '@/lib/region';
import { cn } from '@/lib/utils';

/** Changes are saved this long after the last one, so a few clicks save once. */
const SAVE_AFTER_MS = 600;

interface ColumnsViewProps {
  brandId: string;
  canManage: boolean;
  views: PromptTableViews;
  onViewsChange: (views: PromptTableViews) => void;
  /** A brand's first days: with no saved view, the four-column one. */
  simple?: boolean;
  /** The open named view's own columns (#4238): changed here, kept with Update. */
  named?: NamedColumns;
}

export interface NamedColumns {
  name: string;
  view: PromptColumnsView;
  onChange: (view: PromptColumnsView) => void;
}

/**
 * The view on screen and its changes: shown at once, saved for the person
 * (and for the brand while theirs is shared) SAVE_AFTER_MS after the last.
 */
function useColumnsView({
  brandId,
  canManage,
  views,
  onViewsChange,
  simple,
  named,
}: ColumnsViewProps) {
  const t = useTranslations('prompts.columns.picker');
  const view = named?.view ?? effectiveView(views.mine, views.brand, simple);
  // Linked to the brand's view only once an admin or manager shared their
  // own: someone just looking at the brand's view changes theirs alone.
  const shared =
    canManage && views.mine !== null && views.brand !== null && sameView(views.brand, views.mine);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const report = (result: Awaited<ReturnType<typeof savePromptTableView>>) => {
    if (!result.ok) toast.error(result.error === 'forbidden' ? t('forbidden') : t('failed'));
  };

  const change = (next: PromptColumnsView) => {
    if (named) return named.onChange(next);
    onViewsChange({ mine: next, brand: shared ? next : views.brand });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void savePromptTableView(brandId, next, 'mine').then(report);
      if (shared) void savePromptTableView(brandId, next, 'brand').then(report);
    }, SAVE_AFTER_MS);
  };
  return { view, shared, timer, report, change };
}

/**
 * + Add column, at the end of the table's header: the columns hidden, one
 * click to show one (saved as Columns saves it). Nothing when none is hidden.
 */
export function AddColumnButton({
  runsShown = false,
  ...props
}: ColumnsViewProps & { runsShown?: boolean }) {
  const t = useTranslations('prompts.columns.picker');
  const tLabels = useTranslations('prompts.columns.labels');
  const [open, setOpen] = useState(false);
  const { view, change } = useColumnsView(props);
  const offered = addableColumns(view, runsShown);
  if (offered.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('addColumn')}
            title={t('addColumn')}
          />
        }
      >
        <Plus aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1">
        <PopoverTitle className="px-2 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">
          {t('addColumn')}
        </PopoverTitle>
        <ul aria-label={t('addColumn')}>
          {offered.map((id) => (
            <li key={id}>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                onClick={() => {
                  change(toggleColumn(view, id, true));
                  setOpen(false);
                }}
              >
                <Plus className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {tLabels(id)}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The Tracked Prompts table's Columns panel (PROMPT-015a): show, hide and
 * order the columns, saved for the person; an admin or manager can share
 * theirs with everyone on the brand. Reset goes back to the brand's shared
 * view, or the default. A metric in one of the brand's locations can be
 * added as a column (PROMPT-015b).
 */
export function ColumnsPanel({
  brandId,
  brandName,
  canManage,
  views,
  onViewsChange,
  locations,
  runsShown = false,
  simple = false,
  named,
}: {
  brandId: string;
  brandName: string;
  canManage: boolean;
  views: PromptTableViews;
  onViewsChange: (views: PromptTableViews) => void;
  /** A brand's first days: with no saved view, the four-column one. */
  simple?: boolean;
  /** The locations the brand's prompts track, for location columns. */
  locations: string[];
  /** Whether the workspace has runs a day (00638): its column is listed only then. */
  runsShown?: boolean;
  /** The open named view's own columns (#4238). */
  named?: NamedColumns;
}) {
  const t = useTranslations('prompts.columns.picker');
  const locale = useLocale();
  const tLabels = useTranslations('prompts.columns.labels');
  const tMetrics = useTranslations('prompts.locations.metrics');
  const { view, shared, timer, report, change } = useColumnsView({
    brandId,
    canManage,
    views,
    onViewsChange,
    simple,
    named,
  });
  const [dragging, setDragging] = useState<TableColumnId | null>(null);
  const [newMetric, setNewMetric] = useState<LocationMetric>('visibility');
  const [newRegion, setNewRegion] = useState('');
  const region = locations.includes(newRegion) ? newRegion : (locations[0] ?? '');
  const locationCount = view.order.filter(isLocationColumn).length;
  const labelOf = (id: TableColumnId) => {
    const loc = parseLocationColumn(id);
    return loc ? `${tMetrics(loc.metric)} · ${regionLabel(loc.region, locale)}` : tLabels(id);
  };
  // Sharing saves the view as the person's own too, so it stays linked to
  // the brand's and their later changes keep updating both.
  const share = async (on: boolean) => {
    onViewsChange({ mine: view, brand: on ? view : null });
    const result = on
      ? await savePromptTableView(brandId, view, 'brand')
      : await removePromptTableView(brandId, 'brand');
    report(result);
    if (!result.ok) return onViewsChange(views);
    if (on && views.mine === null) report(await savePromptTableView(brandId, view, 'mine'));
  };

  const reset = async () => {
    if (timer.current) clearTimeout(timer.current);
    onViewsChange({ mine: null, brand: views.brand });
    report(await removePromptTableView(brandId, 'mine'));
  };

  const shown = visibleColumns(view).filter((id) => runsShown || id !== 'perDay').length;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1.5 text-xs"
            title={t('title')}
            aria-label={t('button', { count: shown })}
          />
        }
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden />
        {/* On a narrow toolbar only the icon stays, so an open search still fits. */}
        <span className="@max-[880px]/toolbar:hidden">{t('button', { count: shown })}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] space-y-3">
        <div className="space-y-1">
          <PopoverTitle className="text-sm font-semibold">{t('title')}</PopoverTitle>
          <p className="text-xs text-muted-foreground">
            {named
              ? t('ofView', { name: named.name })
              : shared
                ? t('sharedMine', { brand: brandName })
                : views.mine === null && views.brand !== null
                  ? t('fromBrand', { brand: brandName })
                  : t('mine')}
          </p>
        </div>
        <ul className="space-y-0.5" aria-label={t('title')}>
          <li className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground">
            <span className="w-4" aria-hidden />
            <Checkbox checked disabled aria-label={t('promptColumn')} />
            <span className="flex-1">{t('promptColumn')}</span>
            <span className="text-xs">{t('always')}</span>
          </li>
          {view.order.map((id, i) => {
            if (id === 'perDay' && !runsShown) return null;
            const label = labelOf(id);
            const location = isLocationColumn(id);
            const visible = !view.hidden.includes(id);
            return (
              <li
                key={id}
                draggable
                onDragStart={(e) => {
                  setDragging(id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (dragging && dragging !== id) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragging && dragging !== id) change(moveColumn(view, dragging, id));
                  setDragging(null);
                }}
                onDragEnd={() => setDragging(null)}
                className={cn(
                  'group flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted/60',
                  dragging === id && 'opacity-50',
                )}
              >
                <GripVertical
                  className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground/60"
                  aria-hidden
                />
                <Checkbox
                  id={`prompt-column-${id}`}
                  checked={visible}
                  onCheckedChange={(v) => change(toggleColumn(view, id, v === true))}
                />
                <label
                  htmlFor={`prompt-column-${id}`}
                  className={cn('flex-1 cursor-pointer', !visible && 'text-muted-foreground')}
                >
                  {label}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={i === 0}
                  aria-label={t('moveUp', { column: label })}
                  onClick={() => change(moveColumn(view, id, -1))}
                >
                  <ChevronUp />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={i === view.order.length - 1}
                  aria-label={t('moveDown', { column: label })}
                  onClick={() => change(moveColumn(view, id, 1))}
                >
                  <ChevronDown />
                </Button>
                {location && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('remove', { column: label })}
                    onClick={() => change(removeColumn(view, id))}
                  >
                    <X />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {locations.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-xs font-medium text-muted-foreground">{t('addLocation')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t('metric')}
                value={newMetric}
                onChange={(e) => setNewMetric(e.target.value as LocationMetric)}
                className="h-8 flex-1 rounded-md border bg-background px-2 text-xs"
              >
                {LOCATION_METRICS.map((m) => (
                  <option key={m} value={m}>
                    {tMetrics(m)}
                  </option>
                ))}
              </select>
              <select
                aria-label={t('location')}
                value={region}
                onChange={(e) => setNewRegion(e.target.value)}
                className="h-8 flex-1 rounded-md border bg-background px-2 text-xs"
              >
                {locations.map((r) => (
                  <option key={r} value={r}>
                    {regionLabel(r, locale)}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                className="h-8"
                disabled={!region || locationCount >= MAX_LOCATION_COLUMNS}
                onClick={() => change(addLocationColumn(view, newMetric, region))}
              >
                {t('add')}
              </Button>
            </div>
            {locationCount >= MAX_LOCATION_COLUMNS && (
              <p className="text-xs text-muted-foreground">
                {t('locationLimit', { count: MAX_LOCATION_COLUMNS })}
              </p>
            )}
          </div>
        )}
        {named ? null : canManage ? (
          <div
            data-guide="columns-share"
            className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3"
          >
            <Checkbox
              id="prompt-columns-share"
              className="mt-0.5"
              checked={shared}
              onCheckedChange={(v) => void share(v === true)}
            />
            <label htmlFor="prompt-columns-share" className="space-y-0.5 text-sm">
              <span className="block font-medium">{t('share', { brand: brandName })}</span>
              <span className="block text-xs text-muted-foreground">{t('shareHint')}</span>
            </label>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground" data-guide="columns-share">
            {t('managersShare')}
          </p>
        )}
        {!named && (
          <div className="flex items-center justify-between border-t pt-3">
            <button
              type="button"
              onClick={() => void reset()}
              disabled={views.mine === null}
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:no-underline disabled:opacity-50"
            >
              {views.brand ? t('resetToBrand') : t('reset')}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
