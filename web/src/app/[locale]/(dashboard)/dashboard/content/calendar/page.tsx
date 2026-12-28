'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { ContentHeader } from '@/components/content/content-header';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { weekStartOf } from '@/lib/date-grid';
import { readUrlChoice, writeUrlParams } from '@/lib/url-state';
import { cn } from '@/lib/utils';
import {
  getContentCalendar,
  setDraftPlannedOn,
  setOpportunityPlannedOn,
} from '@/lib/actions/content-calendar';
import {
  AGENT_AUTHOR,
  CALENDAR_KINDS,
  CALENDAR_VIEWS,
  calendarAuthors,
  calendarDays,
  calendarIcs,
  calendarItems,
  keyMove,
  localDay,
  passesFilters,
  stepAnchor,
  type CalendarAuthorFilter,
  type CalendarItem,
  type CalendarStatusFilter,
  type CalendarView,
  type ContentCalendarRead,
} from '@/lib/content/calendar';
import { CalendarBoard, KIND_BAR, type CanMove } from './_calendar-board';

type Read = { key: string; data: ContentCalendarRead | null; failed: boolean };

/**
 * Content › Calendar (#3478): what is planned and published, week by week.
 * Drafts sit on the day they are planned for, published pages on the day
 * they went live, open opportunities on the day someone planned them; what
 * has no day waits in Unscheduled. A card moves by drag and drop, with the
 * keyboard (Space picks it up, the arrows move it a day or a week, Enter
 * drops it, Escape puts it back), or from its menu's Set date. Each move can
 * be undone from its toast. The view lives in the URL (?view=week).
 */
