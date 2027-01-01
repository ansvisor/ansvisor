'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Crown, Download, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CONTACT_SALES_URL, PLANS } from '@/config/plans';
import { formatDate, formatNumber, formatTimeSeconds, timeZoneOffsetLabel } from '@/lib/format';
import { toCsv } from '@/lib/csv';
import { cn } from '@/lib/utils';
import { saveBlob } from '@/lib/download';
import {
  exportActivityLog,
  getActivityLog,
  type ActivityLogEntry,
  type ActivityLogFilters,
  type ActivityLogRead,
} from '@/lib/actions/activity-log';
import {
  ACTIVITY_AREA_GROUPS,
  type ActivityArea,
  type ActivityAreaGroup,
} from '@/lib/activity-log/actions';
import { useActivityDescription, type ActivityDescription } from './activity-log-description';
import { InfoTip } from './info-tip';
import { LogStreamCard } from './log-stream-card';

const ALL = 'all';

/** The CSV's columns: stable names, as the other exports' are. */
export const ACTIVITY_CSV_HEADERS = [
  'created_at',
  'person',
  'ip_address',
  'action',
  'description',
  'brand',
  'target_type',
  'target_id',
  'details',
];

/** A picked day's start, in the person's own time, as an instant. */
export function dayStart(day: string, addDays = 0): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + addDays).toISOString();
}

/** The filters as the server reads them: whole days, the last one included. */
export function filtersOf(
  actorId: string,
  type: string,
  from: string | null,
  to: string | null,
): ActivityLogFilters {
  return {
    actorId: actorId === ALL ? null : actorId,
    type: type === ALL ? null : type,
    from: from ? dayStart(from) : null,
    to: to ? dayStart(to, 1) : null,
  };
}

/**
 * Settings › Activity log (00602): who signed in and who changed what in
 * the workspace, and when, newest first, for its Admins. Filters by person,
 * by type and by days, pages of 50, and a CSV of what the filters pick.
 * Enterprise, the agency plans and self-host: on another plan it is locked,
 * with the way to sales; anyone but an Admin is told it is theirs.
 */
export function ActivityLogSection() {
  return (
    <div className="space-y-6">
      {/* Stream to your SIEM (00681, #3488): Admins send the log on as it is written. */}
      <LogStreamCard />
      <ActivityLogCard />
    </div>
  );
}

/** Who a row without a name is by: Ansvisor's own team, or someone who left. */
const noName = (entry: ActivityLogEntry) =>
  entry.details.byAnsvisor === true ? 'ansvisorTeam' : 'formerMember';

