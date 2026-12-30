'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { FileText, Hash, Loader2, RotateCcw, Tag, Trash2 } from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { CollapsedSearch } from '@/components/ui/collapsed-search';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { deleteTrashItems, getTrash, restoreTrashItem, type TrashRead } from '@/lib/actions/trash';
import { formatDate } from '@/lib/format';
import {
  RESTORE_WHY,
  restoreAll,
  TRASH_DAYS,
  TRASH_DELETE_BATCH,
  TRASH_KINDS,
  type TrashItem,
  type TrashKind,
} from '@/lib/trash';
import { cn } from '@/lib/utils';

const ICONS: Record<TrashKind, typeof Hash> = { prompt: Hash, topic: Tag, content: FileText };
const ALL = 'all';
/** Fewer days than this left: amber. */
const SOON_DAYS = 7;

/**
 * Settings › Trash (#4240): the prompts, topics and content deleted in the
 * last 30 days, for the people who may delete them (admins and managers).
 */
export function TrashSection() {
  const t = useTranslations('settings.trash');
  const { canManage } = useUserRole();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          {t('title')}
          <InfoTip label={t('title')} text={t('tip')} />
        </CardTitle>
        <CardDescription>
          {canManage ? t('description', { days: TRASH_DAYS }) : t('managersOnly')}
        </CardDescription>
      </CardHeader>
      {canManage && <TrashList />}
    </Card>
  );
}

