'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, Loader2 } from 'lucide-react';
import type {
  CitationDecayDetail,
  CitationDecayPage,
  CitationsFilters,
} from '@/lib/actions/citations';
import { getCitationDecayDetail } from '@/lib/visibility-reads';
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
import {
  dayLabel,
  daysAgo,
  DecayBars,
  OwnerBadge,
  pageLabel,
  picked,
  StatusBadge,
} from './_decay-tab';

export const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

export function Stat({
  value,
  label,
  tone,
}: {
  value: string;
  label: string;
  tone?: 'down' | 'up';
}) {
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2">
      <p
        className={
          tone === 'down'
            ? 'text-base font-semibold text-red-700 tabular-nums dark:text-red-400'
            : tone === 'up'
              ? 'text-base font-semibold text-emerald-700 tabular-nums dark:text-emerald-400'
              : 'text-base font-semibold tabular-nums'
        }
      >
        {value}
      </p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

/**
 * Decay's page drawer (#3648): the page's peak, last citation and decline,
 * its daily citations over the last 30 days, and where it stopped: each
 * prompt and platform whose answers cited it, the last day they did, and the
 * pages they cite there now. Read when it opens (citation_url_decay_detail).
 */
export function DecayDrawer({
  brandId,
  filters,
  page,
  onClose,
}: {
  brandId: string;
  /** The filters the list was read with. */
  filters: CitationsFilters;
  /** The page opened, or null when closed. */
  page: CitationDecayPage | null;
  onClose: () => void;
}) {
  const t = useTranslations('citations.decay');
  const { cache } = useBrandVisibilityShell();
  const key = page ? readKey('citationDecayDetail', brandId, page.url, picked(filters)) : '';

  const [read, setRead] = useState<{
    key: string;
    detail: CitationDecayDetail | null;
    failed: boolean;
  }>({ key: '', detail: null, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!page || !brandId) return;
    let cancelled = false;
    const kept = cache.get<CitationDecayDetail>(key) ?? null;
    setRead({ key, detail: kept, failed: false });
    getCitationDecayDetail(brandId, page.url, filters, page.urlIds)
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
    // filters and page are read through key, which changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, key, attempt, cache]);

  const detail = read.key === key ? read.detail : null;
  const failed = read.key === key && read.failed;
  const dailyDays = page?.daily.length ?? 0;

  return (
    <Sheet open={page !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        aria-label={t('drawer.label')}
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
                      card="citation-decay-page"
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
                  <Stat
                    value={dayLabel(page.peakDay)}
                    label={t('drawer.peak', { count: page.peakCitations })}
                  />
                  <Stat
                    value={dayLabel(page.lastCited)}
                    label={t('drawer.lastCited', { count: daysAgo(page.lastCited) })}
                  />
                  <Stat
                    tone="down"
                    value={`−${formatNumber(Math.round(page.decline * 100))}%`}
                    label={t(
                      page.status === 'stopped' ? 'drawer.declineIn' : 'drawer.declineOver',
                      {
                        count: page.days,
                      },
                    )}
                  />
                </div>
              </SheetHeader>

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                <section aria-label={t('columns.daily')} className="space-y-1">
                  <DecayBars
                    daily={page.daily}
                    peakIndex={page.peakIndex}
                    height={56}
                    className="w-full justify-between [&>i]:flex-1"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t('drawer.chart', { days: dailyDays })}
                  </p>
                </section>

                <section className="space-y-2" data-decay-where>
                  <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                    {t('drawer.whereTitle')}
                    {detail && detail.pairs.length > 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {t('drawer.whereSummary', {
                          prompts: detail.prompts,
                          platforms: detail.platforms,
                          still: detail.stillCited,
                        })}
                      </span>
                    )}
                  </h3>
                  {failed ? (
                    <ReadError
                      compact
                      className="border-0 shadow-none"
                      title={t('drawer.readError')}
                      onRetry={() => setAttempt((n) => n + 1)}
                    />
                  ) : !detail ? (
                    <div className="flex items-center justify-center py-10" role="status">
                      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
                    </div>
                  ) : detail.pairs.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      {t('drawer.whereEmpty')}
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">{t('drawer.columns.prompt')}</TableHead>
                          <TableHead className="text-xs">{t('drawer.columns.platform')}</TableHead>
                          <TableHead className="text-xs">{t('drawer.columns.lastCited')}</TableHead>
                          <TableHead className="text-end text-xs">
                            {t('drawer.columns.beforeNow')}
                          </TableHead>
                          <TableHead className="text-xs">{t('drawer.columns.instead')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detail.pairs.map((pair) => {
                          const provider = resolveAIProvider(pair.model);
                          const platform = getAIProviderDisplayName(provider);
                          return (
                            <TableRow key={`${pair.promptId}|${pair.model}`}>
                              <TableCell className="max-w-[200px] text-xs whitespace-normal">
                                {pair.promptText}
                              </TableCell>
                              <TableCell>
                                <span title={platform} className="inline-flex">
                                  <AIProviderAvatar plain provider={provider} className="h-4 w-4" />
                                  <span className="sr-only">{platform}</span>
                                </span>
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap">
                                {dayLabel(pair.lastCited)}
                              </TableCell>
                              <TableCell className="text-end text-xs whitespace-nowrap tabular-nums">
                                {pair.before} → {pair.now}
                              </TableCell>
                              <TableCell className="max-w-[220px] text-xs">
                                {pair.now > 0 ? (
                                  <span className="text-muted-foreground">
                                    {t('drawer.stillCited')}
                                  </span>
                                ) : pair.instead.length === 0 ? (
                                  <span className="text-muted-foreground">
                                    {t('drawer.noneCited')}
                                  </span>
                                ) : (
                                  <div className="flex min-w-0 flex-col gap-0.5">
                                    <a
                                      href={pair.instead[0].url}
                                      target="_blank"
                                      rel="noreferrer noopener"
                                      className="truncate hover:underline"
                                      title={pair.instead[0].url}
                                    >
                                      {bare(pair.instead[0].url)}
                                    </a>
                                    <span>
                                      <OwnerBadge
                                        owner={pair.instead[0].owner}
                                        competitor={pair.instead[0].competitor}
                                      />
                                    </span>
                                  </div>
                                )}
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
                {t('openPage')}
              </a>
              <SheetClose render={<Button variant="ghost" size="sm" />}>
                {t('drawer.close')}
              </SheetClose>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
