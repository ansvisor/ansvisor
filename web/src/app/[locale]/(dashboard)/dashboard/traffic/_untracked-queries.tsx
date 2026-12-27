'use client';

import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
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
import { getLocationQuota } from '@/lib/actions/prompt';
import { trackPagePrompts } from '@/lib/actions/prompt-suggestions';
import { type TrafficDateWindow, type TrafficUntrackedQueries } from '@/lib/actions/traffic';
import { formatTrafficBucketDate } from './_chart-labels';
import { getUntrackedGoogleQueries } from '@/lib/traffic-reads';
import { forgetTrafficReads, fromKeptRead } from '@/lib/traffic-read-cache';
import { useRangeReady } from './_range-ready';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { isNoTopics } from '@/lib/topics-required';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { PromptRoomLine, roomLeftOf } from '@/components/prompts/prompt-room';

/**
 * Untracked Google searches (AT-009, spec §3.6), beside "Is AI
 * taking Google clicks?" in the Google Search Console section: the top
 * Search Console queries by clicks that no tracked prompt covers. Track adds
 * a search as a prompt; Track these N adds the listed ones, when there are two
 * or more. Searches that are only the brand's own name aren't listed. Each uses one of
 * the plan's prompt locations, and past what's left the rest wait for a spot
 * (PROMPT-012): the button says so first (UX-01). A tracked query leaves the list.
 */
