'use client';

import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { AlertCircle, ExternalLink, Filter as FilterIcon, Loader2, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AddCompetitorButton } from '@/components/citations/add-competitor-button';
import {
  CategoryBadge,
  DomainFavicon,
  PlatformsCell,
  UsageBar,
} from '@/components/citations/source-cells';
import { PAGE_SIZE, TablePager } from '@/components/table-pager';
import type { CitationDomainRow, CitationsDatePreset } from '@/lib/actions/citations';

/**
 * Citations' Domains table and the Domains and URLs tables' empty state,
 * in their own module so a custom dashboard's "Top cited domains" widget
 * (#3643) shows the same table the Citations page does.
 */
export const DomainsTable = memo(function DomainsTable({
  rows,
  brandId,
  onAdded,
  page,
  onPage,
  filters,
  onResetFilters,
  hasAnyCitations,
  loadFailed,
  onRetry,
}: {
  rows: CitationDomainRow[];
  brandId: string;
  onAdded: () => void;
  page: number;
  onPage: (p: number) => void;
  filters: { datePreset: CitationsDatePreset };
  onResetFilters: () => void;
  hasAnyCitations: boolean | null;
  loadFailed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('citations.page');
  if (rows.length === 0)
    return (
      <EmptyRows
        isFiltered={filters.datePreset !== 'all'}
        datePreset={filters.datePreset}
        onShowAll={onResetFilters}
        hasAnyCitations={hasAnyCitations}
        loadFailed={loadFailed}
        onRetry={onRetry}
      />
    );

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages - 1);
  const start = clampedPage * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, rows.length);
  const pageRows = rows.slice(start, end);

  return (
    <div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[56px] text-xs">{t('columns.rank')}</TableHead>
            <TableHead className="text-xs">{t('columns.domain')}</TableHead>
            <TableHead className="text-xs">{t('columns.platforms')}</TableHead>
            <TableHead className="text-xs">{t('columns.usage')}</TableHead>
            <TableHead className="text-end text-xs">{t('columns.avgCitations')}</TableHead>
            <TableHead className="w-[44px]" data-card-image="skip">
              <span className="sr-only">{t('columns.addCompetitor')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.map((row, i) => (
            <TableRow key={row.domain}>
              {/* Global rank — offset by page so rank is continuous across pages */}
              <TableCell className="text-xs text-muted-foreground tabular-nums">
                {start + i + 1}
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-2 min-w-0">
                  <DomainFavicon domain={row.domain} />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{row.domain}</span>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <CategoryBadge category={row.category} />
                      <a
                        href={`https://${row.domain}`}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center text-muted-foreground hover:text-foreground"
                        aria-label={t('openDomain', { domain: row.domain })}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <PlatformsCell models={row.models} />
              </TableCell>
              <TableCell>
                <UsageBar pct={row.usagePct} />
              </TableCell>
              <TableCell className="text-end text-xs tabular-nums">
                {row.avgCitationsPerResult.toFixed(1)}
              </TableCell>
              <TableCell className="text-end" data-card-image="skip">
                {row.category !== 'you' && row.category !== 'competitor' && brandId ? (
                  <AddCompetitorButton brandId={brandId} domain={row.domain} onAdded={onAdded} />
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePager
        page={clampedPage}
        totalPages={totalPages}
        total={rows.length}
        start={start}
        end={end}
        onPage={onPage}
      />
    </div>
  );
});

/**
 * Period-aware empty state for the Domains / URLs tables (#485).
 *
 * hasAnyCitations is fetched once in loadData (via brandHasCitations) and
 * passed down, so both keepMounted panels share a single server call instead
 * of each firing their own (#313 action queue note).
 *
 * Three states:
 *  1. Checking (null) — loadData is still in flight; shows a spinner.
 *  2. Has data outside window — "No citations in the last Xh/d" + "Show all data" button.
 *  3. No data at all — generic filter message (original behaviour).
 *
 * isFiltered / datePreset / onShowAll default to gap-safe values so
 * ByCompetitorView / CompetitorGapsTab can render <EmptyRows /> with no props.
 */
export function EmptyRows({
  isFiltered = false,
  datePreset = 'all',
  onShowAll = () => {},
  hasAnyCitations = null,
  loadFailed = false,
  onRetry = () => {},
}: {
  isFiltered?: boolean;
  datePreset?: CitationsDatePreset;
  onShowAll?: () => void;
  hasAnyCitations?: boolean | null;
  loadFailed?: boolean;
  onRetry?: () => void;
}) {
  const t = useTranslations('citations.page');
  // ── 0. Load failed — never falls through to the endless "Checking…" spinner (#599) ──
  if (loadFailed) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <AlertCircle className="h-8 w-8 text-destructive/60 mb-3" />
        <p className="text-sm font-medium">{t('loadFailedTitle')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('loadFailedBody')}</p>
        <Button variant="outline" size="sm" className="mt-4 gap-2 text-xs" onClick={onRetry}>
          <RotateCw className="h-3.5 w-3.5" />
          {t('retry')}
        </Button>
      </div>
    );
  }

  // ── 1. Checking ──────────────────────────────────────────────────────────────
  if (hasAnyCitations === null) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground/60 mb-3" />
        <p className="text-xs text-muted-foreground">{t('checking')}</p>
      </div>
    );
  }

  // ── 2. Period-aware: data exists outside this window ─────────────────────────
  if (hasAnyCitations && isFiltered) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <FilterIcon className="h-8 w-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm font-medium">{t('noneInPeriod', { period: datePreset })}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('outsideWindow')}</p>
        <Button variant="outline" size="sm" className="mt-4 text-xs" onClick={onShowAll}>
          {t('showAll')}
        </Button>
      </div>
    );
  }

  // ── 3. No data at all — original generic message ──────────────────────────────
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <FilterIcon className="h-8 w-8 text-muted-foreground/40 mb-3" />
      <p className="text-sm font-medium">{t('noMatch')}</p>
      <p className="mt-1 text-xs text-muted-foreground">{t('noMatchBody')}</p>
    </div>
  );
}
