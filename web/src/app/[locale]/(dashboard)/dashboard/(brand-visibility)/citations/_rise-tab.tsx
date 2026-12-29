'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { TrendingUp } from 'lucide-react';
import type { CitationRise, CitationRisePage, CitationsFilters } from '@/lib/actions/citations';
import { getCitationRise } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager, usePagination } from '@/components/table-pager';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { numberFormat } from '@/lib/number-format';
import { RowsLoading } from '@/components/ui/rows-loading';
import {
  ChangeToolbar,
  CitedPage,
  DecayBars,
  picked,
  StatusBadge,
  type DecayOwnerFilter,
} from './_decay-tab';

/** How a page grew, under what it gained: "3.3×", or that the week before had none. */
export function useGrowth() {
  const t = useTranslations('citations.change');
  const f = numberFormat(useLocale());
  return (page: Pick<CitationRisePage, 'status' | 'now' | 'prev'>) =>
    page.prev > 0
      ? t('times', { times: f.number(page.now / page.prev, 1) })
      : t(page.status === 'new' ? 'firstTime' : 'fromNone');
}

/**
 * Citations › Change › Rising: the pages cited at least twice as much in the
 * latest 7 tracking days as in the 7 before, the brand's own and everyone
 * else's. Read when it is opened and kept under its filters; the rule is
 * lib/citations/rise.ts.
 */
export function RiseTab({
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
  onLoaded?: (rise: CitationRise | null) => void;
  /** Opens a page's details, with the two weeks the list compared. */
  onOpenPage: (page: CitationRisePage, weeks: NonNullable<CitationRise['weeks']>) => void;
}) {
  const t = useTranslations('citations.change');
  const tDecay = useTranslations('citations.decay');
  const tPage = useTranslations('citations.page');
  const tLoading = useTranslations('brandVisibility');
  const growth = useGrowth();
  const { cache } = useBrandVisibilityShell();
  const key = readKey('citationRise', brandId, picked(filters));

  const [read, setRead] = useState<{ key: string; rise: CitationRise | null; failed: boolean }>({
    key: '',
    rise: null,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    const kept = cache.get<CitationRise>(key);
    getCitationRise(brandId, filters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setRead({ key, rise: res, failed: false });
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setRead({ key, rise: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // filters is read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  // Until the read is back, the list kept from before.
  const rise = read.key === key ? read.rise : (cache.get<CitationRise>(key) ?? null);
  useEffect(() => {
    onLoaded?.(rise);
  }, [rise, onLoaded]);

  const pages = (rise?.pages ?? []).filter((p) => owner === 'all' || p.owner === owner);
  const pager = usePagination(pages.length, `${key}|${owner}`);

  if (read.key === key && read.failed) {
    return (
      <div className="space-y-3">
        <ChangeToolbar views={views} owner={owner} onOwner={onOwner} />
        <ReadError
          compact
          className="border-0 shadow-none"
          title={t('readError')}
          onRetry={() => {
            setRead({ key: '', rise: null, failed: false });
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }
  if (!rise) {
    return (
      <div className="space-y-3">
        <ChangeToolbar views={views} owner={owner} onOwner={onOwner} />
        <RowsLoading label={tLoading('loading')} />
      </div>
    );
  }

  const empty = (title: string, body: string) => (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <TrendingUp className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{body}</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <ChangeToolbar views={views} owner={owner} onOwner={onOwner}>
        {rise.totals.pages > 0
          ? t('summary', { pages: rise.totals.pages, yours: rise.totals.yours })
          : t('summaryNone')}
        <InfoTip label={tPage('howItWorks')} text={t('method')} />
      </ChangeToolbar>

      {rise.status === 'promptFilter' ? (
        empty(tDecay('promptFilter'), t('promptFilterBody'))
      ) : rise.status === 'notEnoughDays' ? (
        empty(tDecay('notEnoughDays'), tDecay('notEnoughDaysBody'))
      ) : pages.length === 0 ? (
        empty(t('empty'), t('emptyBody'))
      ) : (
        <>
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{tDecay('columns.page')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.now')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.prev')}</TableHead>
                <TableHead className="text-xs">{tDecay('columns.daily')}</TableHead>
                <TableHead className="text-end text-xs">{t('columns.gained')}</TableHead>
                <TableHead className="text-xs">{tDecay('columns.status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pages.slice(pager.start, pager.end).map((page) => (
                <TableRow
                  key={page.url}
                  data-rise-page={page.url}
                  className="cursor-pointer"
                  onClick={() => rise.weeks && onOpenPage(page, rise.weeks)}
                >
                  <TableCell>
                    <CitedPage page={page} />
                  </TableCell>
                  <TableCell className="text-end text-sm font-medium tabular-nums">
                    {formatNumber(page.now)}
                  </TableCell>
                  <TableCell className="text-end text-xs text-muted-foreground tabular-nums">
                    {formatNumber(page.prev)}
                  </TableCell>
                  <TableCell>
                    <DecayBars daily={page.daily} risingFrom={page.nowIndex} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-end text-xs tabular-nums">
                    <span dir="ltr" className="text-emerald-700 dark:text-emerald-400">
                      +{formatNumber(page.now - page.prev)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">{growth(page)}</span>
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
