'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, Loader2 } from 'lucide-react';
import type {
  CitationRiseDetail,
  CitationRisePage,
  CitationsFilters,
} from '@/lib/actions/citations';
import { getCitationRiseDetail } from '@/lib/visibility-reads';
import { readKey } from '@/components/brand-visibility/read-cache';
import { useBrandVisibilityShell } from '@/components/brand-visibility/shell-context';
import { CardImage } from '@/components/card-image';
import { ReadError } from '@/components/brand-visibility/read-error';
import {
  AIProviderAvatar,
  getAIProviderDisplayName,
  resolveAIProvider,
} from '@/components/ai-provider-avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { bare, Stat } from './_decay-drawer';
import { DecayBars, OwnerBadge, pageLabel, picked, StatusBadge } from './_decay-tab';
import { useGrowth } from './_rise-tab';

export interface OpenRisePage {
  page: CitationRisePage;
  /** The two weeks the list compared. */
  weeks: { prevFrom: string; nowFrom: string };
}

/**
 * A rising page's drawer: its two weeks, its daily citations over the last 30
 * days and where it rose: its citations per prompt and platform before and
 * now, the most gained first. Read when it opens (citation_url_rise_detail).
 */
export function RiseDrawer({
  brandId,
  filters,
  open,
  onClose,
}: {
  brandId: string;
  /** The filters the list was read with. */
  filters: CitationsFilters;
  open: OpenRisePage | null;
  onClose: () => void;
}) {
  const t = useTranslations('citations.change');
  const tDecay = useTranslations('citations.decay');
  const growth = useGrowth();
  const { cache } = useBrandVisibilityShell();
  const page = open?.page ?? null;
  const key = page ? readKey('citationRiseDetail', brandId, page.url, picked(filters)) : '';

  const [read, setRead] = useState<{
    key: string;
    detail: CitationRiseDetail | null;
    failed: boolean;
  }>({ key: '', detail: null, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || !brandId) return;
    let cancelled = false;
    const kept = cache.get<CitationRiseDetail>(key);
    getCitationRiseDetail(brandId, open.page.urlIds, open.weeks, filters)
      .then((res) => {
        cache.set(key, res);
        if (!cancelled) setRead({ key, detail: res, failed: false });
      })
      .catch(() => {
        if (!cancelled && !kept) setRead({ key, detail: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // filters and the page are read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  // Until the read is back, the details kept from before.
  const detail = read.key === key ? read.detail : (cache.get<CitationRiseDetail>(key) ?? null);
  const failed = read.key === key && read.failed;

  return (
    <Sheet open={page !== null} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <SheetContent
        aria-label={tDecay('drawer.label')}
        className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
      >
        {page && (
          <>
            <div data-card="" className="flex min-h-0 flex-1 flex-col">
              <SheetHeader className="gap-2 border-b px-5 py-4 pe-12">
                <div className="flex items-start justify-between gap-2">
                  <SheetDescription className="flex flex-wrap items-center gap-1.5 text-foreground">
                    <OwnerBadge owner={page.owner} competitor={page.competitor} />
                    <StatusBadge status={page.status} />
                  </SheetDescription>
                  {/* Its days are its own: the last 30, whatever the page's range. */}
                  {detail && (
                    <CardImage
                      card="citation-rise-page"
                      title={page.title || pageLabel(page.url)}
                      range=""
                    />
                  )}
                </div>
                <SheetTitle className="text-base leading-snug break-words" data-card-image="skip">
                  {page.title || pageLabel(page.url)}
                </SheetTitle>
                <a
                  href={page.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span className="truncate">{bare(page.url)}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                </a>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <Stat value={formatNumber(page.now)} label={t('columns.now')} />
                  <Stat value={formatNumber(page.prev)} label={t('columns.prev')} />
                  <Stat
                    tone="up"
                    value={`+${formatNumber(page.now - page.prev)}`}
                    label={growth(page)}
                  />
                </div>
              </SheetHeader>

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                <section aria-label={tDecay('columns.daily')} className="space-y-1">
                  <DecayBars
                    daily={page.daily}
                    risingFrom={page.nowIndex}
                    height={56}
                    className="w-full justify-between [&>i]:flex-1"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t('drawer.chart', { days: page.daily.length })}
                  </p>
                </section>

                <section className="space-y-2" data-rise-where>
                  <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                    {t('drawer.whereTitle')}
                    {detail && detail.pairs.length > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {t('drawer.whereSummary', {
                          prompts: detail.prompts,
                          platforms: detail.platforms,
                        })}
                      </span>
                    )}
                  </h3>
                  {failed ? (
                    <ReadError
                      compact
                      className="border-0 shadow-none"
                      title={t('drawer.readError')}
                      onRetry={() => {
                        setRead({ key: '', detail: null, failed: false });
                        setAttempt((n) => n + 1);
                      }}
                    />
                  ) : !detail ? (
                    <div className="flex items-center justify-center py-10" role="status">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
                    </div>
                  ) : detail.pairs.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      {tDecay('drawer.whereEmpty')}
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">
                            {tDecay('drawer.columns.prompt')}
                          </TableHead>
                          <TableHead className="text-xs">
                            {tDecay('drawer.columns.platform')}
                          </TableHead>
                          <TableHead className="text-end text-xs">
                            {tDecay('drawer.columns.beforeNow')}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.pairs.map((pair) => {
                          const provider = resolveAIProvider(pair.model);
                          const platform = getAIProviderDisplayName(provider);
                          return (
                            <TableRow key={`${pair.promptId}|${pair.model}`}>
                              <TableCell className="text-xs whitespace-normal">
                                {pair.promptText}
                              </TableCell>
                              <TableCell>
                                <span title={platform} className="inline-flex">
                                  <AIProviderAvatar plain provider={provider} className="h-4 w-4" />
                                  <span className="sr-only">{platform}</span>
                                </span>
                              </TableCell>
                              <TableCell className="text-end text-xs whitespace-nowrap tabular-nums">
                                {pair.prev} → {pair.now}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </section>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
              <a
                href={page.url}
                target="_blank"
                rel="noreferrer noopener"
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1.5')}
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {tDecay('openPage')}
              </a>
              <SheetClose render={<Button variant="ghost" size="sm" />}>
                {tDecay('drawer.close')}
              </SheetClose>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