function TrashList() {
  const t = useTranslations('settings.trash');
  const { guard } = useUpgradeGate();
  const [read, setRead] = useState<TrashRead | null>(null);
  const [kind, setKind] = useState<TrashKind | typeof ALL>(ALL);
  const [brand, setBrand] = useState(ALL);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState<TrashItem[] | null>(null);
  /** The items being restored or deleted now. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(
    () =>
      getTrash()
        .catch((): TrashRead => ({ ok: false }))
        .then(setRead),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!read) {
    return (
      <CardContent role="status" aria-label={t('loading')} className="space-y-3">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-11 w-full" />
        ))}
      </CardContent>
    );
  }
  if (!read.ok) {
    return (
      <CardContent className="flex flex-wrap items-center gap-3 text-sm">
        <span role="alert">{t('loadFailed')}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          {t('retry')}
        </Button>
      </CardContent>
    );
  }
  if (read.items.length === 0) {
    return (
      <CardContent data-slot="trash-empty" className="py-14 text-center">
        <Trash2 className="mx-auto size-10 text-muted-foreground/40" aria-hidden />
        <p className="mt-3 text-sm font-medium">{t('empty')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('emptyHint', { days: TRASH_DAYS })}</p>
      </CardContent>
    );
  }

  const { items } = read;
  const brands = [...new Map(items.map((item) => [item.brandId, item.brandName]))];
  const brandItems = [{ value: ALL, label: t('allBrands') }].concat(
    brands.map(([value, label]) => ({ value, label })),
  );
  const words = search.trim().toLocaleLowerCase();
  const inView = items.filter(
    (item) =>
      (brand === ALL || item.brandId === brand) &&
      (!words || item.title.toLocaleLowerCase().includes(words)),
  );
  const shown = inView.filter((item) => kind === ALL || item.kind === kind);
  const chosen = shown.filter((item) => picked.has(item.id));

  const leave = async () => {
    setPicked(new Set());
    await load();
    setBusy(new Set());
  };

  const restore = async (list: TrashItem[]) => {
    setBusy(new Set(list.map((item) => item.id)));
    const { restored, waiting, lostTopic, failed, why } = await restoreAll(list, restoreTrashItem);
    if (restored > 0) {
      const notes = [
        waiting > 0 && t('restoredWaiting', { count: waiting }),
        lostTopic > 0 && t('restoredNoTopic', { count: lostTopic }),
      ].filter(Boolean);
      toast.success(t('restored', { count: restored }), {
        ...(notes.length > 0 && { description: notes.join(' ') }),
      });
    }
    if (failed > 0) {
      toast.error(t('restoreFailed', { count: failed }), {
        ...(why.length > 0 && {
          description: why.map((reason) => t(RESTORE_WHY[reason])).join(' '),
        }),
      });
    }
    await leave();
  };

  const deleteNow = async (list: TrashItem[]) => {
    setDeleting(null);
    setBusy(new Set(list.map((item) => item.id)));
    let deleted = 0;
    for (let start = 0; start < list.length; start += TRASH_DELETE_BATCH) {
      const batch = list.slice(start, start + TRASH_DELETE_BATCH).map((item) => item.id);
      const result = await deleteTrashItems(batch).catch(() => ({ ok: false as const }));
      if (!result.ok) break;
      deleted += result.deleted;
    }
    if (deleted > 0) toast.success(t('deletedNow', { count: deleted }));
    if (deleted < list.length) toast.error(t('deleteFailed', { count: list.length - deleted }));
    await leave();
  };

  const toggle = (id: string, on: boolean) =>
    setPicked((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const locked = busy.size > 0;
  const about = (item: TrashItem) =>
    item.kind === 'prompt'
      ? [t('kind.prompt'), item.topic]
      : item.kind === 'topic'
        ? [t('kind.topic'), t('topicPrompts', { count: item.prompts })]
        : [t('kind.content')];

  return (
    <>
      <CardContent className="flex min-h-9 flex-wrap items-center gap-2">
        {chosen.length > 0 ? (
          <>
            <span className="text-sm font-medium">{t('picked', { count: chosen.length })}</span>
            <Button size="sm" disabled={locked} onClick={guard(() => void restore(chosen))}>
              {locked ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <RotateCcw aria-hidden />
              )}
              {t('restore')}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={locked}
              onClick={guard(() => setDeleting(chosen))}
            >
              <Trash2 aria-hidden />
              {t('deleteNow')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={locked}
              onClick={() => setPicked(new Set())}
            >
              {t('clearPicked')}
            </Button>
          </>
        ) : (
          <>
            <div
              role="group"
              aria-label={t('kinds')}
              className="flex flex-wrap gap-0.5 rounded-full p-[3px] dark:bg-muted/40"
            >
              {([ALL, ...TRASH_KINDS] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={kind === id}
                  onClick={() => setKind(id)}
                  className={cn(
                    'inline-flex h-7 items-center rounded-full px-3 text-xs',
                    kind === id ? cn(SEGMENT_ON, 'font-semibold') : SEGMENT_OFF,
                  )}
                >
                  {t(`tabs.${id}`)} ·{' '}
                  {id === ALL ? inView.length : inView.filter((item) => item.kind === id).length}
                </button>
              ))}
            </div>
            <div className="ms-auto flex items-center gap-2">
              {brands.length > 1 && (
                <Select
                  items={brandItems}
                  value={brand}
                  onValueChange={(value) => setBrand(value ?? ALL)}
                >
                  <SelectTrigger size="sm" aria-label={t('brand')} className="max-w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {brandItems.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <CollapsedSearch
                label={t('search')}
                closeLabel={t('closeSearch')}
                value={search}
                onChange={setSearch}
                placeholder={t('search')}
              />
            </div>
          </>
        )}
      </CardContent>
      <CardContent className="@container/trash p-0">
        {shown.length === 0 ? (
          <p className="px-6 pb-4 text-sm text-muted-foreground">{t('noMatch')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="ps-6">
                  <span className="flex items-center gap-3">
                    <Checkbox
                      aria-label={t('pickAll')}
                      checked={chosen.length === shown.length}
                      disabled={locked}
                      onCheckedChange={(on) =>
                        setPicked(on === true ? new Set(shown.map((item) => item.id)) : new Set())
                      }
                    />
                    {t('columns.item')}
                  </span>
                </TableHead>
                <TableHead className="@max-[760px]/trash:hidden">{t('brand')}</TableHead>
                <TableHead className="@max-[560px]/trash:hidden">{t('columns.deleted')}</TableHead>
                <TableHead>{t('columns.left')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('columns.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((item) => {
                const Icon = ICONS[item.kind];
                const title = item.title.trim() || t('untitled');
                const working = busy.has(item.id);
                return (
                  <TableRow key={item.id} data-slot="trash-row">
                    <TableCell className="ps-6">
                      <span className="flex items-center gap-3">
                        <Checkbox
                          aria-label={t('pick', { title })}
                          checked={picked.has(item.id)}
                          disabled={locked}
                          onCheckedChange={(on) => toggle(item.id, on === true)}
                        />
                        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0">
                          <span
                            title={title}
                            className="block max-w-[420px] truncate text-sm font-medium @max-[900px]/trash:max-w-[230px] @max-[640px]/trash:max-w-[150px] @max-[400px]/trash:max-w-[100px]"
                          >
                            {title}
                          </span>
                          <span className="block max-w-[420px] truncate text-xs text-muted-foreground @max-[900px]/trash:max-w-[230px] @max-[640px]/trash:max-w-[150px] @max-[400px]/trash:max-w-[100px]">
                            {about(item).filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-sm text-muted-foreground @max-[760px]/trash:hidden">
                      {item.brandName}
                    </TableCell>
                    <TableCell className="whitespace-nowrap @max-[560px]/trash:hidden">
                      <span className="block max-w-36 truncate text-sm">
                        {item.deletedBy ?? t('formerMember')}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(item.deletedAt)}
                      </span>
                    </TableCell>
                    <TableCell
                      className={cn(
                        'text-sm whitespace-nowrap tabular-nums',
                        item.daysLeft < SOON_DAYS
                          ? 'font-medium text-amber-700 dark:text-amber-400'
                          : 'text-muted-foreground',
                      )}
                    >
                      {t('daysLeft', { count: item.daysLeft })}
                    </TableCell>
                    <TableCell className="pe-4">
                      <span className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={locked}
                          title={t('restore')}
                          onClick={guard(() => void restore([item]))}
                        >
                          {working ? (
                            <Loader2 className="animate-spin" aria-hidden />
                          ) : (
                            <RotateCcw aria-hidden />
                          )}
                          <span className="@max-[460px]/trash:sr-only">{t('restore')}</span>
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={locked}
                          title={t('deleteNow')}
                          aria-label={t('deleteNowItem', { title })}
                          onClick={guard(() => setDeleting([item]))}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {read.total > items.length && (
          <p className="px-6 py-3 text-xs text-muted-foreground">
            {t('capped', { count: items.length })}
          </p>
        )}
      </CardContent>
      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('confirmTitle', { count: deleting?.length ?? 1 })}</DialogTitle>
            <DialogDescription>
              {deleting?.length === 1
                ? t('confirmOne', { title: deleting[0].title.trim() || t('untitled') })
                : t('confirmMany')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t('keep')}
            </Button>
            <Button variant="destructive" onClick={() => void deleteNow(deleting ?? [])}>
              {t('deleteNow')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
