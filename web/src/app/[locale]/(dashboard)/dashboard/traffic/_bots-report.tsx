'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Bot, TriangleAlert } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button-variants';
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
import { formatRelative } from '@/lib/format-relative';
import { botName } from '@/lib/ai-bot-names';
import {
  botReportState,
  hasWorker,
  logsPausedUntil,
  newestWaiting,
  rowsPausedUntil,
  sampleBotErrors,
  sampleBotTypes,
} from '@/lib/ai-bots';
import { type BotConnections } from '@/lib/actions/ai-bots';
import {
  type BotTypeRow,
  type TrafficBotErrors,
  type TrafficBots,
  type TrafficDateWindow,
} from '@/lib/actions/traffic';
import { formatTrafficBucketDate } from './_chart-labels';
import { BotsDialog, type BotsDialogStart } from './_bots-connect';
import { BotsSitePicker, BotsWaitingCard } from './_bots-setup';
import { BotsStuckCard } from './_bots-stuck';
import { getBotConnections, getTrafficBotErrors, getTrafficBots } from '@/lib/traffic-reads';
import { fromKeptRead } from '@/lib/traffic-read-cache';
import { useRangeReady } from './_range-ready';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { usePlanContext } from '@/components/providers/plan-provider';

/** Where Upgrade goes, as on the Prompts page's usage cards. */
const PLAN_PAGE = '/dashboard/settings?tab=billing';