export default function ContentCalendarPage() {
  const t = useTranslations('contentEditor.calendar');
  const tNav = useTranslations('nav');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const serverError = useCaughtErrorText();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();

  const today = localDay(new Date());
  const weekStart = useMemo(() => weekStartOf(locale), [locale]);
  const [view, setView] = useState<CalendarView>('weeks');
  const [anchor, setAnchor] = useState(today);
  const [status, setStatus] = useState<CalendarStatusFilter>('all');
  const [author, setAuthor] = useState<CalendarAuthorFilter>('all');
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The card picked up with the keyboard, and the day it would drop on.
  const [lifted, setLifted] = useState<{ item: CalendarItem; day: string } | null>(null);
  // The card whose Set date dialog is open, and the day picked in it.
  const [dating, setDating] = useState<{ item: CalendarItem; day: string | null } | null>(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of the URL after mount
    setView(readUrlChoice('view', CALENDAR_VIEWS, 'weeks'));
  }, []);

  const days = useMemo(() => calendarDays(anchor, view, weekStart), [anchor, view, weekStart]);
  const from = days[0];
  const to = days[days.length - 1];
  const readKey = `${activeBrandId}:${from}:${to}`;

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    getContentCalendar(activeBrandId, from, to)
      .then((data) => {
        if (!cancelled) setRead({ key: readKey, data, failed: false });
      })
      .catch((err) => {
        console.error('Failed to load the content calendar:', err);
        if (!cancelled) setRead({ key: readKey, data: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, from, to, readKey, attempt]);

  const current = read?.key === readKey ? read : null;
  const { scheduled, unscheduled } = useMemo(
    () => (current?.data ? calendarItems(current.data, days) : { scheduled: [], unscheduled: [] }),
    [current, days],
  );
  const authors = useMemo(
    () => calendarAuthors([...scheduled, ...unscheduled]),
    [scheduled, unscheduled],
  );
  const shown = (items: CalendarItem[]) =>
    items.filter((item) => passesFilters(item, status, author));
  // The cards with the keyboard move shown where it would drop.
  const scheduledShown = shown(scheduled).map((item) =>
    lifted && item.key === lifted.item.key ? { ...item, day: lifted.day } : item,
  );
  const unscheduledShown = shown(unscheduled).filter(
    (item) => !lifted || item.key !== lifted.item.key,
  );
  if (lifted && !lifted.item.day && !scheduledShown.some((i) => i.key === lifted.item.key)) {
    scheduledShown.push({ ...lifted.item, day: lifted.day });
  }

  const dayLabel = useCallback(
    (day: string) =>
      format.dateTime(new Date(`${day}T12:00:00`), {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    [format],
  );

  /** Opportunities are planned by admins and managers, as their status is changed. */
  const canMove: CanMove = (item) => item.source === 'draft' || canManage;

  /** Moves a card in the read, so the page shows it at once. */
  const place = (key: string, day: string | null) =>
    setRead((r) => {
      if (!r?.data) return r;
      const [source, id] = key.split(':') as ['draft' | 'opportunity', string];
      const data = structuredClone(r.data);
      const lists =
        source === 'draft'
          ? ([data.drafts, data.unscheduledDrafts] as const)
          : ([data.opportunities, data.unscheduledOpportunities] as const);
      const [dated, undated] = lists;
      const from = [...dated, ...undated].find((row) => row.id === id);
      if (!from) return r;
      const row = { ...from, plannedOn: day };
      const without = <T extends { id: string }>(list: T[]) => list.filter((x) => x.id !== id);
      if (source === 'draft') {
        data.drafts = without(data.drafts);
        data.unscheduledDrafts = without(data.unscheduledDrafts);
        if (day) data.drafts.push(row as (typeof data.drafts)[number]);
        else data.unscheduledDrafts.unshift(row as (typeof data.drafts)[number]);
      } else {
        data.opportunities = without(data.opportunities);
        data.unscheduledOpportunities = without(data.unscheduledOpportunities);
        if (day) data.opportunities.push(row as (typeof data.opportunities)[number]);
        else data.unscheduledOpportunities.unshift(row as (typeof data.opportunities)[number]);
      }
      return { ...r, data };
    });

  const save = (item: CalendarItem, day: string | null) =>
    item.source === 'draft'
      ? setDraftPlannedOn(activeBrandId!, item.id, day)
      : setOpportunityPlannedOn(activeBrandId!, item.id, day);

  const move = async (item: CalendarItem, day: string | null) => {
    if (!activeBrandId || item.day === day) return;
    const before = item.day;
    place(item.key, day);
    const done = day ? t('moved', { day: dayLabel(day) }) : t('cleared', { title: item.title });
    setAnnounce(done);
    try {
      await save(item, day);
      toast.success(done, {
        action: {
          label: t('undo'),
          onClick: () => {
            place(item.key, before);
            save(item, before).catch((err) => {
              place(item.key, day);
              toast.error(serverError(err, t('failed')));
            });
          },
        },
      });
    } catch (err) {
      place(item.key, before);
      toast.error(serverError(err, t('failed')));
    }
  };
  const guardedMove = guard((item: CalendarItem, day: string | null) => void move(item, day), {
    action: tActions('planContent'),
  });

  // The keyboard move: the arrows move the card picked up, Enter drops it, Escape puts it back.
  useEffect(() => {
    if (!lifted) return;
    const rtl = document.documentElement.dir === 'rtl';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLifted(null);
        setAnnounce(t('keyboard.cancelled'));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const { item, day } = lifted;
        setLifted(null);
        guardedMove(item, day);
        return;
      }
      const next = keyMove(lifted.day, e.key, rtl);
      if (!next) return;
      e.preventDefault();
      setLifted({ ...lifted, day: next });
      setAnnounce(t('keyboard.picked', { title: lifted.item.title, day: dayLabel(next) }));
      // The view follows the card past its edge.
      if (next < from || next > to) setAnchor(next);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lifted, from, to, t, dayLabel, guardedMove]);

  const pickUp = (item: CalendarItem) => {
    const day = item.day ?? (today >= from && today <= to ? today : from);
    setLifted({ item, day });
    setAnnounce(t('keyboard.picked', { title: item.title, day: dayLabel(day) }));
  };

  const chooseView = (next: CalendarView) => {
    setView(next);
    writeUrlParams({ view: next === 'weeks' ? null : next });
  };

  const downloadIcs = () => {
    const planned = shown(scheduled);
    if (!planned.length) {
      toast.info(t('ics.nothing'));
      return;
    }
    const ics = calendarIcs(planned, (item) =>
      t('ics.event', { kind: t(`kinds.${item.kind}`), title: item.title }),
    );
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t('ics.file')}-${from}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    noteExport(activeBrandId, 'content', 'ics', planned.length);
  };

  const header = (
    <ContentHeader
      page={tNav('contentCalendar')}
      subtitle={t('description')}
      actions={
        activeBrandId ? (
          <>
            <HeaderIconAction label={t('ics.label')} hint={t('ics.hint')}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('ics.label')}
                onClick={downloadIcs}
                disabled={!current?.data}
              >
                <Download aria-hidden />
              </Button>
            </HeaderIconAction>
            <Button onClick={() => router.push('/dashboard/content/library?new=1')}>
              <Plus aria-hidden />
              {t('new')}
            </Button>
          </>
        ) : null
      }
    />
  );

  if (!activeBrandId) {
    return (
      <div className="space-y-6">
        {header}
        <div className="flex min-h-[400px] items-center justify-center">
          <p className="text-muted-foreground">{t('selectBrand')}</p>
        </div>
      </div>
    );
  }

  const statusItems = [
    { value: 'all', label: t('status.all') },
    ...CALENDAR_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
  ];
  const authorItems = [
    { value: 'all', label: t('author.all') },
    { value: AGENT_AUTHOR, label: t('author.agent') },
    ...authors.map((a) => ({ value: a.id, label: a.name })),
  ];
  const loading = !current;
  const empty = !!current?.data && scheduled.length === 0 && unscheduled.length === 0;
  const rangeLabel = format.dateTimeRange(
    new Date(`${from}T12:00:00`),
    new Date(`${to}T12:00:00`),
    { month: 'short', day: 'numeric', year: 'numeric' },
  );

  return (
    <div className="space-y-6">
      {header}
      <Card className="relative gap-0 overflow-clip py-0">
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('previous')}
              onClick={() => setAnchor(stepAnchor(anchor, view, -1))}
            >
              <ChevronLeft aria-hidden className="rtl:rotate-180" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('next')}
              onClick={() => setAnchor(stepAnchor(anchor, view, 1))}
            >
              <ChevronRight aria-hidden className="rtl:rotate-180" />
            </Button>
            <h2 className="ms-1.5 me-2 text-sm font-semibold whitespace-nowrap" aria-live="polite">
              {rangeLabel}
            </h2>
            <Button variant="outline" size="xs" onClick={() => setAnchor(today)}>
              {t('today')}
            </Button>
          </div>
          <div
            role="radiogroup"
            aria-label={t('viewLabel')}
            className="inline-flex gap-0.5 rounded-full bg-transparent p-[3px] dark:bg-muted/40"
          >
            {CALENDAR_VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => chooseView(v)}
                className={cn(
                  'h-[26px] rounded-full px-3 text-xs',
                  view === v ? cn(SEGMENT_ON, 'font-semibold') : SEGMENT_OFF,
                )}
              >
                {t(`views.${v}`)}
              </button>
            ))}
          </div>
          <Select
            items={statusItems}
            value={status}
            onValueChange={(v) => setStatus((v ?? 'all') as CalendarStatusFilter)}
          >
            <SelectTrigger className="text-xs" aria-label={t('status.label')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            items={authorItems}
            value={author}
            onValueChange={(v) => setAuthor((v ?? 'all') as string)}
          >
            <SelectTrigger className="text-xs" aria-label={t('author.label')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {authorItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <ul
            aria-label={t('legend')}
            className="ms-auto flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
          >
            {CALENDAR_KINDS.map((k) => (
              <li key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden className={cn('size-1.5 rounded-full', KIND_BAR[k])} />
                {t(`kinds.${k}`)}
              </li>
            ))}
          </ul>
        </div>

        {current?.failed ? (
          <div className="flex min-h-[300px] flex-col items-center justify-center gap-3">
            <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {t('retry')}
            </Button>
          </div>
        ) : (
          <div className="relative" aria-busy={loading || undefined}>
            <div className={cn((loading || empty) && 'pointer-events-none opacity-45')}>
              <CalendarBoard
                days={days}
                today={today}
                tall={view === 'week'}
                scheduled={scheduledShown}
                unscheduled={unscheduledShown}
                canMove={canMove}
                lifted={lifted?.item.key ?? null}
                target={lifted?.day ?? null}
                handlers={{
                  onMove: guardedMove,
                  onSetDate: (item) => setDating({ item, day: item.day }),
                  onPickUp: pickUp,
                  onShowWeek: (day) => {
                    setAnchor(day);
                    chooseView('week');
                  },
                }}
              />
            </div>
            {empty && (
              <div className="absolute inset-0 flex items-center justify-center p-4">
                <div className="flex max-w-md flex-col items-center gap-2 rounded-2xl bg-card px-8 py-6 text-center shadow-lg ring-1 ring-foreground/10">
                  <span className="inline-flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                    <CalendarDays aria-hidden className="size-5" />
                  </span>
                  <h3 className="mt-1.5 text-base font-semibold">{t('empty.title')}</h3>
                  <p className="text-sm text-muted-foreground">{t('empty.description')}</p>
                  <div className="mt-2.5 flex gap-2">
                    <Button variant="outline" onClick={() => router.push('/dashboard/content')}>
                      {t('empty.opportunities')}
                    </Button>
                    <Button onClick={() => router.push('/dashboard/content/library?new=1')}>
                      <Plus aria-hidden />
                      {t('empty.newContent')}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {lifted && (
          <div
            data-slot="calendar-keyboard-bar"
            className="absolute inset-x-0 bottom-3.5 z-30 mx-auto flex w-fit items-center gap-2.5 rounded-lg bg-primary px-3 py-2 text-xs whitespace-nowrap text-primary-foreground shadow-lg"
          >
            <b className="max-w-56 truncate">{lifted.item.title}</b>
            <span>· {dayLabel(lifted.day)}</span>
            <span className="opacity-85">{t('keyboard.hint')}</span>
          </div>
        )}
        <p className="sr-only" role="status" aria-live="assertive">
          {announce}
        </p>
      </Card>

      <Dialog open={dating !== null} onOpenChange={(open) => !open && setDating(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('dateDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('dateDialog.description', { title: dating?.item.title ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DatePicker
            value={dating?.day ?? null}
            onChange={(day) => setDating((d) => (d ? { ...d, day } : d))}
            clearable
            aria-label={t('dateDialog.title')}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDating(null)}>
              {t('dateDialog.cancel')}
            </Button>
            <Button
              onClick={() => {
                if (dating) guardedMove(dating.item, dating.day);
                setDating(null);
              }}
            >
              {t('dateDialog.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
