'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowDown, ExternalLink, Search, Sparkles } from 'lucide-react';
import type { CitationGoogleVsAi, CitationsFilters } from '@/lib/actions/citations';
import type { GoogleVsAiLabel, GoogleVsAiPage } from '@/lib/citations/google-vs-ai';
import { compareGoogleVsAi } from '@/lib/citations/google-vs-ai';
import { getCitationGoogleVsAi } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { ReadError } from '@/components/brand-visibility/read-error';
import { InfoTip } from '@/components/settings/info-tip';
import { TablePager, usePagination } from '@/components/table-pager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { DialogPreset } from '@/components/content/new-content-dialog';
import { Link } from '@/i18n/navigation';
import { siteTypeOf } from '@/lib/content/page-types';
import { formatNumber } from '@/lib/format';
import { RowsLoading } from '@/components/ui/rows-loading';
import { GOLD_SELECTED } from '@/components/ui/selected';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { dayLabel, pageLabel, picked } from './_decay-tab';

const NewContentDialog = dynamic(
  () => import('@/components/content/new-content-dialog').then((m) => m.NewContentDialog),
  { ssr: false },
);

/** Which pages the list shows. */
export type GoogleVsAiView = 'all' | Exclude<GoogleVsAiLabel, 'neither'>;
const VIEWS: GoogleVsAiView[] = ['all', 'googleOnly', 'aiOnly', 'both'];

/** The list's order: the default (Google only first), or by one column. */
type Sort = 'default' | 'clicks' | 'citations';

/** Where Search Console is connected. */
export const SEARCH_CONSOLE_SETTINGS = '/dashboard/settings/integrations#google-search-console';

/** The pages a view lists, in the order picked. */
export function viewPages(
  pages: readonly GoogleVsAiPage[],
  view: GoogleVsAiView,
  sort: Sort = 'default',
): GoogleVsAiPage[] {
  const shown = pages.filter((p) => view === 'all' || p.label === view);
  if (sort === 'clicks') {
    return shown.sort(
      (a, b) => (b.google?.clicks ?? -1) - (a.google?.clicks ?? -1) || compareGoogleVsAi(a, b),
    );
  }
  if (sort === 'citations') {
    return shown.sort((a, b) => b.ai.citations - a.ai.citations || compareGoogleVsAi(a, b));
  }
  return shown.sort(compareGoogleVsAi);
}

export function LabelBadge({ label }: { label: GoogleVsAiLabel }) {
  const t = useTranslations('citations.googleVsAi');
  if (label === 'neither') return null;
  return (
    <Badge
      variant="outline"
      className={cn(
        'whitespace-nowrap text-[10px]',
        label === 'googleOnly'
          ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
          : label === 'aiOnly'
            ? 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300'
            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
      )}
    >
      {t(`label.${label}`)}
    </Badge>
  );
}

/**
 * Citations › Google vs AI (#3481): each of the brand's pages with its Google
 * position and clicks from Search Console beside its citations in tracked AI
 * answers over the same 28 days, labelled Strong on both, Google only or AI
 * only; Google only first, the pages to improve first. Read when the tab is
 * opened and kept under its filters; the rule is lib/citations/google-vs-ai.ts.
 */
