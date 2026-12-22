'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Loader2, Pin, RotateCw, Search, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { InfoTip } from '@/components/settings/info-tip';
import { Link } from '@/i18n/navigation';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  getSuggestionFocus,
  listFocusCategories,
  saveSuggestionFocus,
  type FocusCategory,
  type FocusOrder,
  type SuggestionFocus,
} from '@/lib/catalog-client';
import { formatNumber } from '@/lib/format';
import { peekRead, readKey, rememberRead } from '@/lib/read-cache';
import { priceText } from '@/lib/shopping/price';

/** Settings › Integrations with the product catalog's panel open. */
const CATALOG_HREF = '/dashboard/settings/integrations?integration=product-catalog';
import { cn } from '@/lib/utils';

/**
 * Focus categories for catalog suggestions (scale PR 24, 00635).
 *
 * A store's suggestions used to come from its 8 largest categories every
 * time. The strip says which categories come first (focus), which take the
 * next turn and where the round is; admins and managers pick the focus, and
 * the order the others take turns in, in the dialog. A brand without a
 * catalog sees nothing.
 */

const ORDERS: FocusOrder[] = ['best_selling', 'largest'];
const SEARCH_DELAY_MS = 300;

function priceRange(category: FocusCategory): string {
  if (category.priceLow === null || category.priceHigh === null) return '—';
  return category.priceLow === category.priceHigh
    ? priceText(category.priceLow, category.currency)
    : `${priceText(category.priceLow, category.currency)} – ${priceText(category.priceHigh, category.currency)}`;
}