export function UntrackedQueriesCard({
  brandId,
  dateWindow,
  canTrack,
  onTracked,
  actions,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  /** Admins and managers add prompts; others see the list. */
  canTrack: boolean;
  /** Queries became prompts: other counts on the page read again. */
  onTracked?: () => void;
  /** The card's Excel / CSV buttons (AT-015). */
  actions?: ReactNode;
}) {
  const t = useTranslations('traffic.google.untracked');
  const locale = intlLocaleOf(useLocale());
  // A read-only workspace (plan not active): Track and Track all open the
  // upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tRoom = useTranslations('prompts.room');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();
  // A brand with no topic yet: Track asks for one first.
  const topicFirst = useTopicFirstDialog();
  // Tracking reads the list again: the tracked queries leave it.
  const [reloads, setReloads] = useState(0);
  const key = `${brandId}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}|${reloads}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    result: TrafficUntrackedQueries | null;
  } | null>(() =>
    fromKeptRead('untrackedQueries', [brandId, dateWindow], (result: TrafficUntrackedQueries) => ({
      key,
      result,
    })),
  );
  // The prompt locations left don't depend on the range: read again only
  // after a Track.
  const quotaKey = `${brandId}|${reloads}`;
  const [quota, setQuota] = useState<{ key: string; left: number | null } | null>(null);
  const [tracking, setTracking] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    getUntrackedGoogleQueries(brandId, dateWindow)
      .catch((err) => {
        // Best effort: the rest of the page doesn't depend on this card.
        console.error('Failed to load the untracked Google queries:', err);
        return null;
      })
      .then((result) => {
        if (!cancelled) setLoaded({ key, result });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key, reloads]);

  useEffect(() => {
    let cancelled = false;
    getLocationQuota(brandId)
      .catch(() => null)
      .then((q) => {
        if (!cancelled) setQuota({ key: quotaKey, left: roomLeftOf(q) });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, quotaKey]);

  useRangeReady('untrackedQueries', loaded?.key === key && quota?.key === quotaKey);
  const current = loaded?.key === key && quota?.key === quotaKey ? loaded : null;
  const result = current?.result ?? null;
  const left = current ? (quota?.left ?? null) : null;
  const busy = tracking.size > 0;
  // No free prompt location doesn't stop Track; the prompts wait for a spot.
  const showWaiting = useWaitingForSpotToast();

  const { askPlatforms } = usePlatformConfirm();
  const track = guard(
    async (queries: string[]) => {
      // The platforms first (owner, 2026-12-23): nothing starts until picked.
      const engines = await askPlatforms(queries.length);
      if (!engines) return;
      setTracking(new Set(queries));
      const outcome = await trackPagePrompts(
        brandId,
        null,
        queries.map((text) => ({ text, topic: '' })),
        engines,
        'gsc',
      ).catch((err: unknown) => ({
        promptIds: [] as string[],
        error: caughtError(err, t('trackFailed')),
        code: undefined,
      }));
      setTracking(new Set());
      const tracked = outcome.promptIds.length;
      const waiting = ('waitingIds' in outcome && outcome.waitingIds?.length) || 0;
      if (tracked > 0 && !showWaiting('untracked_queries', tracked - waiting, waiting)) {
        toast.success(t('tracked', { count: tracked }));
      }
      if (isNoTopics(outcome)) {
        topicFirst.show();
      } else if (outcome.error) {
        toast.error(
          outcome.code === 'plan_limit'
            ? t('planLimit', { count: queries.length - tracked })
            : serverError(outcome, outcome.error),
        );
      }
      if (tracked > 0) {
        // The page's kept reads are out of date (traffic-read-cache.ts).
        forgetTrafficReads();
        setReloads((n) => n + 1);
        onTracked?.();
      }
    },
    { action: tActions('trackPrompts') },
  );

  // Why Track is off; DisabledReason shows it, as a disabled button gets no hover.
  const trackReason = !canTrack ? t('trackNotAllowed') : undefined;
  // A full plan: said before the click that a Track saves it waiting.
  const trackHint = canTrack && left === 0 ? tRoom('savedWaiting') : undefined;
  const trackable = canTrack && !busy;
  const allCount = result ? result.rows.length : 0;
  // One row has its own Track; the button is for tracking several at once.
  const bulk = allCount > 1;
  const listed = result && !result.capped && result.count <= allCount;

  const message = (text: string) => (
    <p className="px-6 py-4 text-sm text-muted-foreground">{text}</p>
  );
  const body = !current ? (
    <div className="px-6 py-4">
      <Skeleton className="h-4 w-56" />
    </div>
  ) : !result ? (
    message(t('failed'))
  ) : !result.lastDay ? (
    message(t('noData'))
  ) : result.rows.length === 0 ? (
    message(t('empty'))
  ) : (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="ps-6">{t('columns.query')}</TableHead>
          <TableHead className="text-end">{t('columns.clicks')}</TableHead>
          <TableHead className="text-end">{t('columns.impressions')}</TableHead>
          <TableHead className="pe-6" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {result.rows.map((row) => (
          <TableRow key={row.query} className="hover:bg-muted/50">
            <TableCell className="ps-6 max-w-[200px] xl:max-w-[280px]">
              <span className="line-clamp-1 text-sm" title={row.query}>
                {row.query}
              </span>
            </TableCell>
            <TableCell className="text-end text-sm font-semibold tabular-nums">
              {formatNumber(row.clicks)}
            </TableCell>
            <TableCell className="text-end text-sm tabular-nums">
              {formatNumber(row.impressions)}
            </TableCell>
            <TableCell className="pe-6 text-end">
              <DisabledReason reason={trackReason}>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  title={trackHint}
                  disabled={!trackable}
                  onClick={() => void track([row.query])}
                >
                  {tracking.has(row.query) && <Loader2 className="h-3 w-3 animate-spin" />}
                  {t('track')}
                </Button>
              </DisabledReason>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  return (
    <Card className={cn(!current && 'opacity-80')} aria-busy={!current}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
            {result?.until && (
              <span className="text-xs text-muted-foreground">
                {result.since
                  ? `${formatTrafficBucketDate(result.since, { locale })} – ${formatTrafficBucketDate(result.until, { locale })}`
                  : t('untilDay', { day: formatTrafficBucketDate(result.until, { locale }) })}
                {` · ${t('ownNameLeftOut')}`}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {actions}
            {result && result.rows.length > 0 && (
              <CardImage card="untracked-google-queries" range="" />
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {body}
        {result && result.rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-3">
            <span
              data-slot="table-count"
              data-total={result.capped ? `${formatNumber(result.count)}+` : result.count}
              className="text-xs text-muted-foreground"
            >
              {listed
                ? t('countAll', { count: allCount })
                : t('count', {
                    shown: formatNumber(allCount),
                    count: `${formatNumber(result.count)}${result.capped ? '+' : ''}`,
                  })}
            </span>
            {bulk && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canTrack && <PromptRoomLine count={allCount} left={left} />}
                <DisabledReason reason={trackReason}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 text-xs"
                    title={trackHint}
                    disabled={!trackable}
                    onClick={() => void track(result.rows.map((r) => r.query))}
                  >
                    {busy && tracking.size > 1 && <Loader2 className="h-3 w-3 animate-spin" />}
                    {t('trackThese', { count: allCount })}
                  </Button>
                </DisabledReason>
              </div>
            )}
          </div>
        )}
        <p className="px-6 py-3 text-xs text-muted-foreground">
          {/* The count left, unless the line beside Track these N already says it. */}
          {left !== null && !(canTrack && bulk)
            ? `${t('legend')} ${t('locationsLeft', { count: left })}`
            : t('legend')}
        </p>
        {topicFirst.dialog}
      </CardContent>
    </Card>
  );
}
