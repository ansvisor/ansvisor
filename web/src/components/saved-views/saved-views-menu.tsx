'use client';

import { useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  Loader2,
  MoreHorizontal,
  Pencil,
  Share2,
  Trash2,
  UserRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { VIEW_NAME_MAX, type SavedView } from '@/lib/saved-views';
import { cn } from '@/lib/utils';
import type { SavedViewsState } from './use-saved-views';

/**
 * The Views menu beside a list's filters (#4238): everything first, then the
 * person's own views and the ones shared on the brand. A view opens in one
 * click; its … menu renames, shares and deletes it. Someone who can't manage
 * the brand opens the shared ones and changes only their own.
 */
export function SavedViewsMenu({
  saved,
  brandName,
  canManage,
  allLabel,
  plain,
  changed,
  describe,
  onOpen,
  triggerClass,
}: {
  saved: SavedViewsState;
  brandName: string;
  canManage: boolean;
  /** The list with nothing picked, such as "All prompts". */
  allLabel: string;
  /** Nothing is picked now. */
  plain: boolean;
  /** The open view's filters differ from what it holds. */
  changed: boolean;
  /** What a view holds, in words: "Performance: Late". */
  describe: (view: SavedView) => string[];
  /** Puts a view on the list; null for everything. */
  onOpen: (view: SavedView | null) => void;
  /** The page's own filter look, given whether a view is open. */
  triggerClass: (on: boolean) => string;
}) {
  const t = useTranslations('savedViews');
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const { active, views } = saved;
  const mine = (views ?? []).filter((view) => !view.shared);
  const shared = (views ?? []).filter((view) => view.shared);

  const pick = (view: SavedView | null) => {
    setOpen(false);
    onOpen(view);
  };
  const rename = async (view: SavedView) => {
    const name = renaming?.name.trim();
    if (!name) return;
    if (name === view.name || (await saved.update(view, { name }))) setRenaming(null);
  };

  const row = (view: SavedView) => {
    if (renaming?.id === view.id) {
      return (
        <li key={view.id}>
          <form
            className="flex items-center gap-1.5 p-1"
            onSubmit={(e) => {
              e.preventDefault();
              void rename(view);
            }}
          >
            <Input
              autoFocus
              value={renaming.name}
              maxLength={VIEW_NAME_MAX}
              aria-label={t('name')}
              className="h-8 text-sm"
              onChange={(e) => setRenaming({ id: view.id, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                setRenaming(null);
              }}
            />
            <Button type="submit" size="sm" disabled={saved.busy || !renaming.name.trim()}>
              {t('save')}
            </Button>
          </form>
        </li>
      );
    }
    if (deleting === view.id) {
      return (
        <li key={view.id} className="space-y-2 rounded-md bg-muted/60 p-2">
          <p className="text-sm break-words">
            {view.shared
              ? t('confirmShared', { name: view.name, brand: brandName })
              : t('confirm', { name: view.name })}
          </p>
          <div className="flex justify-end gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={saved.busy}
              onClick={() => void saved.remove(view).then((ok) => ok && setDeleting(null))}
            >
              {t('delete')}
            </Button>
          </div>
        </li>
      );
    }
    const on = active?.id === view.id;
    const holds = [
      ...describe(view),
      ...(view.config.columns
        ? [
            t('columns', {
              count: view.config.columns.order.filter(
                (id) => !view.config.columns!.hidden.includes(id),
              ).length,
            }),
          ]
        : []),
    ].join(' · ');
    return (
      <li key={view.id} className="flex items-center gap-1 rounded-md hover:bg-muted">
        <button
          type="button"
          aria-current={on || undefined}
          title={holds ? `${view.name}\n${holds}` : view.name}
          onClick={() => pick(view)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-start focus-visible:bg-muted focus-visible:outline-none"
        >
          <Check className={cn('size-4 shrink-0', !on && 'invisible')} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{view.name}</span>
            {holds && <span className="block truncate text-xs text-muted-foreground">{holds}</span>}
          </span>
        </button>
        {(!view.shared || canManage) && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="me-1 shrink-0 text-muted-foreground"
                  aria-label={t('more', { name: view.name })}
                />
              }
            >
              <MoreHorizontal aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-44" finalFocus={false}>
              <DropdownMenuItem onClick={() => setRenaming({ id: view.id, name: view.name })}>
                <Pencil aria-hidden />
                {t('rename')}
              </DropdownMenuItem>
              {canManage && (
                <DropdownMenuItem onClick={() => void saved.update(view, { shared: !view.shared })}>
                  {view.shared ? <UserRound aria-hidden /> : <Share2 aria-hidden />}
                  {view.shared ? t('unshare') : t('share')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onClick={() => setDeleting(view.id)}>
                <Trash2 aria-hidden />
                {t('delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </li>
    );
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) saved.load();
        else {
          setRenaming(null);
          setDeleting(null);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-saved-views
            title={active ? active.name : t('hint')}
            aria-label={active ? t('opened', { name: active.name }) : t('label')}
            className={cn(
              'max-w-[240px] min-w-0 gap-1.5 @max-[720px]/filters:max-w-[160px]',
              triggerClass(active !== null),
            )}
          />
        }
      >
        <Bookmark
          className={cn('h-3.5 w-3.5 shrink-0', active && 'fill-gold text-gold')}
          aria-hidden
        />
        <span className={cn('truncate', active && 'font-semibold')}>
          {active ? active.name : t('label')}
        </span>
        {active && changed && (
          <span data-view-changed className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold">
            <span className="sr-only">{t('changed')}</span>
          </span>
        )}
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[min(26rem,var(--available-height))] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-1"
      >
        <PopoverTitle className="sr-only">{t('label')}</PopoverTitle>
        {views === null ? (
          <p
            role="status"
            className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground"
          >
            {saved.failed ? (
              t('unavailable')
            ) : (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden />
                {t('loading')}
              </>
            )}
          </p>
        ) : views.length === 0 ? (
          <div className="px-4 py-5 text-center">
            <Bookmark className="mx-auto size-6 text-muted-foreground/50" aria-hidden />
            <p className="mt-2 text-sm font-medium">{t('empty')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t('emptyHint')}</p>
          </div>
        ) : (
          <>
            <button
              type="button"
              aria-current={(!active && plain) || undefined}
              onClick={() => pick(null)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <Check
                className={cn('size-4 shrink-0', (active || !plain) && 'invisible')}
                aria-hidden
              />
              {allLabel}
            </button>
            {mine.length > 0 && (
              <section className="mt-1 border-t pt-1">
                <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{t('mine')}</h3>
                <ul aria-label={t('mine')}>{mine.map(row)}</ul>
              </section>
            )}
            {shared.length > 0 && (
              <section className="mt-1 border-t pt-1">
                <h3 className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-muted-foreground">
                  <span className="min-w-0 truncate">{t('shared', { brand: brandName })}</span>
                  <InfoTip label={t('shared', { brand: brandName })} text={t('sharedHint')} />
                </h3>
                <ul aria-label={t('shared', { brand: brandName })}>{shared.map(row)}</ul>
              </section>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
