'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import { isSubscriptionInactive } from '@/lib/api-failure';
import {
  GSC_GEN_AI_ACCEPT,
  readGscGenAiUpload,
  type GscGenAiReadError,
} from '@/lib/gsc-gen-ai-import';
import { saveGscGenAiUpload, type TrafficGoogleGenAi } from '@/lib/actions/gsc-gen-ai';
import type { TrafficDateWindow } from '@/lib/actions/traffic';
import { getTrafficGoogleGenAi } from '@/lib/traffic-reads';
import { forgetTrafficReads, fromKeptRead } from '@/lib/traffic-read-cache';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { formatTrafficBucketDate } from './_chart-labels';

/** After this many days an upload is old: the card asks for a newer one. */
const STALE_AFTER_DAYS = 30;

type UploadState =
  | { phase: 'idle' }
  | { phase: 'uploading' }
  | { phase: 'done'; days: number; pages: number; periodStart: string; periodEnd: string }
  | { phase: 'failed'; code: GscGenAiReadError | 'invalid' | 'forbidden' | 'failed' };

/** "3.1%", or "—" without impressions. */
function ctr(clicks: number, impressions: number): string {
  if (impressions <= 0) return '—';
  return `${(Math.round((clicks / impressions) * 1000) / 10).toLocaleString('en-US')}%`;
}

