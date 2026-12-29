'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, TrendingDown } from 'lucide-react';
import type {
  CitationDecay,
  CitationDecayOwner,
  CitationDecayPage,
  CitationRisePage,
  CitationsFilters,
} from '@/lib/actions/citations';
import { getCitationDecay } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMonthDay, formatNumber } from '@/lib/format';
import { RowsLoading } from '@/components/ui/rows-loading';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';

export type DecayOwnerFilter = 'all' | 'you' | 'competitor';

const DAY_MS = 86_400_000;

/** A read's filters as picked: a preset's dates come from the clock on each read. */
export function picked(filters: CitationsFilters): CitationsFilters {
  if (filters.datePreset === 'custom') return filters;
  return { ...filters, dateFrom: undefined, dateTo: undefined };
}

/** A page's label without a title: its path. */
export function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    const path = `${u.pathname}${u.search}`;
    return path && path !== '/' ? path : u.host;
  } catch {
    return url;
  }
}

/** Whole UTC days from `day` to today. */
export function daysAgo(day: string): number {
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.max(0, Math.round((today - Date.parse(`${day}T00:00:00Z`)) / DAY_MS));
}

export const dayLabel = (day: string) => formatMonthDay(`${day}T00:00:00Z`, 'UTC');

/**
 * The last 30 days as bars: the peak dark, a day without a run dashed. With
 * `risingFrom` the days from there on are green instead.
 */
export function DecayBars({
  daily,
  peakIndex = -1,
  risingFrom = -1,
  height = 22,
  className,
}: {
  daily: (number | null)[];
  peakIndex?: number;
  risingFrom?: number;
  height?: number;
  className?: string;
}) {
  const max = Math.max(1, ...daily.map((v) => v ?? 0));
  return (
    <span className={cn('inline-flex items-end gap-px', className)} style={{ height }} aria-hidden>
      {daily.map((value, i) =>
        value === null ? (
          <i
            key={i}
            className="block h-px w-0.5 border-t border-dashed border-muted-foreground/60"
          />
        ) : (
          <i
            key={i}
            className={cn(
              'block w-0.5 rounded-sm',
              risingFrom >= 0 && i >= risingFrom
                ? 'bg-emerald-600 dark:bg-emerald-400'
                : i === peakIndex
                  ? 'bg-foreground'
                  : 'bg-muted-foreground/50',
            )}
            style={{ height: Math.max(1, (value / max) * height) }}
          />
        ),
      )}
    </span>
  );
}

export function OwnerBadge({
  owner,
  competitor,
}: {
  owner: CitationDecayOwner;
  competitor: string | null;
}) {
  const t = useTranslations('citations.decay');
  if (owner === 'you') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
      >
        {t('owner.you')}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px]">
      {owner === 'competitor' ? (competitor ?? t('owner.competitor')) : t('owner.other')}
    </Badge>
  );
}