export function CatalogFocus({ brandId, canManage }: { brandId: string; canManage: boolean }) {
  const t = useTranslations('prompts.suggestions.catalogFocus');
  const [state, setState] = useState<{ brandId: string; focus: SuggestionFocus | null } | null>(
    null,
  );
  const [open, setOpen] = useState(false);
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void getSuggestionFocus(brandId).then((result) => {
      if (cancelled) return;
      // A failed read leaves the strip out: the suggestions still work.
      const focus = result.ok ? result.value : null;
      if (focus) rememberRead(readKey(brandId, 'catalogFocus'), focus);
      setState({ brandId, focus });
    });
    return () => {
      cancelled = true;
    };
  }, [brandId, reads]);

  // Opening the page again: the last strip shows while it's read anew.
  const focus =
    state?.brandId === brandId
      ? state.focus
      : (peekRead<SuggestionFocus>(readKey(brandId, 'catalogFocus')) ?? null);
  if (!focus || focus.categories === 0) return null;

  const progress = focus.rotationTotal
    ? Math.min(100, (focus.position / focus.rotationTotal) * 100)
    : 0;

  return (
    <div
      data-slot="catalog-focus"
      className="mb-4 flex flex-col gap-3 rounded-lg border bg-muted/40 p-3 sm:flex-row sm:items-start"
    >
      <ShoppingBag className="mt-0.5 hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-sm font-medium">
          {t('title')}{' '}
          <span className="font-normal text-muted-foreground">
            · {t('size', { categories: focus.categories, products: focus.products })}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">{t('focus')}</span>
          {focus.focus.length ? (
            focus.focus.map((category) => (
              <Badge
                key={category.id}
                variant="outline"
                className="max-w-[16rem] gap-1 bg-card text-xs font-normal"
                title={category.name}
              >
                <Pin className="h-3 w-3 shrink-0" />
                <span className="truncate">{category.name}</span>
              </Badge>
            ))
          ) : (
            <span className="text-muted-foreground">{t('none')}</span>
          )}
        </div>
        {focus.next.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <RotateCw className="h-3 w-3" />
              {t('next', { order: focus.order })}
            </span>
            <span className="text-foreground">
              {focus.next.map((category) => category.name).join(' · ')}
            </span>
          </p>
        )}
        {focus.rotationTotal > 0 && (
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <div className="h-1 w-40 overflow-hidden rounded-full bg-border">
              <div className="h-full bg-foreground" style={{ width: `${progress}%` }} />
            </div>
            {t('round', {
              round: focus.round + 1,
              position: focus.position,
              total: focus.rotationTotal,
            })}
          </div>
        )}
      </div>
      {canManage && (
        <Button
          size="sm"
          variant="outline"
          className="shrink-0 self-start"
          onClick={() => setOpen(true)}
        >
          {t('choose')}
        </Button>
      )}
      {open && (
        <FocusDialog
          brandId={brandId}
          focus={focus}
          onOpenChange={setOpen}
          onSaved={() => {
            setOpen(false);
            setReads((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

function FocusDialog({
  brandId,
  focus,
  onOpenChange,
  onSaved,
}: {
  brandId: string;
  focus: SuggestionFocus;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const t = useTranslations('prompts.suggestions.catalogFocus.dialog');
  const tActions = useTranslations('readOnly.actions');
  const { guard, openUpgrade } = useUpgradeGate();
  const needsPlan = { action: tActions('changeFocusCategories') };
  const [picked, setPicked] = useState<FocusCategory[]>(focus.focus);
  const [order, setOrder] = useState<FocusOrder>(focus.order);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // The list read for a search and an order (`key`): another key's is still loading.
  const [loaded, setLoaded] = useState<{
    key: string;
    page: { categories: FocusCategory[]; total: number } | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  // The focus saved before: listed apart, so the pages leave them out.
  const saved = useMemo(() => focus.focus.map((c) => c.id), [focus.focus]);
  const pickedIds = useMemo(() => new Set(picked.map((c) => c.id)), [picked]);
  const max = focus.limits.maxFocus;
  const full = picked.length >= max;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    (offset: number) =>
      listFocusCategories(brandId, { search: query, order, offset, exclude: saved }),
    [brandId, query, order, saved],
  );

  const key = `${order}|${query}`;
  useEffect(() => {
    let cancelled = false;
    void load(0).then((result) => {
      if (!cancelled) setLoaded({ key, page: result.ok ? result.value : null });
    });
    return () => {
      cancelled = true;
    };
  }, [load, key]);
  const current = loaded?.key === key ? loaded : null;
  const page = current?.page ?? null;
  const failed = current !== null && current.page === null;

  const more = async () => {
    if (!page) return;
    setLoadingMore(true);
    const result = await load(page.categories.length);
    setLoadingMore(false);
    if (!result.ok) {
      toast.error(t('loadFailed'));
      return;
    }
    setLoaded({
      key,
      page: {
        categories: [...page.categories, ...result.value.categories],
        total: result.value.total,
      },
    });
  };

  const toggle = (category: FocusCategory, on: boolean) =>
    setPicked((list) =>
      on
        ? list.some((c) => c.id === category.id) || list.length >= max
          ? list
          : [...list, category]
        : list.filter((c) => c.id !== category.id),
    );

  const save = guard(async () => {
    setSaving(true);
    const result = await saveSuggestionFocus(
      brandId,
      picked.map((c) => c.id),
      order,
    );
    setSaving(false);
    if (!result.ok && result.code === 'subscription') {
      openUpgrade(needsPlan.action);
      return;
    }
    if (!result.ok) {
      toast.error(
        result.code === 'too_many'
          ? t('errors.too_many', { max })
          : result.code === 'not_found'
            ? t('errors.not_found')
            : t('errors.failed'),
      );
      return;
    }
    toast.success(t('saved'));
    onSaved();
  }, needsPlan);

  // Those picked in this dialog leave the list for the picked ones above it.
  const listed = (page?.categories ?? []).filter((c) => !pickedIds.has(c.id));
  const grid =
    'grid grid-cols-[1.25rem_minmax(0,1fr)_3.5rem] items-center gap-2 sm:grid-cols-[1.25rem_minmax(0,1fr)_3.5rem_10rem_4.5rem]';

  const row = (category: FocusCategory, checked: boolean) => (
    <label
      key={category.id}
      className={cn(
        grid,
        'cursor-pointer rounded-md px-2 py-1.5 text-sm hover:bg-muted/50',
        checked && 'bg-muted',
        !checked && full && 'cursor-not-allowed opacity-60',
      )}
    >
      <Checkbox
        checked={checked}
        disabled={!checked && full}
        onCheckedChange={(on) => toggle(category, on === true)}
        aria-label={category.name}
      />
      <span className="min-w-0">
        <span className="block truncate font-medium" title={category.name}>
          {category.name}
        </span>
      </span>
      <span className="text-end tabular-nums">{formatNumber(category.products)}</span>
      <span className="hidden text-end text-muted-foreground tabular-nums sm:block">
        {priceRange(category)}
      </span>
      <span className="hidden text-end text-muted-foreground tabular-nums sm:block">
        {formatNumber(category.sales)}
      </span>
    </label>
  );

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="ps-8"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <div
            className={cn(
              grid,
              'sticky top-0 z-10 border-b bg-popover px-2 pb-1.5 text-xs font-medium text-muted-foreground',
            )}
          >
            <span />
            <span>{t('columns.category')}</span>
            <span className="text-end">{t('columns.products')}</span>
            <span className="hidden text-end sm:block">{t('columns.price')}</span>
            <span className="hidden items-center justify-end gap-1 sm:flex">
              {t('columns.sales')}
              <InfoTip label={t('columns.sales')} text={t('salesTip')} />
            </span>
          </div>
          <div className="space-y-0.5 pt-1.5">
            {picked.map((category) => row(category, true))}
            {page === null && !failed ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : failed ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
            ) : listed.length === 0 && picked.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
              listed.map((category) => row(category, false))
            )}
          </div>
          {page && (
            <div className="flex items-center justify-between gap-2 border-t px-2 pt-2 text-xs text-muted-foreground">
              <span>{t('shown', { shown: page.categories.length, total: page.total })}</span>
              {page.categories.length < page.total && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loadingMore}
                  onClick={() => void more()}
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {t('more')}
                </Button>
              )}
            </div>
          )}
          <p className="px-2 pt-2 text-xs text-muted-foreground">
            {t('feedNote', { count: focus.categories })}{' '}
            <Link
              href={CATALOG_HREF}
              className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-4 hover:underline"
            >
              {t('manageCatalog')}
              <ArrowRight className="h-3 w-3 rtl:rotate-180" />
            </Link>
          </p>
        </div>

        <fieldset className="space-y-2 border-t pt-3">
          <legend className="flex items-center gap-1.5 text-sm font-medium">
            <RotateCw className="h-3.5 w-3.5" />
            {t('rest.title')}
            <InfoTip
              label={t('rest.title')}
              text={t('rest.note', { count: focus.limits.perRefresh })}
            />
          </legend>
          <div role="radiogroup" aria-label={t('rest.title')} className="grid gap-2 sm:grid-cols-2">
            {ORDERS.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={order === value}
                onClick={() => setOrder(value)}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border p-2.5 text-start',
                  order === value ? 'border-foreground' : 'hover:bg-muted/50',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                    order === value ? 'border-primary' : 'border-input',
                  )}
                >
                  {order === value && <span className="h-2 w-2 rounded-full bg-primary" />}
                </span>
                <span>
                  <span className="block text-sm font-medium">{t(`rest.${value}`)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`rest.${value}Tip`)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Pin className="h-3 w-3" />
            {full ? t('full', { max }) : t('limit', { count: picked.length, max })}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void save()}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
