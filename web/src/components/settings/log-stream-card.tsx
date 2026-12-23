'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  CircleCheck,
  Crown,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CONTACT_SALES_URL, PLANS, type PlanId } from '@/config/plans';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  getLogStream,
  removeLogStream,
  retryLogStream,
  setLogStreamPaused,
  testLogStream,
} from '@/lib/actions/log-stream';
import { formatDateTime, formatNumber } from '@/lib/format';
import {
  LOG_STREAM_NAMES,
  LOG_STREAM_WAITING_CAP,
  logStreamPlace,
  type LogStreamDelivery,
  type LogStreamView,
} from '@/lib/log-stream';
import { cn } from '@/lib/utils';
import { InfoTip } from './info-tip';
import { DestinationMark, LogStreamDialog } from './log-stream-dialog';

type Read =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'forbidden' }
  | { state: 'locked'; requiredPlan: PlanId }
  | { state: 'ready'; stream: LogStreamView | null };

/**
 * Settings › Activity log › Stream to your SIEM (00681, #3488, approved
 * mockup): above the log, its Admins set up a stream to Splunk, Datadog,
 * Elastic or an HTTPS endpoint and see how it goes: its status, the last
 * delivery, the last day's events, what waits, and the recent requests.
 * Enterprise (and self-host); on another plan it is locked, with the way
 * to sales. Someone who isn't an Admin sees nothing of it (the log below
 * says the page is the Admins').
 */