export function GoogleVsAiTab({
  brandId,
  filters,
  onLoaded,
}: {
  brandId: string;
  /** The tab's filters, as the other tabs read them; the date range doesn't apply. */
  filters: CitationsFilters;
  /** The list read, for the page's CSV and Google Sheets export. */
  onLoaded?: (read: CitationGoogleVsAi | null) => void;
}) {
  const t = useTranslations('citations.googleVsAi');
  const tPage = useTranslations('citations.page');
  const tLoading = useTranslations('brandVisibility');
  const format = useFormatter();
  const { cache } = useBrandVisibilityShell();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId) ?? null);
  // The date range doesn't apply: the window is Search Console's last 28 days.
  const readFilters = { ...picked(filters), datePreset: '30d' as const };
  const key = readKey('citationGoogleVsAi', brandId, readFilters);

  const [read, setRead] = useState<{
    key: string;
    data: CitationGoogleVsAi | null;
    failed: boolean;
  }>(() => ({ key, data: cache.get<CitationGoogleVsAi>(key) ?? null, failed: false }));
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<GoogleVsAiView>('all');
  const [sort, setSort] = useState<Sort>('default');
  const [optimizing, setOptimizing] = useState<DialogPreset | null>(null);

  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    const kept = cache.get<CitationGoogleVsAi>(key) ?? null;
    setRead({ key, data: kept, failed: false });
    getCitationGoogleVsAi(brandId, readFilters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setRead({ key, data: res, failed: false });
      })
      .catch(() => {
        // Said as a failed read, with Retry; a list kept from before stays.
        if (!cancelled && !kept) setRead({ key, data: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // readFilters is read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  const data = read.key === key ? read.data : null;
  useEffect(() => {
    onLoaded?.(data);
  }, [data, onLoaded]);

  const pages = viewPages(data?.pages ?? [], view, sort);
  const pager = usePagination(pages.length, `${key}|${view}|${sort}`);

  if (read.key === key && read.failed) {
    return (
      <ReadError
        compact
        className="border-0 shadow-none"
        title={t('readError')}
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  if (!data) {
    return <RowsLoading label={tLoading('loading')} toolbar />;
  }

  const empty = (title: string, body: string, action?: React.ReactNode) => (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <Search className="mb-3 h-8 w-8 text-muted-foreground/40" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );

  if (data.status === 'notConnected') {
    return empty(
      t('notConnected'),
      t('notConnectedBody'),
      <Link
        href={SEARCH_CONSOLE_SETTINGS}
        data-guide="google-connect"
        className={buttonVariants({ size: 'sm' })}
      >
        {t('connect')}
      </Link>,
    );
  }
  if (data.status === 'notSynced') return empty(t('notSynced'), t('notSyncedBody'));

  const { totals } = data;
  const viewButton = (value: GoogleVsAiView) => (
    <button
      key={value}
      type="button"
      onClick={() => setView(value)}
      aria-pressed={view === value}
      data-guide={value === 'googleOnly' ? 'google-only' : undefined}
      className={cn(
        'whitespace-nowrap rounded px-2.5 py-1 transition-colors',
        view === value ? GOLD_SELECTED : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {t(value === 'all' ? 'filter.all' : `label.${value}`)}
    </button>
  );
  const sortHead = (column: Exclude<Sort, 'default'>, label: string, sub: string) => (
    <button
      type="button"
      onClick={() => setSort((s) => (s === column ? 'default' : column))}
      aria-pressed={sort === column}
      className={cn(
        'inline-flex flex-col items-start text-start',
        sort === column ? 'text-foreground' : 'hover:text-foreground',
      )}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sort === column && <ArrowDown className="h-3 w-3" aria-hidden />}
      </span>
      <span className="text-[10px] font-normal text-muted-foreground">{sub}</span>
    </button>
  );

  return (
    <div className="space-y-3">
      {data.status === 'ok' && totals.googleOnly > 0 && (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
          <Sparkles
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300"
            aria-hidden
          />
          <p className="min-w-0 flex-[1_1_16rem]">
            {t.rich('lead', {
              pages: totals.googleOnly,
              clicks: totals.googleOnlyClicks,
              b: (chunks) => <b className="font-semibold">{chunks}</b>,
            })}
          </p>
          {view !== 'googleOnly' && (
            <button
              type="button"
              onClick={() => setView('googleOnly')}
              className="ms-auto whitespace-nowrap font-medium text-amber-800 hover:underline dark:text-amber-300"
            >
              {t('showThem')}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap gap-0.5 rounded-md border p-0.5 text-xs"
          role="group"
          aria-label={t('tab')}
        >
          {VIEWS.map(viewButton)}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {data.status === 'ok' && totals.pages > 0
            ? t('summary', {
                pages: totals.pages,
                googleOnly: totals.googleOnly,
                aiOnly: totals.aiOnly,
                both: totals.both,
              })
            : t('summaryNone')}
          <InfoTip
            label={tPage('howItWorks')}
            text={
              totals.neither > 0
                ? `${t('method')} ${t('weakOnBoth', { count: totals.neither })}`
                : t('method')
            }
          />
        </p>
      </div>
      {data.window && (
        <p className="text-xs text-muted-foreground" data-card-image="skip">
          {t('window', { from: dayLabel(data.window.dayFrom), to: dayLabel(data.window.dayTo) })}
        </p>
      )}

      {data.status === 'promptFilter' ? (
        empty(t('promptFilter'), t('promptFilterBody'))
      ) : totals.pages === 0 ? (
        empty(t('empty'), t('emptyBody'))
      ) : pages.length === 0 ? (
        empty(t('emptyView'), t('emptyViewBody'))
      ) : (
        <>
          <Table scrollHint>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{t('columns.page')}</TableHead>
                <TableHead className="py-1.5 text-xs">
                  {sortHead('clicks', t('columns.google'), t('columns.googleSub'))}
                </TableHead>
                <TableHead className="py-1.5 text-xs">
                  {sortHead('citations', t('columns.ai'), t('columns.aiSub'))}
                </TableHead>
                <TableHead className="text-xs">{t('columns.status')}</TableHead>
                <TableHead className="w-px" data-card-image="skip">
                  <span className="sr-only">{t('columns.action')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pages.slice(pager.start, pager.end).map((page) => (
                <TableRow key={page.key} data-google-vs-ai-page={page.key}>
                  <TableCell className="whitespace-normal">
                    <div className="flex min-w-[10rem] max-w-[340px] flex-col">
                      <span className="text-sm font-medium" title={page.url}>
                        {page.title || pageLabel(page.url)}
                      </span>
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
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs tabular-nums">
                    {page.google && page.google.position !== null ? (
                      <>
                        <span className="text-sm font-semibold">
                          {format.number(page.google.position, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {t('clicks', { count: page.google.clicks })}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">{t('notInSearchConsole')}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">
                    {page.ai.citations > 0 ? (
                      <>
                        <span className="text-sm font-semibold">
                          {formatNumber(page.ai.citations)}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {t('answers', {
                            answers: page.ai.answers,
                            platforms: page.ai.platforms,
                          })}
                        </span>
                      </>
                    ) : (
                      <span className="whitespace-nowrap text-muted-foreground">
                        {t('notCited')}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <LabelBadge label={page.label} />
                  </TableCell>
                  <TableCell className="text-end" data-card-image="skip">
                    {page.label === 'googleOnly' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7"
                        onClick={() => setOptimizing({ kind: 'page', url: page.url })}
                      >
                        {t('optimize')}
                      </Button>
                    )}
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

      {optimizing && (
        <NewContentDialog
          open
          onOpenChange={(open) => !open && setOptimizing(null)}
          brandId={brandId}
          siteType={siteTypeOf(brand ?? {})}
          preset={optimizing}
        />
      )}
    </div>
  );
}