function ActivityLogCard() {
  const t = useTranslations('settings.activityLog');
  const tCommon = useTranslations('common');
  const describe = useActivityDescription();

  const [actorId, setActorId] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [read, setRead] = useState<ActivityLogRead | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const filters = useMemo(() => filtersOf(actorId, type, from, to), [actorId, type, from, to]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    getActivityLog(filters, page)
      .catch((): ActivityLogRead => ({ ok: false, failure: 'failed' }))
      .then((next) => {
        if (!live) return;
        setRead(next);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [filters, page, attempt]);

  /** A filter changed: back to the first page. */
  const refilter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(0);
    };

  const download = useCallback(async () => {
    setExporting(true);
    try {
      const exported = await exportActivityLog(filters).catch(() => null);
      if (!exported?.ok) {
        toast.error(t('exportFailed'));
        return;
      }
      const rows = exported.entries.map((entry) => {
        const { text, detail } = describe(entry);
        return {
          created_at: entry.createdAt,
          person: entry.actorName ?? t(noName(entry)),
          ip_address: entry.ipAddress ?? '',
          action: entry.action,
          description: detail ? `${text}: ${detail}` : text,
          brand: entry.brandName ?? '',
          target_type: entry.targetType ?? '',
          target_id: entry.targetId ?? '',
          details: Object.keys(entry.details).length > 0 ? JSON.stringify(entry.details) : '',
        };
      });
      const csv = toCsv(rows, ACTIVITY_CSV_HEADERS);
      const date = new Date().toISOString().slice(0, 10);
      saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `activity-log_${date}.csv`);
      if (exported.truncated) toast.info(t('exportTruncated', { count: rows.length }));
    } finally {
      setExporting(false);
    }
  }, [filters, describe, t]);

  const typeItems = useMemo(
    () => [
      { value: ALL, label: t('filters.allTypes') },
      ...Object.values(ACTIVITY_AREA_GROUPS)
        .flat()
        .map((area: ActivityArea) => ({ value: area, label: t(`areas.${area}`) })),
    ],
    [t],
  );

  // The first read: what the page is, before anything is known.
  if (!read) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-1 h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-40 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (!read.ok && read.failure === 'locked') {
    const planName = PLANS[read.requiredPlan].name;
    return (
      <Card data-slot="activity-log-locked">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {t('title')}
            <Badge variant="outline" className="gap-1">
              <Crown aria-hidden className="h-3 w-3" />
              {planName}
            </Badge>
          </CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Crown aria-hidden className="mt-0.5 h-5 w-5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-medium">{t('lockedTitle')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t('lockedDescription')}</p>
            </div>
          </div>
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants()}
          >
            {t('contactSales')}
          </a>
        </CardContent>
      </Card>
    );
  }

  if (!read.ok && read.failure === 'forbidden') {
    return (
      <Card data-slot="activity-log-forbidden">
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('adminOnly')}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const people = read.ok ? read.people : [];
  const personItems = [
    { value: ALL, label: t('filters.everyone') },
    ...people.map((p) => ({ value: p.id, label: p.name })),
  ];
  const filtered = actorId !== ALL || type !== ALL || from !== null || to !== null;
  const first = read.ok ? read.page * read.pageSize : 0;
  const last = read.ok ? first + read.entries.length : 0;

  return (
    <Card data-slot="activity-log">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="activity-person">{t('filters.person')}</Label>
            <Select
              items={personItems}
              value={actorId}
              onValueChange={(v) => refilter(setActorId)(v ?? ALL)}
            >
              <SelectTrigger id="activity-person" className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {personItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="activity-type">{t('filters.type')}</Label>
            <Select
              items={typeItems}
              value={type}
              onValueChange={(v) => refilter(setType)(v ?? ALL)}
            >
              <SelectTrigger id="activity-type" className="h-8 w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('filters.allTypes')}</SelectItem>
                {(Object.keys(ACTIVITY_AREA_GROUPS) as ActivityAreaGroup[]).map((group) => (
                  <Fragment key={group}>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel>{t(`areaGroups.${group}`)}</SelectLabel>
                      {ACTIVITY_AREA_GROUPS[group].map((area) => (
                        <SelectItem key={area} value={area}>
                          {t(`areas.${area}`)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </Fragment>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="activity-from">{t('filters.from')}</Label>
            <DatePicker
              id="activity-from"
              value={from}
              onChange={refilter(setFrom)}
              max={to ?? undefined}
              clearable
              className="h-8 w-33 text-xs"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="activity-to">{t('filters.to')}</Label>
            <DatePicker
              id="activity-to"
              value={to}
              onChange={refilter(setTo)}
              min={from ?? undefined}
              clearable
              className="h-8 w-33 text-xs"
            />
          </div>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setActorId(ALL);
                setType(ALL);
                setFrom(null);
                setTo(null);
                setPage(0);
              }}
            >
              {t('filters.clear')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="ms-auto"
            onClick={() => void download()}
            disabled={exporting || !read.ok || read.total === 0}
            data-action="activity-log-csv"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {t('downloadCsv')}
          </Button>
        </div>

        {!read.ok ? (
          <div className="flex flex-col items-start gap-3 py-6 text-sm text-muted-foreground">
            {t('loadFailed')}
            <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {tCommon('retry')}
            </Button>
          </div>
        ) : read.entries.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground" data-slot="activity-log-empty">
            {filtered ? t('noMatches') : t('empty')}
          </p>
        ) : (
          <div className={cn('@container', loading && 'opacity-60 transition-opacity')}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">
                    {t('columns.whenZone', { zone: timeZoneOffsetLabel() })}
                  </TableHead>
                  <TableHead className="w-36">{t('columns.person')}</TableHead>
                  <TableHead className="hidden w-36 @3xl:table-cell">
                    <span className="inline-flex items-center gap-1">
                      {t('columns.ipAddress')}
                      <InfoTip label={t('columns.ipAddress')} text={t('ipAddressInfo')} />
                    </span>
                  </TableHead>
                  <TableHead>{t('columns.change')}</TableHead>
                  <TableHead className="w-32">{t('columns.brand')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {read.entries.map((entry: ActivityLogEntry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      <time dateTime={entry.createdAt}>
                        <span className="block">{formatDate(entry.createdAt)}</span>
                        <span className="block">{formatTimeSeconds(entry.createdAt)}</span>
                      </time>
                    </TableCell>
                    <TableCell className="text-sm">
                      {entry.actorName ?? (
                        <span className="text-muted-foreground">{t(noName(entry))}</span>
                      )}
                      {entry.ipAddress && (
                        <span
                          className="block max-w-36 text-xs break-all whitespace-normal text-muted-foreground tabular-nums @3xl:hidden"
                          dir="ltr"
                        >
                          {entry.ipAddress}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-xs break-all whitespace-normal text-muted-foreground tabular-nums @3xl:table-cell">
                      <span dir="ltr">{entry.ipAddress ?? '—'}</span>
                    </TableCell>
                    <TableCell className="text-sm whitespace-normal">
                      <ActivityChange entry={entry} describe={describe} />
                    </TableCell>
                    <TableCell className="text-sm whitespace-normal text-muted-foreground">
                      {entry.brandName ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {read.ok && read.total > read.pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="tabular-nums">
              {t('showing', {
                first: formatNumber(first + 1),
                last: formatNumber(last),
                total: formatNumber(read.total),
              })}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loading || read.page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                {t('newer')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || last >= read.total}
                onClick={() => setPage((p) => p + 1)}
              >
                {t('older')}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** A row's change: the sentence, and what it kept on a quieter second line. */
function ActivityChange({
  entry,
  describe,
}: {
  entry: ActivityLogEntry;
  describe: (entry: ActivityLogEntry) => ActivityDescription;
}) {
  const { text, detail } = describe(entry);
  return (
    <div className="min-w-0">
      <p>{text}</p>
      {detail && <p className="line-clamp-2 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}