export function LogStreamCard() {
  const t = useTranslations('settings.logStream');
  const format = useFormatter();
  const caught = useCaughtErrorText();
  const [read, setRead] = useState<Read>({ state: 'loading' });
  const [dialog, setDialog] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await getLogStream().catch(() => null);
    if (!res) return setRead({ state: 'failed' });
    if (res.ok) return setRead({ state: 'ready', stream: res.stream });
    if (res.failure === 'locked')
      return setRead({ state: 'locked', requiredPlan: res.requiredPlan });
    setRead({ state: res.failure === 'forbidden' ? 'forbidden' : 'failed' });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (
    key: string,
    run: () => Promise<{ ok: boolean }>,
    done: string,
  ): Promise<void> => {
    setBusy(key);
    try {
      const res = await run();
      if (res.ok) toast.success(done);
      else toast.error(t('toasts.failed'));
      await load();
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async (stream: LogStreamView) => {
    setBusy('test');
    try {
      const res = await testLogStream();
      const name = nameOf(stream.destination);
      if (res.ok) toast.success(t('toasts.testOk', { name, status: res.status, ms: res.ms }));
      else if ('error' in res) toast.error(t(`errors.${res.error}`));
      else toast.error(t('toasts.failed'));
      await load();
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setBusy(null);
    }
  };

  const nameOf = (destination: LogStreamView['destination']) =>
    destination === 'https' ? t('httpsName') : LOG_STREAM_NAMES[destination];

  if (read.state === 'forbidden') return null;

  const header = (badge?: ReactNode, actions?: ReactNode) => (
    <CardHeader className="flex flex-row flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1 space-y-1.5">
        <CardTitle className="flex items-center gap-2">
          {t('title')}
          {badge}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      {actions}
    </CardHeader>
  );

  if (read.state === 'loading') {
    return (
      <Card data-slot="log-stream">
        {header()}
        <CardContent>
          <Skeleton className="h-16 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (read.state === 'failed') {
    return (
      <Card data-slot="log-stream">
        {header()}
        <CardContent className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
          {t('loadFailed')}
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {t('retryLoad')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (read.state === 'locked') {
    const planName = PLANS[read.requiredPlan].name;
    return (
      <Card data-slot="log-stream-locked">
        {header(
          <Badge variant="outline" className="gap-1">
            <Crown aria-hidden className="h-3 w-3" />
            {planName}
          </Badge>,
        )}
        <CardContent>
          <div className="flex flex-col items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:flex-row sm:items-center dark:border-amber-900/50 dark:bg-amber-950/30">
            <Crown aria-hidden className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium text-amber-900 dark:text-amber-200">
                {t('lockedTitle', { plan: planName })}
              </p>
              <p className="text-amber-800/80 dark:text-amber-300/80">{t('lockedDescription')}</p>
            </div>
            <a
              href={CONTACT_SALES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('contactSales')}
            </a>
          </div>
        </CardContent>
      </Card>
    );
  }

  const stream = read.stream;
  if (!stream) {
    return (
      <Card data-slot="log-stream">
        {header()}
        <CardContent>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed p-4">
            <div className="min-w-64 flex-1 text-sm">
              <p className="font-medium">{t('emptyTitle')}</p>
              <p className="text-muted-foreground">{t('emptyDescription')}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['Splunk', 'Datadog', 'Elastic', 'HTTPS'].map((n) => (
                <span
                  key={n}
                  className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                >
                  {n}
                </span>
              ))}
            </div>
            <Button onClick={() => setDialog(true)}>
              <Plus className="h-4 w-4" aria-hidden />
              {t('setUp')}
            </Button>
          </div>
        </CardContent>
        <LogStreamDialog open={dialog} onOpenChange={setDialog} stream={null} onSaved={load} />
      </Card>
    );
  }

  const now = new Date();
  const name = nameOf(stream.destination);
  const retrying = stream.status === 'retrying';
  const paused = stream.status === 'paused';
  const badge = paused ? (
    <Badge variant="secondary" className="gap-1">
      <Pause aria-hidden />
      {t('status.paused')}
    </Badge>
  ) : retrying ? (
    <Badge variant="destructive" className="gap-1">
      <AlertTriangle aria-hidden />
      {t('status.retrying')}
    </Badge>
  ) : (
    <Badge
      variant="outline"
      className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    >
      <CircleCheck aria-hidden />
      {t('status.streaming')}
    </Badge>
  );
  const actions = (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={busy !== null || paused}
        onClick={() => void sendTest(stream)}
      >
        {busy === 'test' ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Send className="h-4 w-4" aria-hidden />
        )}
        {t('sendTest')}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setDialog(true)}>
        <Pencil className="h-4 w-4" aria-hidden />
        {t('edit')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy !== null}
        onClick={() =>
          void act(
            'pause',
            () => setLogStreamPaused(!paused),
            paused ? t('toasts.resumed') : t('toasts.paused'),
          )
        }
      >
        {paused ? (
          <Play className="h-4 w-4" aria-hidden />
        ) : (
          <Pause className="h-4 w-4" aria-hidden />
        )}
        {paused ? t('resume') : t('pause')}
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t('remove')}
        disabled={busy !== null}
        onClick={() => setConfirmRemove(true)}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  );

  const waiting =
    stream.waiting >= LOG_STREAM_WAITING_CAP
      ? `${formatNumber(LOG_STREAM_WAITING_CAP)}+`
      : formatNumber(stream.waiting);
  const sources =
    stream.sources.length === 2 ? t('sources.both') : t(`sources.${stream.sources[0]}`);
  const last = stream.deliveries.find((d) => d.kind === 'batch') ?? null;

  return (
    <Card data-slot="log-stream">
      {header(badge, actions)}
      <CardContent className="space-y-4">
        {retrying && stream.lastError && (
          <div
            role="alert"
            className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm dark:border-red-900/60 dark:bg-red-950/30"
          >
            <AlertTriangle
              aria-hidden
              className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-medium">
                {stream.lastErrorStatus
                  ? t('failingTitleStatus', {
                      name,
                      count: stream.failures,
                      status: stream.lastErrorStatus,
                    })
                  : t('failingTitle', { name, count: stream.failures })}
              </p>
              <p className="text-muted-foreground">
                {t(`errors.${stream.lastError}`)} {t('failingWait', { count: stream.waiting })}{' '}
                {t('failingNext', {
                  time: format.relativeTime(new Date(stream.nextAttemptAt), now),
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                {(stream.lastError === 'unauthorized' ||
                  stream.lastError === 'token_unreadable') && (
                  <Button size="sm" onClick={() => setDialog(true)}>
                    {t('replaceToken')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void act('retry', retryLogStream, t('toasts.retrying'))}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  {t('tryNow')}
                </Button>
              </div>
            </div>
          </div>
        )}
        {paused && <p className="text-sm text-muted-foreground">{t('pausedNote')}</p>}

        <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
          <DestinationMark destination={stream.destination} className="h-8 w-8" />
          <div className="min-w-48 flex-1">
            <p className="font-medium">{t(`kinds.${stream.destination}`)}</p>
            <p className="truncate text-muted-foreground">{logStreamPlace(stream)}</p>
          </div>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {t('token', { last4: stream.tokenLast4 })}
            <InfoTip
              label={t('tokenTipLabel')}
              text={[
                stream.tokenSetBy
                  ? t('tokenSetBy', {
                      date: formatDateTime(stream.tokenSetAt),
                      name: stream.tokenSetBy,
                    })
                  : t('tokenSet', { date: formatDateTime(stream.tokenSetAt) }),
                t('tokenHidden'),
              ]}
            />
          </span>
          <Button size="sm" variant="ghost" onClick={() => setDialog(true)}>
            {t('replace')}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <Stat
            label={t('stats.lastDelivery')}
            value={
              stream.lastSuccessAt
                ? format.relativeTime(new Date(stream.lastSuccessAt), now)
                : t('stats.none')
            }
            sub={
              retrying
                ? t('stats.lastSuccess')
                : last?.ok
                  ? t('stats.lastDeliverySub', {
                      count: last.events,
                      status: last.httpStatus ?? 200,
                    })
                  : ''
            }
          />
          <Stat
            label={t('stats.sent')}
            value={formatNumber(stream.sent24h.events)}
            sub={t('stats.sentSub', { count: stream.sent24h.batches })}
          />
          <Stat
            label={t('stats.waiting')}
            tip={t('stats.waitingTip')}
            value={waiting}
            tone={retrying && stream.waiting > 0 ? 'bad' : undefined}
            sub={stream.waiting === 0 ? t('stats.upToDate') : t('stats.soon')}
          />
          <Stat
            label={t('stats.sending')}
            value={sources}
            small
            sub={t('stats.since', { date: formatDateTime(stream.createdAt) })}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t('deliveries.title')}</h3>
            <span className="text-xs text-muted-foreground">{t('deliveries.kept')}</span>
          </div>
          {stream.deliveries.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">{t('deliveries.none')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('deliveries.time')}</TableHead>
                  <TableHead className="text-end">{t('deliveries.events')}</TableHead>
                  <TableHead>{t('deliveries.result')}</TableHead>
                  <TableHead className="text-end">{t('deliveries.took')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stream.deliveries.map((d, i) => (
                  <TableRow key={`${d.at}-${i}`}>
                    <TableCell>{formatDateTime(d.at)}</TableCell>
                    <TableCell className="text-end tabular-nums">
                      {formatNumber(d.events)}
                    </TableCell>
                    <TableCell>
                      <DeliveryResult delivery={d} />
                    </TableCell>
                    <TableCell className="text-end text-muted-foreground tabular-nums">
                      {d.durationMs === null ? '—' : t('deliveries.ms', { ms: d.durationMs })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>

      <LogStreamDialog open={dialog} onOpenChange={setDialog} stream={stream} onSaved={load} />
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('removeTitle')}</DialogTitle>
            <DialogDescription>{t('removeBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
              {t('dialog.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={async () => {
                setConfirmRemove(false);
                await act('remove', removeLogStream, t('toasts.removed'));
              }}
            >
              {t('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Stat({
  label,
  value,
  sub,
  tip,
  tone,
  small,
}: {
  label: string;
  value: string;
  sub: string;
  tip?: string;
  tone?: 'bad';
  small?: boolean;
}) {
  return (
    <div className="rounded-lg border px-3 py-2.5">
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {tip && <InfoTip label={label} text={tip} />}
      </p>
      <p
        className={cn(
          'font-semibold tabular-nums',
          small ? 'mt-1 text-sm' : 'text-lg',
          tone === 'bad' && 'text-red-700 dark:text-red-400',
        )}
      >
        {value}
      </p>
      <p className="min-h-4 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function DeliveryResult({ delivery }: { delivery: LogStreamDelivery }) {
  const t = useTranslations('settings.logStream');
  const text = delivery.httpStatus
    ? t('deliveries.http', { status: delivery.httpStatus })
    : t(`short.${delivery.error ?? 'failed'}`);
  if (delivery.kind === 'test') {
    return (
      <Badge variant="secondary">
        {t('deliveries.test')} · {text}
      </Badge>
    );
  }
  return delivery.ok ? (
    <Badge
      variant="outline"
      className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    >
      <Check aria-hidden />
      {text}
    </Badge>
  ) : (
    <Badge variant="destructive" className="gap-1">
      <X aria-hidden />
      {text}
    </Badge>
  );
}