/** The change against the period before, "+12%" or "−8%"; null when there is nothing to compare. */
function change(now: number, before: number | undefined): string | null {
  if (before === undefined || before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct >= 0 ? '+' : '−'}${formatNumber(Math.abs(pct))}%`;
}

/**
 * Google's AI answers on AI Traffic › Google Search (00583): clicks and
 * impressions in AI Overviews and AI Mode, from Search Console's Generative
 * AI report. The Search Console API doesn't return them, so a brand's admin
 * or manager uploads the report's export here; it doesn't need Search Console
 * connected. AI Overviews and AI Mode come as one total, as the report gives
 * them.
 */
export function GoogleGenAiCard({
  brandId,
  dateWindow,
  canUpload,
  imageRange,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  /** Admins and managers upload; others see the numbers. */
  canUpload: boolean;
  /** The picture's dates, when the tab reads others than the page's range. */
  imageRange?: string;
}) {
  const t = useTranslations('traffic.google.genAi');
  const tActions = useTranslations('readOnly.actions');
  const locale = intlLocaleOf(useLocale());
  const { isLocked, openUpgrade } = useUpgradeGate();
  const input = useRef<HTMLInputElement>(null);
  const [reloads, setReloads] = useState(0);
  // When the card opened, for the stale-upload reminder.
  const [openedAt] = useState(() => Date.now());
  const [upload, setUpload] = useState<UploadState>({ phase: 'idle' });
  const key = `${brandId}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}|${reloads}`;
  const [loaded, setLoaded] = useState<{ key: string; result: TrafficGoogleGenAi | null } | null>(
    () =>
      fromKeptRead('googleGenAi', [brandId, dateWindow], (result: TrafficGoogleGenAi) => ({
        key,
        result,
      })),
  );

  useEffect(() => {
    let cancelled = false;
    getTrafficGoogleGenAi(brandId, dateWindow)
      .then((result) => {
        if (!cancelled) setLoaded({ key, result });
      })
      .catch((err) => {
        console.error("Failed to load Google's AI answers:", err);
        if (!cancelled) setLoaded({ key, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  const current = loaded?.key === key ? loaded : null;
  const result = current?.result ?? null;
  const day = (d: string) => formatTrafficBucketDate(d, { locale });

  const pick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUpload({ phase: 'uploading' });
    const uploads = await Promise.all(
      [...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
    );
    // The same file can be picked again after a failure.
    if (input.current) input.current.value = '';
    const read = readGscGenAiUpload(uploads);
    if (!read.ok) {
      setUpload({ phase: 'failed', code: read.code });
      return;
    }
    try {
      const saved = await saveGscGenAiUpload(brandId, { days: read.days, pages: read.pages });
      if (!saved.ok) {
        setUpload({ phase: 'failed', code: saved.error });
        return;
      }
      setUpload({ phase: 'done', ...saved });
      // The kept reads are out of date (traffic-read-cache.ts).
      forgetTrafficReads();
      setReloads((n) => n + 1);
    } catch (err) {
      if (isSubscriptionInactive(err)) {
        setUpload({ phase: 'idle' });
        openUpgrade(tActions('uploadGscGenAi'));
        return;
      }
      console.error("Uploading Search Console's Generative AI report failed:", err);
      setUpload({ phase: 'failed', code: 'failed' });
    }
  };

  const uploading = upload.phase === 'uploading';
  const uploadButton = canUpload ? (
    <>
      <input
        ref={input}
        type="file"
        accept={GSC_GEN_AI_ACCEPT}
        multiple
        hidden
        aria-label={t('upload')}
        onChange={(e) => void pick(e.target.files)}
      />
      <Button
        variant="outline"
        size="sm"
        className="h-7 gap-1.5 text-xs"
        disabled={uploading}
        onClick={() => {
          if (isLocked) openUpgrade(tActions('uploadGscGenAi'));
          else input.current?.click();
        }}
      >
        {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
        {result?.upload ? t('uploadAgain') : t('upload')}
      </Button>
    </>
  ) : null;

  const status =
    upload.phase === 'uploading' ? (
      <p className="text-muted-foreground">{t('uploading')}</p>
    ) : upload.phase === 'done' ? (
      <p>
        {t('uploaded', {
          days: upload.days,
          pages: upload.pages,
          from: day(upload.periodStart),
          to: day(upload.periodEnd),
        })}
      </p>
    ) : upload.phase === 'failed' ? (
      <p className="text-destructive">{t(`errors.${upload.code}`)}</p>
    ) : null;

  const steps = (
    <ol className="list-decimal space-y-1 ps-5 text-xs text-muted-foreground">
      <li>{t('steps.open')}</li>
      <li>{t('steps.export')}</li>
      <li>{canUpload ? t('steps.upload') : t('steps.askManager')}</li>
    </ol>
  );

  const stale =
    result?.upload &&
    openedAt - Date.parse(result.upload.importedAt) > STALE_AFTER_DAYS * 86_400_000;
  const until = dateWindow.dateTo?.slice(0, 10);
  const endsEarly = Boolean(result?.lastDay && until && result.lastDay < until);

  const body = !current ? (
    <div className="space-y-2 px-6 py-4">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-4 w-48" />
    </div>
  ) : !result ? (
    <p className="px-6 py-4 text-sm text-muted-foreground">{t('failed')}</p>
  ) : !result.upload ? (
    <div className="space-y-3 px-6 py-4">
      <p className="text-sm">{t('empty')}</p>
      {steps}
    </div>
  ) : (
    <>
      {result.days.length === 0 ? (
        <p className="px-6 py-4 text-sm text-muted-foreground">
          {t('noDaysInRange', {
            from: day(result.firstDay ?? result.upload.periodStart),
            to: day(result.lastDay ?? result.upload.periodEnd),
          })}
        </p>
      ) : (
        <div data-guide="gen-ai-figures" className="grid grid-cols-3 gap-4 px-6 pb-4 pt-1">
          {(
            [
              [
                'clicks',
                formatNumber(result.totals.clicks),
                change(result.totals.clicks, result.prev?.clicks),
              ],
              [
                'impressions',
                formatNumber(result.totals.impressions),
                change(result.totals.impressions, result.prev?.impressions),
              ],
              ['ctr', ctr(result.totals.clicks, result.totals.impressions), null],
            ] as const
          ).map(([label, value, delta]) => (
            <div key={label}>
              <p className="text-xs text-muted-foreground">{t(`stats.${label}`)}</p>
              <p className="text-2xl font-semibold tabular-nums">{value}</p>
              {delta && (
                <p className="text-xs text-muted-foreground" title={t('vsBefore')}>
                  {t('change', { change: delta })}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {result.pages.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-6">
                {t('pages.title', {
                  from: day(result.upload.periodStart),
                  to: day(result.upload.periodEnd),
                })}
              </TableHead>
              <TableHead className="text-end">{t('stats.clicks')}</TableHead>
              <TableHead className="pe-6 text-end">{t('stats.impressions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.pages.map((row) => (
              <TableRow key={row.page} className="hover:bg-muted/50">
                <TableCell className="ps-6 max-w-[220px] xl:max-w-[420px]">
                  <span
                    className="font-mono text-xs text-muted-foreground line-clamp-1"
                    title={row.page}
                  >
                    {row.page.replace(/^https?:\/\/(www\.)?/, '')}
                  </span>
                </TableCell>
                <TableCell className="text-end text-sm tabular-nums">
                  {formatNumber(row.clicks)}
                </TableCell>
                <TableCell className="pe-6 text-end text-sm tabular-nums">
                  {formatNumber(row.impressions)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="px-6 py-3 text-xs text-muted-foreground">
        {t('legend', { date: day(result.upload.importedAt) })}
        {endsEarly && result.lastDay && ` ${t('until', { day: day(result.lastDay) })}`}
      </p>
      {stale && (
        <p className="mx-6 mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          {t('stale', { days: STALE_AFTER_DAYS })}
        </p>
      )}
    </>
  );

  return (
    <Card
      data-guide="google-ai-answers"
      className={cn(!current && 'opacity-80')}
      aria-busy={!current}
    >
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <CardTitle className="flex items-center gap-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5 text-muted-foreground" />
              {t('title')}
            </CardTitle>
            <span className="text-xs text-muted-foreground">{t('subtitle')}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {uploadButton}
            {result && result.days.length > 0 && (
              <CardImage card="google-ai-answers" range={imageRange} />
            )}
          </div>
        </div>
        {status && (
          <div role="status" aria-live="polite" className="min-w-0 break-words pt-1 text-xs">
            {status}
          </div>
        )}
      </CardHeader>
      <CardContent className="p-0">{body}</CardContent>
    </Card>
  );
}