/** Training, search index, user fetch: hits, pages read and when last seen (spec §3.7). */
function TypesTable({ types }: { types: BotTypeRow[] }) {
  const t = useTranslations('traffic.botReport');
  const tCommon = useTranslations('common');
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="ps-6">{t('columns.type')}</TableHead>
          <TableHead className="text-end">{t('columns.hits')}</TableHead>
          <TableHead className="text-end">{t('columns.pages')}</TableHead>
          <TableHead className="pe-6 text-end">{t('columns.lastSeen')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {types.map((row) => (
          <TableRow key={row.type}>
            <TableCell className="ps-6 text-sm whitespace-normal">
              <span className="font-medium">{t(`types.${row.type}`)}</span>
              {row.bots.length > 0 && (
                <span className="text-muted-foreground">
                  {` (${row.bots.map(botName).join(', ')})`}
                </span>
              )}
            </TableCell>
            <TableCell className="text-end text-sm font-semibold tabular-nums">
              {formatNumber(row.hits)}
            </TableCell>
            <TableCell className="text-end text-sm tabular-nums">
              {formatNumber(row.pages)}
            </TableCell>
            <TableCell className="pe-6 text-end text-sm text-muted-foreground">
              {row.lastSeen ? formatRelative(row.lastSeen, tCommon) : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The most read pages, with when each type last read them (the per-page last crawl). */
function PagesTable({ report }: { report: TrafficBots }) {
  const t = useTranslations('traffic.botReport');
  const tCommon = useTranslations('common');
  const when = (iso: string | null) => (iso ? formatRelative(iso, tCommon) : '—');
  return (
    <>
      <Table data-guide="bot-pages">
        <TableHeader>
          <TableRow>
            <TableHead className="ps-6">{t('columns.page')}</TableHead>
            <TableHead className="text-end">{t('columns.hits')}</TableHead>
            <TableHead className="text-end">{t('types.training')}</TableHead>
            <TableHead className="text-end">{t('types.search')}</TableHead>
            <TableHead className="pe-6 text-end">{t('types.user')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.pages.map((row) => (
            <TableRow key={row.page}>
              <TableCell className="ps-6 max-w-[180px] xl:max-w-[320px]">
                <span
                  className="font-mono text-xs text-muted-foreground line-clamp-1"
                  title={row.page}
                >
                  {row.page}
                </span>
              </TableCell>
              <TableCell className="text-end text-sm font-semibold tabular-nums">
                {formatNumber(row.hits)}
              </TableCell>
              <TableCell className="text-end text-sm text-muted-foreground">
                {when(row.trainingLast)}
              </TableCell>
              <TableCell className="text-end text-sm text-muted-foreground">
                {when(row.searchLast)}
              </TableCell>
              <TableCell className="pe-6 text-end text-sm text-muted-foreground">
                {when(row.userLast)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {report.pageCount > report.pages.length && (
        <p
          data-slot="table-count"
          data-total={report.pageCount}
          className="px-6 pt-3 text-xs text-muted-foreground"
        >
          {t('morePages', {
            shown: formatNumber(report.pages.length),
            count: formatNumber(report.pageCount),
          })}
        </p>
      )}
    </>
  );
}

/** "Cited pages not read by any search bot in 30 days" (spec §3.7). */
function UncrawledAlert({ report }: { report: TrafficBots }) {
  const t = useTranslations('traffic.botReport');
  const locale = intlLocaleOf(useLocale());
  if (report.alertState === 'stale') {
    return <p className="px-6 py-3 text-xs text-muted-foreground">{t('alertStale')}</p>;
  }
  if (report.uncrawledCount === null) {
    return report.alertFrom ? (
      <p className="px-6 py-3 text-xs text-muted-foreground">
        {t('alertStarts', { day: formatTrafficBucketDate(report.alertFrom, { locale }) })}
      </p>
    ) : null;
  }
  if (report.uncrawledCount === 0) {
    return <p className="px-6 py-3 text-xs text-muted-foreground">{t('allCrawled')}</p>;
  }
  return (
    <div className="mx-6 my-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
      <p className="flex items-center gap-1.5 font-medium">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
        {t('uncrawled', { count: report.uncrawledCount })}
      </p>
      <ul className="mt-1 space-y-0.5 ps-5">
        {(report.uncrawled ?? []).map((row) => (
          <li key={row.page} className="flex justify-between gap-3">
            <span className="min-w-0 truncate font-mono" title={row.page}>
              {row.page}
            </span>
            <span className="shrink-0">{t('cited', { count: row.citations })}</span>
          </li>
        ))}
      </ul>
      {report.uncrawledCount > (report.uncrawled?.length ?? 0) && (
        <p className="mt-1 ps-5">
          {t('moreUncrawled', {
            count: report.uncrawledCount - (report.uncrawled?.length ?? 0),
          })}
        </p>
      )}
    </div>
  );
}

/** Sample data under a note, while the plan has no bot report. */
function Overlay({ body, actions }: { body: string; actions: ReactNode }) {
  const t = useTranslations('traffic.botReport');
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card/80 px-6 text-center backdrop-blur-[3px]">
      <p className="text-sm font-semibold">{t('stuck.overlayTitle')}</p>
      <p className="max-w-[420px] text-xs text-muted-foreground">{body}</p>
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
    </div>
  );
}

/**
 * AI bots reading your site (AT-011, spec §3.7, §7): the verified AI-bot
 * requests the brand's Cloudflare or Vercel sends, by type — training,
 * search index, user fetch — with the most read pages, when each type last
 * read them, and the cited pages no search bot read in 30 days.
 *
 * On top, where those bots get stuck (#3834, _bots-stuck.tsx): its read is its
 * own, so the report never waits for it.
 *
 * Starter sees it locked with sample data and Upgrade; a plan with the
 * report but nothing connected is asked where the site runs, and can preview
 * sample data; once connected, the steps left until the first AI bot
 * (_bots-setup.tsx).
 */
export function BotsReportSection({
  brandId,
  dateWindow,
  rangeLabel,
  canConnect,
  revision = 0,
  onChanged,
  typesActions,
  pagesActions,
}: {
  brandId: string;
  dateWindow: TrafficDateWindow;
  /** The page's own words for the range, e.g. "last 7 days". */
  rangeLabel: string;
  canConnect: boolean;
  /** Bumped when a connection is made or revoked anywhere on the page. */
  revision?: number;
  /** A connection was made or revoked here. */
  onChanged?: () => void;
  /** Each card's Excel / CSV buttons (AT-015). */
  typesActions?: ReactNode;
  pagesActions?: ReactNode;
}) {
  const t = useTranslations('traffic.botReport');
  const tBots = useTranslations('traffic.bots');
  const locale = intlLocaleOf(useLocale());
  const key = `${brandId}|${dateWindow.dateFrom ?? ''}|${dateWindow.dateTo ?? ''}|${revision}`;
  // The connections don't depend on the range: read again only on a change.
  const infoKey = `${brandId}|${revision}`;
  // Back on its tab, it starts on what it read a moment ago (traffic-read-cache.ts).
  const [loaded, setLoaded] = useState<{ key: string; report: TrafficBots | null } | null>(() =>
    fromKeptRead('bots', [brandId, dateWindow], (report: TrafficBots) => ({ key, report })),
  );
  const [connections, setConnections] = useState<{
    key: string;
    info: BotConnections | null;
    /** The last connections read without an error, for the dialog. */
    lastInfo: BotConnections | null;
  } | null>(() =>
    fromKeptRead('botConnections', [brandId], (info: BotConnections) => ({
      key: infoKey,
      info,
      lastInfo: info,
    })),
  );
  const [stuck, setStuck] = useState<{ key: string; errors: TrafficBotErrors | null } | null>(null);
  const [preview, setPreview] = useState(false);
  // Each opening is a new dialog (`id`), on what it was opened for.
  const [dialog, setDialog] = useState<{ id: number; open: boolean; start?: BotsDialogStart }>({
    id: 0,
    open: false,
  });
  const openDialog = (start?: BotsDialogStart) =>
    setDialog((prev) => ({ id: prev.id + 1, open: true, start }));
  // Without an active plan the caps read 0: the plan it was on decides the lock.
  const { isLocked } = useUpgradeGate();
  const { planId } = usePlanContext();
  const plan = { isLocked, planId };

  useEffect(() => {
    let cancelled = false;
    getBotConnections(brandId)
      .catch(() => ({ error: 'failed' }))
      .then((result) => {
        if (cancelled) return;
        const info = 'error' in result ? null : result;
        setConnections((prev) => ({
          key: infoKey,
          info,
          lastInfo: info ?? prev?.lastInfo ?? null,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, infoKey]);

  useEffect(() => {
    let cancelled = false;
    getTrafficBots(brandId, dateWindow)
      .catch((err) => {
        // Best effort: the rest of the page doesn't depend on this section.
        console.error('Failed to load the AI bot report:', err);
        return null;
      })
      .then((report) => {
        if (!cancelled) setLoaded({ key, report });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  useEffect(() => {
    let cancelled = false;
    getTrafficBotErrors(brandId, dateWindow)
      .catch((err) => {
        console.error('Failed to load where AI bots get stuck:', err);
        return null;
      })
      .then((errors) => {
        if (!cancelled) setStuck({ key, errors });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, dateWindow, key]);

  const ready = loaded?.key === key && connections?.key === infoKey;
  useRangeReady('botsReport', ready);
  const info = ready ? (connections?.info ?? null) : null;
  const report = ready ? (loaded?.report ?? null) : null;
  // The dialog keeps the connections it was opened with while the section
  // reads again after a change it made (the page bumps `revision`), and when
  // that read fails: taken down, it would lose the new connection's secret
  // and settings.
  const dialogInfo = info ?? connections?.lastInfo ?? null;
  const state = info ? botReportState(info, report, plan) : null;
  const pausedUntil = info ? rowsPausedUntil(info.usage) : null;
  // Past the raw cap log files aren't read: the report stops mid-month.
  const logsPaused = info ? logsPausedUntil(info) : null;

  const waitingOn = info && state === 'waiting' ? newestWaiting(info.connections) : null;
  const stuckErrors = stuck?.key === key ? stuck.errors : null;
  // The day this month's detailed rows ran out, when the range reaches it.
  const cappedDay = pausedUntil ? (info?.usage.cappedAt?.slice(0, 10) ?? null) : null;
  const cappedOn =
    cappedDay && stuckErrors && cappedDay >= stuckErrors.since && cappedDay <= stuckErrors.until
      ? cappedDay
      : null;

  const sample = (
    <div className="relative min-h-[220px]">
      <div aria-hidden inert className="pointer-events-none select-none opacity-50">
        <BotsStuckCard brandId={brandId} errors={sampleBotErrors()} sample />
      </div>
      <Overlay
        body={t('lockedBody')}
        actions={
          <Link href={PLAN_PAGE} className={cn(buttonVariants({ size: 'sm' }), 'h-7 text-xs')}>
            {t('upgrade')}
          </Link>
        }
      />
    </div>
  );

  // "All time" covers the last 90 days here (00185).
  const shownRange = dateWindow.dateFrom ? rangeLabel : t('allTimeCapped');

  const body = !ready ? (
    <div className="px-6 py-4">
      <Skeleton className="h-4 w-56" />
    </div>
  ) : !info || (!report && state !== 'locked' && state !== 'off') ? (
    <p className="px-6 py-4 text-sm text-muted-foreground">{t('failed')}</p>
  ) : state === 'locked' || state === 'off' ? (
    <TypesTable types={sampleBotTypes()} />
  ) : state === 'waiting' ? (
    <p className="px-6 py-4 text-sm text-muted-foreground">{t('waiting')}</p>
  ) : report!.types.length === 0 ? (
    <p className="px-6 py-4 text-sm text-muted-foreground">{t('emptyRange')}</p>
  ) : (
    <TypesTable types={report!.types} />
  );

  return (
    <section className="space-y-3" aria-labelledby="ai-bots-title">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="ai-bots-title" className="flex items-center gap-2 text-base font-semibold">
          <Bot className="h-4 w-4 text-muted-foreground" />
          {t('title')}
        </h2>
        <span className="max-w-full rounded-md border px-1.5 text-[11px] font-medium leading-4 text-muted-foreground">
          {t('needs')}
        </span>
        {preview && state === 'off' && (
          <span className="text-xs text-muted-foreground">{t('sampleNote')}</span>
        )}
        <Badge variant="outline" className="ms-auto text-xs">
          {shownRange}
        </Badge>
      </div>

      {state === 'off' && (
        <BotsSitePicker
          canConnect={canConnect}
          previewing={preview}
          onPreview={() => setPreview(true)}
          onOpen={openDialog}
        />
      )}
      {state === 'locked' ? (
        sample
      ) : state === 'off' && !preview ? null : info && waitingOn ? (
        <BotsWaitingCard
          connection={waitingOn}
          others={info.connections.filter((c) => !c.lastEventAt).length - 1}
          canConnect={canConnect}
          note={
            logsPaused && waitingOn.kind !== 'cloudflare_worker'
              ? tBots('logsPaused', { day: formatTrafficBucketDate(logsPaused, { locale }) })
              : null
          }
          onOpen={openDialog}
        />
      ) : (
        <>
          {state === 'off' && <BotsStuckCard brandId={brandId} errors={sampleBotErrors()} sample />}
          {state === 'data' && (
            <BotsStuckCard
              brandId={brandId}
              errors={stuckErrors}
              range={shownRange}
              loading={stuck?.key !== key}
              worker={info ? hasWorker(info) : false}
              cappedOn={cappedOn}
              pausedUntil={pausedUntil}
              onManage={() => openDialog()}
            />
          )}
          <div className={cn('grid grid-cols-1 gap-4', state === 'data' && 'xl:grid-cols-2')}>
            <Card className={cn(!ready && 'opacity-80')} aria-busy={!ready}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-medium">{t('typesTitle')}</CardTitle>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {state === 'data' && typesActions}
                    {state === 'data' && report && report.types.length > 0 && (
                      <CardImage card="ai-bots" range={shownRange} />
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {body}
                {state === 'data' && report && <UncrawledAlert report={report} />}
                {state === 'data' && pausedUntil && (
                  <p className="px-6 pb-3 text-xs text-muted-foreground">
                    {tBots('paused', {
                      day: formatTrafficBucketDate(pausedUntil, { locale }),
                    })}
                  </p>
                )}
                {state === 'data' && logsPaused && (
                  <p className="px-6 pb-3 text-xs text-muted-foreground">
                    {tBots('logsPaused', { day: formatTrafficBucketDate(logsPaused, { locale }) })}
                  </p>
                )}
              </CardContent>
            </Card>

            {state === 'data' && report && report.pages.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm font-medium">{t('pagesTitle')}</CardTitle>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {pagesActions}
                      <CardImage card="ai-bot-pages" range={shownRange} />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0 pb-3">
                  <PagesTable report={report} />
                </CardContent>
              </Card>
            )}
          </div>
        </>
      )}

      {dialogInfo && botReportState(dialogInfo, null, plan) !== 'locked' && (
        <BotsDialog
          key={dialog.id}
          brandId={brandId}
          open={dialog.open}
          start={dialog.start}
          info={dialogInfo}
          canConnect={canConnect}
          onOpenChange={(open) => setDialog((prev) => ({ ...prev, open }))}
          onChanged={() => onChanged?.()}
        />
      )}
    </section>
  );
}
