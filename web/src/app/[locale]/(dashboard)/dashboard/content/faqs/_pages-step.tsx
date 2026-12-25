'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Label } from '@/components/ui/label';
import { LoadingDots } from '@/components/ui/loading-dots';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  FAQ_CHOSEN,
  FAQ_PAGE_TYPES,
  FAQ_SPARES,
  MAX_FAQ_PAGES,
  addFaqPage,
  countFaqQuestions,
  listFaqPages,
  suggestFaqs,
  type FaqPageRow,
  type FaqPageType,
} from '@/lib/content/faqs-client';
import { cn } from '@/lib/utils';
import { StatePill, TypePill, TypeTile, useFaqsFailure } from './_parts';
import { stepOf, type StepProps } from './_steps';

type Picked = Pick<FaqPageRow, 'url' | 'type'>;
/** A page with a set in the works, or published, is opened, not picked. */
const pickable = (row: FaqPageRow) => row.status === null || row.status === 'failed';

/** Step 1: the brand's product, category and service pages, to ask questions for. */
export function PagesStep({ brandId, canManage, go, onChange }: StepProps) {
  const t = useTranslations('content.faqs');
  const tActions = useTranslations('readOnly.actions');
  const fail = useFaqsFailure();
  const { guard, isLocked } = useUpgradeGate();
  const [type, setType] = useState<FaqPageType | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [turn, setTurn] = useState(0);
  const [list, setList] = useState<{ rows: FaqPageRow[]; total: number; pageSize: number } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Map<string, Picked>>(new Map());
  const [starting, setStarting] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let live = true;
    void listFaqPages(brandId, { type, search: query, offset }).then((result) => {
      if (!live) return;
      setFailed(!result.ok);
      if (!result.ok) return;
      setList(result.value);
      // How many questions each page has already, read live, page by page of the list.
      const unread = result.value.rows.filter((r) => r.existing === null).map((r) => r.url);
      if (!unread.length || !canManage || isLocked) return;
      void countFaqQuestions(brandId, unread).then((counted) => {
        if (!live || !counted.ok) return;
        const { counts } = counted.value;
        setList(
          (now) =>
            now && {
              ...now,
              rows: now.rows.map((r) => ({ ...r, existing: r.existing ?? counts[r.url] ?? null })),
            },
        );
      });
    });
    return () => {
      live = false;
    };
  }, [brandId, type, query, offset, turn, canManage, isLocked]);

  const toggle = useCallback((rows: FaqPageRow[], on: boolean) => {
    setPicked((now) => {
      const next = new Map(now);
      for (const row of rows) {
        if (!on) next.delete(row.url);
        else if (next.size < MAX_FAQ_PAGES) next.set(row.url, { url: row.url, type: row.type });
      }
      return next;
    });
  }, []);

  const start = guard(
    async () => {
      setStarting(true);
      const result = await suggestFaqs(brandId, [...picked.values()]);
      setStarting(false);
      if (!result.ok) return fail(result);
      onChange();
      go('questions');
    },
    { action: tActions('faqs') },
  );

  const free = list?.rows.filter(pickable) ?? [];
  const allOn = free.length > 0 && free.every((r) => picked.has(r.url));

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        {canManage && (
          <Checkbox
            aria-label={t('pages.selectAll')}
            checked={allOn}
            disabled={!free.length}
            onCheckedChange={(on) => toggle(free, on === true)}
          />
        )}
        <div role="group" aria-label={t('pages.filter')} className="flex flex-wrap gap-0.5">
          {[null, ...FAQ_PAGE_TYPES].map((value) => (
            <button
              key={value ?? 'all'}
              type="button"
              aria-pressed={type === value}
              onClick={() => {
                setType(value);
                setOffset(0);
              }}
              className={cn(
                'cursor-pointer rounded-md px-3 py-1 text-[13px] font-medium whitespace-nowrap',
                type === value ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              {value ? t(`types.${value}`) : t('types.all')}
            </button>
          ))}
        </div>
        <div className="ms-auto flex min-w-0 flex-wrap gap-2">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('pages.search')}
            aria-label={t('pages.search')}
            className="w-44"
          />
          {canManage && (
            <Button
              variant="outline"
              onClick={guard(() => setAdding(true), { action: tActions('faqs') })}
            >
              <Plus aria-hidden />
              {t('pages.add')}
            </Button>
          )}
        </div>
      </div>
      {list === null ? (
        failed ? (
          <p className="px-4 py-10 text-center text-sm text-destructive">{t('errors.failed')}</p>
        ) : (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        )
      ) : list.rows.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-muted-foreground">
          {query || type ? t('pages.noMatch') : t('pages.empty')}
        </p>
      ) : (
        <ul className="divide-y">
          {list.rows.map((row) => {
            const on = picked.has(row.url);
            const can = canManage && pickable(row);
            const opens = row.status !== null && row.setId;
            return (
              <li
                key={row.url}
                className={cn('flex items-center gap-3 px-4 py-2.5', on && 'bg-gold/5')}
              >
                {canManage && (
                  <Checkbox
                    aria-label={t('pages.select', { page: row.name })}
                    checked={on}
                    disabled={!can || (!on && picked.size >= MAX_FAQ_PAGES)}
                    onCheckedChange={(value) => toggle([row], value === true)}
                  />
                )}
                <TypeTile type={row.type} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.name}</p>
                  <p className="truncate text-xs text-muted-foreground" dir="ltr">
                    {pathOf(row.url)}
                  </p>
                </div>
                <span className="hidden w-20 shrink-0 @2xl:block">
                  <TypePill type={row.type} />
                </span>
                <span className="hidden w-28 shrink-0 text-xs text-muted-foreground @2xl:block">
                  {row.existing === null
                    ? '–'
                    : row.existing === 0
                      ? t('pages.noFaq')
                      : t('pages.existing', { count: row.existing })}
                </span>
                <span className="flex shrink-0 justify-end @2xl:min-w-36">
                  {opens && row.status && (
                    <button
                      type="button"
                      onClick={() => go(stepOf(row.status!), row.setId!)}
                      className="flex cursor-pointer items-center gap-2 rounded-full outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <StatePill status={row.status} />
                      {row.status === 'published' && (
                        <span className="text-xs font-medium underline underline-offset-4">
                          {t('pages.results')}
                        </span>
                      )}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {list && list.total > list.pageSize && (
        <div className="flex items-center justify-end gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          {t('pages.range', {
            from: offset + 1,
            to: Math.min(offset + list.pageSize, list.total),
            total: list.total,
          })}
          <Button
            size="sm"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - list.pageSize))}
          >
            {t('pages.previous')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={offset + list.pageSize >= list.total}
            onClick={() => setOffset(offset + list.pageSize)}
          >
            {t('pages.next')}
          </Button>
        </div>
      )}
      {canManage && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-xl border-t bg-card px-4 py-3">
          <p className="min-w-0 flex-1 basis-60 text-sm">
            <b className="font-semibold">{t('pages.picked', { count: picked.size })}</b>{' '}
            <span className="text-muted-foreground">
              ·{' '}
              {picked.size >= MAX_FAQ_PAGES
                ? t('pages.most', { max: MAX_FAQ_PAGES })
                : t('pages.each', { chosen: FAQ_CHOSEN, spares: FAQ_SPARES })}
            </span>
          </p>
          <Button className="ms-auto" disabled={!picked.size || starting} onClick={start}>
            {starting && <LoadingDots />}
            {t('pages.suggest')}
          </Button>
        </div>
      )}
      {adding && (
        <AddDialog
          onClose={() => setAdding(false)}
          onAdd={async (url, kind) => {
            const result = await addFaqPage(brandId, url, kind);
            if (!result.ok) return fail(result);
            setAdding(false);
            setSearch('');
            setType(null);
            setOffset(0);
            setPicked((now) =>
              now.size < MAX_FAQ_PAGES
                ? new Map(now).set(result.value.page.url, result.value.page)
                : now,
            );
            setTurn((n) => n + 1);
          }}
        />
      )}
    </Card>
  );
}

function pathOf(url: string) {
  try {
    const { pathname, search } = new URL(url);
    return decodeURI(pathname) + search;
  } catch {
    return url;
  }
}

function AddDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (url: string, type: FaqPageType) => Promise<unknown>;
}) {
  const t = useTranslations('content.faqs');
  const [url, setUrl] = useState('');
  const [type, setType] = useState<FaqPageType>('product');
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            await onAdd(url.trim(), type);
            setSaving(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('pages.add')}</DialogTitle>
            <DialogDescription>{t('pages.addHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="faq-page-url">{t('pages.address')}</Label>
            <Input
              id="faq-page-url"
              dir="ltr"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={2048}
              required
            />
          </div>
          <div role="radiogroup" aria-label={t('pages.filter')} className="flex flex-wrap gap-1">
            {FAQ_PAGE_TYPES.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={type === value}
                onClick={() => setType(value)}
                className={cn(
                  'cursor-pointer rounded-md px-3 py-1 text-[13px] font-medium',
                  type === value ? SEGMENT_ON : SEGMENT_OFF,
                )}
              >
                {t(`types.${value}`)}
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={!url.trim() || saving}>
              {saving && <LoadingDots />}
              {t('add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