/** A listed page: its title or path, whose it is, its address and a link to it. */
export function CitedPage({
  page,
}: {
  page: Pick<CitationDecayPage, 'url' | 'title' | 'owner' | 'competitor'>;
}) {
  const t = useTranslations('citations.decay');
  return (
    <div className="flex min-w-0 max-w-[300px] flex-col">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-sm font-medium" title={page.title || page.url}>
          {page.title || pageLabel(page.url)}
        </span>
        <OwnerBadge owner={page.owner} competitor={page.competitor} />
      </div>
      <div className="flex min-w-0 items-center gap-1 pt-0.5 text-[11px] text-muted-foreground">
        <span className="truncate" title={page.url}>
          {page.url.replace(/^https?:\/\/(www\.)?/, '')}
        </span>
        <a
          href={page.url}
          target="_blank"
          rel="noreferrer noopener"
          className="shrink-0 hover:text-foreground"
          aria-label={t('openPage')}
          title={t('openPage')}
          onClick={(e) => e.stopPropagation()}
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}

export function StatusBadge({
  status,
}: {
  status: CitationDecayPage['status'] | CitationRisePage['status'];
}) {
  const t = useTranslations('citations.decay');
  return (
    <Badge
      variant="outline"
      className={cn(
        'text-[10px]',
        status === 'stopped'
          ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400'
          : status === 'new' || status === 'rising'
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
            : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
      )}
    >
      {t(`status.${status}`)}
    </Badge>
  );
}

/** The row above both of Change's lists: Rising or Falling, whose pages, and the list's sum. */
export function ChangeToolbar({
  views,
  owner,
  onOwner,
  children,
}: {
  views?: ReactNode;
  owner: DecayOwnerFilter;
  onOwner: (owner: DecayOwnerFilter) => void;
  children?: ReactNode;
}) {
  const t = useTranslations('citations.decay');
  return (
    <div className="flex flex-wrap items-center gap-2">
      {views}
      <Segments
        label={t('columns.page')}
        value={owner}
        onValue={onOwner}
        options={[
          ['all', t('filter.all')],
          ['you', t('filter.you')],
          ['competitor', t('filter.competitor')],
        ]}
      />
      {children && (
        <p className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {children}
        </p>
      )}
    </div>
  );
}

/** One of a few, as joined buttons; the chosen one is gold. */
export function Segments<T extends string>({
  label,
  value,
  onValue,
  options,
}: {
  label: string;
  value: T;
  onValue: (value: T) => void;
  options: [value: T, name: ReactNode][];
}) {
  return (
    <div
      className="inline-flex gap-0.5 rounded-md border p-0.5 text-xs"
      role="group"
      aria-label={label}
    >
      {options.map(([option, name]) => (
        <button
          key={option}
          type="button"
          onClick={() => onValue(option)}
          aria-pressed={value === option}
          className={cn(
            'inline-flex items-center gap-1 rounded px-2.5 py-1 transition-colors',
            value === option ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/**
 * Citations › Change › Falling (#3648): the cited pages whose citations fell over the
 * period: the day they peaked, the last day they were cited and how fast they
 * declined, the brand's own and everyone else's. Read when the tab is opened
 * and kept under its filters; the rule is lib/citations/decay.ts.
 */
export function DecayTab({
  brandId,
  filters,
  views,
  owner,
  onOwner,
  onLoaded,
  onOpenPage,
}: {
  brandId: string;
  /** The tab's filters, as the other tabs read them. */
  filters: CitationsFilters;
  /** The Rising and Falling switch, first in the row above the list. */
  views?: ReactNode;
  owner: DecayOwnerFilter;
  onOwner: (owner: DecayOwnerFilter) => void;
  /** The list read, for the page's CSV and Google Sheets export. */
  onLoaded?: (decay: CitationDecay | null) => void;
  /** Opens a page's details; without it a row links to the page. */
  onOpenPage?: (page: CitationDecayPage) => void;
}) {
  const t = useTranslations('citations.decay');
  const tPage = useTranslations('citations.page');
  const tLoading = useTranslations('brandVisibility');
  const { cache } = useBrandVisibilityShell();
  const key = readKey('citationDecay', brandId, picked(filters));

  const [read, setRead] = useState<{ key: string; decay: CitationDecay | null; failed: boolean }>(
    () => ({ key, decay: cache.get<CitationDecay>(key) ?? null, failed: false }),
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    const kept = cache.get<CitationDecay>(key) ?? null;
    setRead({ key, decay: kept, failed: false });
    getCitationDecay(brandId, filters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setRead({ key, decay: res, failed: false });
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setRead({ key, decay: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // filters is read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  const decay = read.key === key ? read.decay : null;
  useEffect(() => {
    onLoaded?.(decay);
  }, [decay, onLoaded]);

  const pages = (decay?.pages ?? []).filter((p) => owner === 'all' || p.owner === owner);
  const pager = usePagination(pages.length, `${key}|${owner}`);

  if (read.key === key && read.failed) {
    return (
      <div className="space-y-3">
        <ChangeToolbar views={views} owner={owner} onOwner={onOwner} />
        <ReadError
          compact
          className="border-0 shadow-none"
          title={t('readError')}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      </div>
    );
  }
  if (!decay) {
    return (
      <div className="space-y-3">
        <ChangeToolbar views={views} owner={owner} onOwner={onOwner} />
        <RowsLoading label={tLoading('loading')} />
      </div>
    );
  }

  const empty = (title: string, body: string) => (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <TrendingDown className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{body}</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <ChangeToolbar views={views} owner={owner} onOwner={onOwner}>
        {decay.status === 'ok' && decay.totals.pages > 0
          ? t('summary', {
              pages: decay.totals.pages,
              yours: decay.totals.yours,
              lost: decay.totals.lostPerWeek,
            })
          : t('summaryNone')}
        <InfoTip label={tPage('howItWorks')} text={t('method')} />
      </ChangeToolbar>
      {decay.window.adjusted && decay.status !== 'promptFilter' && (
        <p className="text-xs text-muted-foreground">{t(`window.${decay.window.adjusted}`)}</p>
      )}

      {decay.status === 'promptFilter' ? (
        empty(t('promptFilter'), t('promptFilterBody'))
      ) : decay.status === 'notEnoughDays' ? (
        empty(t('notEnoughDays'), t('notEnoughDaysBody'))
      ) : pages.length === 0 ? (
        empty(t('empty'), t('emptyBody'))
      ) : (
        <>
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{t('columns.page')}</TableHead>
                <TableHead className="text-xs">{t('columns.peak')}</TableHead>
                <TableHead className="text-xs">{t('columns.lastCited')}</TableHead>
                <TableHead className="text-xs">{t('columns.daily')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.decline')}</TableHead>
                <TableHead className="text-xs">{t('columns.status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pages.slice(pager.start, pager.end).map((page) => (
                <TableRow
                  key={page.url}
                  data-decay-page={page.url}
                  className={cn(onOpenPage && 'cursor-pointer')}
                  onClick={onOpenPage ? () => onOpenPage(page) : undefined}
                >
                  <TableCell>
                    <CitedPage page={page} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {dayLabel(page.peakDay)}
                    <span className="block text-[11px] text-muted-foreground">
                      {t('peakWeek', { count: page.peakCitations })}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {dayLabel(page.lastCited)}
                    <span className="block text-[11px] text-muted-foreground">
                      {t('daysAgo', { count: daysAgo(page.lastCited) })}
                    </span>
                  </TableCell>
                  <TableCell>
                    <DecayBars daily={page.daily} peakIndex={page.peakIndex} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-end text-xs tabular-nums">
                    <span className="text-red-700 dark:text-red-400">
                      −{formatNumber(Math.round(page.decline * 100))}%
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {t(page.status === 'stopped' ? 'inDays' : 'overDays', { count: page.days })}
                    </span>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={page.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePager
            page={pager.page}
            totalPages={pager.totalPages}
            total={pages.length}
            start={pager.start}
            end={pager.end}
            onPage={pager.setPage}
          />
        </>
      )}
    </div>
  );
}
