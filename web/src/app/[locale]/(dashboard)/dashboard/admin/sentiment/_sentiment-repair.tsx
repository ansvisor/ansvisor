'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Link, useRouter } from '@/i18n/navigation';
import { startSentimentRepair, type SentimentRepairRefusal } from '@/lib/actions/sentiment-repair';
import { formatDateTime, formatNumber } from '@/lib/format';
import {
  REPAIR_DEFAULT_MAX_CALLS,
  REPAIR_MAX_CALLS,
  REPAIR_MAX_DAYS,
  failureCause,
  providerName,
  type FailureStep,
  type RepairJob,
  type SentimentRepairStatus,
  type SentimentTally,
  type SentimentUsage,
} from '@/lib/sentiment-repair';
import { StaffTitle } from '../accounts/_accounts-list';

/** How often the page reads the job again while it runs. */
export const POLL_MS = 3_000;

/** A cost in dollars to three significant digits: "$2.15", "$0.000923". */
const usd = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 3,
  }).format(value);

const WARNING =
  'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200';

/**
 * The staff's Sentiment page, from the API server's memory: its last day of
 * analyses and failures, with the last failure's steps and who must fix it,
 * and what they cost per model;
 * the repair form, Count (a dry run) and Run, after a confirmation; the
 * latest job, read again every POLL_MS while it runs; and the earlier jobs.
 * `status` null: the API didn't answer.
 */
export function SentimentRepair({
  status,
  defaultFrom,
  now,
  children,
}: {
  status: SentimentRepairStatus | null;
  defaultFrom: string;
  /** When the page was read (ISO): today's UTC day is the range's default end. */
  now: string;
  /** More of the page, after the jobs: Sentiment by brand. */
  children?: ReactNode;
}) {
  const t = useTranslations('staffSentiment');
  const router = useRouter();
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(now.slice(0, 10));
  const [maxCalls, setMaxCalls] = useState(String(REPAIR_DEFAULT_MAX_CALLS));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<SentimentRepairRefusal | null>(null);

  const jobs = status?.jobs ?? [];
  const [latest, ...earlier] = jobs;
  const running = latest?.status === 'running';
  const lastCount = jobs.find((job) => job.kind === 'count' && job.status === 'done');

  // The job runs in the API server: the page reads it again until it ends.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  async function start(dryRun: boolean) {
    setBusy(true);
    setRefusal(null);
    try {
      const result = await startSentimentRepair({
        from,
        to,
        dryRun,
        maxCalls: Number(maxCalls),
      });
      if (!result.ok) {
        setRefusal(result.reason);
        return;
      }
      setConfirming(false);
      router.refresh();
    } catch {
      setRefusal('unavailable');
    } finally {
      setBusy(false);
    }
  }

  const refusalText = (reason: SentimentRepairRefusal) =>
    t(`repair.refused.${reason}`, {
      days: REPAIR_MAX_DAYS,
      max: formatNumber(REPAIR_MAX_CALLS),
    });

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6">
      <Link
        href="/dashboard/admin/accounts"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t('accountsLink')}
      </Link>
      <StaffTitle title={t('title')}>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </StaffTitle>

      {status === null ? (
        <p role="alert" className={WARNING}>
          {t('unavailable')}
        </p>
      ) : (
        <TallyCard tally={status.tally} serverStartedAt={status.serverStartedAt} now={now} />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('repair.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground">{t('repair.description')}</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sentiment-from">{t('repair.from')}</Label>
              <Input
                id="sentiment-from"
                type="date"
                value={from}
                max={to}
                onChange={(event) => setFrom(event.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sentiment-to">{t('repair.to')}</Label>
              <Input
                id="sentiment-to"
                type="date"
                value={to}
                min={from}
                onChange={(event) => setTo(event.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sentiment-max">{t('repair.maxCalls')}</Label>
              <Input
                id="sentiment-max"
                type="number"
                min={1}
                max={REPAIR_MAX_CALLS}
                step={1}
                value={maxCalls}
                onChange={(event) => setMaxCalls(event.target.value)}
                className="w-40"
              />
            </div>
            <Button variant="outline" disabled={busy || running} onClick={() => void start(true)}>
              {t('repair.count')}
            </Button>
            <Button
              disabled={busy || running}
              onClick={() => {
                setRefusal(null);
                setConfirming(true);
              }}
            >
              {t('repair.run')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('repair.countHint')}</p>
          {running && <p className="text-muted-foreground">{t('repair.busy')}</p>}
          {refusal && !confirming && (
            <p role="alert" className="text-destructive">
              {refusalText(refusal)}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('job.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {latest ? (
            <JobView job={latest} />
          ) : (
            <p className="text-muted-foreground">{t('job.none')}</p>
          )}
          <p className="text-xs text-muted-foreground">{t('repair.memory')}</p>
        </CardContent>
      </Card>

      {earlier.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('history.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <JobHistory jobs={earlier} />
          </CardContent>
        </Card>
      )}

      {children}

      <Dialog open={confirming} onOpenChange={(next) => !next && !busy && setConfirming(false)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('confirm.title')}</DialogTitle>
            <DialogDescription>
              {t('confirm.body', {
                max: formatNumber(Number(maxCalls) || 0),
                from,
                to,
              })}
            </DialogDescription>
          </DialogHeader>
          {lastCount && (
            <p className="text-sm text-muted-foreground">
              {t('confirm.counted', { count: formatNumber(lastCount.totals.toCheck ?? 0) })}
            </p>
          )}
          {refusal && (
            <p role="alert" className="text-sm text-destructive">
              {refusalText(refusal)}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              {t('confirm.cancel')}
            </Button>
            <Button disabled={busy} onClick={() => void start(false)}>
              {busy ? t('confirm.working') : t('confirm.run')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The server's last day of analyses, the last failure and who must fix it. */
function TallyCard({
  tally,
  serverStartedAt,
  now,
}: {
  tally: SentimentTally;
  serverStartedAt: string;
  now: string;
}) {
  const t = useTranslations('staffSentiment');
  // Started within the tally's hours: it counts from then.
  const recent = Date.parse(serverStartedAt) > Date.parse(now) - tally.hours * 3_600_000;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('failures.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p
          className={tally.failed > 0 ? WARNING : 'text-muted-foreground'}
          data-testid="sentiment-tally"
        >
          {t('failures.tally', {
            analysed: formatNumber(tally.analysed),
            failed: formatNumber(tally.failed),
            hours: tally.hours,
          })}
        </p>
        {recent && (
          <p className="text-xs text-muted-foreground">
            {t('failures.sinceStart', { time: formatDateTime(serverStartedAt) })}
          </p>
        )}
        {tally.analysed === 0 && (
          <p className="text-muted-foreground">{t('failures.nothingYet')}</p>
        )}
        {tally.analysed > 0 && tally.failed === 0 && <p>{t('failures.working')}</p>}
        <UsageTable usage={tally.usage} />
        {tally.failed > 0 && tally.lastErrorAt && (
          <div className="space-y-1.5">
            <p className="text-muted-foreground">
              {t('failures.lastError', { time: formatDateTime(tally.lastErrorAt) })}
            </p>
            {tally.lastSteps.length > 0 ? (
              <ul className="space-y-1.5">
                {tally.lastSteps.map((step, i) => (
                  <StepLine key={i} step={step} />
                ))}
              </ul>
            ) : (
              <p className="break-words font-mono text-xs">
                {tally.lastError ?? t('failures.noReason')}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Each model's analyses, tokens and estimated cost, in all and per answer:
 * the real cost of an analysis, and which model runs. Nothing without usage.
 */
function UsageTable({ usage }: { usage: SentimentUsage | undefined }) {
  const t = useTranslations('staffSentiment');
  const rows = Object.entries(usage ?? {}).filter(([, used]) => used.analyses > 0);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="sentiment-usage">
      <p className="font-medium">{t('usage.title')}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('usage.model')}</TableHead>
            <TableHead className="text-end">{t('usage.analyses')}</TableHead>
            <TableHead className="text-end">{t('usage.input')}</TableHead>
            <TableHead className="text-end">{t('usage.output')}</TableHead>
            <TableHead className="text-end">{t('usage.cost')}</TableHead>
            <TableHead className="text-end">{t('usage.perAnswer')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([model, used]) => (
            <TableRow key={model}>
              <TableCell className="font-mono text-xs">{model}</TableCell>
              <TableCell className="text-end tabular-nums">{formatNumber(used.analyses)}</TableCell>
              <TableCell className="text-end tabular-nums">
                {formatNumber(used.inputTokens)}
              </TableCell>
              <TableCell className="text-end tabular-nums">
                {formatNumber(used.outputTokens)}
              </TableCell>
              <TableCell className="text-end tabular-nums">{usd(used.costUsd)}</TableCell>
              <TableCell className="text-end tabular-nums">
                {usd(used.costUsd / used.analyses)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">{t('usage.note')}</p>
    </div>
  );
}

/** One model's failure: which, the provider's answer, and who must fix it. */
function StepLine({ step }: { step: FailureStep }) {
  const t = useTranslations('staffSentiment');
  const cause = failureCause(step);
  const provider = providerName(step.provider);
  const model = step.model ? `${step.provider}/${step.model}` : step.provider;
  return (
    <li data-testid="sentiment-step">
      <p className="break-words">
        <span className="font-medium">{t(`failures.step.${step.step}`)}</span>{' '}
        <span className="text-muted-foreground">({model})</span>
        {': '}
        <span className="font-mono text-xs">
          {step.status && !step.message.includes(String(step.status))
            ? `${step.status} ${step.message}`
            : step.message}
        </span>
      </p>
      {cause && <p className={WARNING}>{t(`failures.cause.${cause}`, { provider })}</p>}
    </li>
  );
}

function StatusBadge({ job }: { job: RepairJob }) {
  const t = useTranslations('staffSentiment');
  const variant =
    job.status === 'failed' ? 'destructive' : job.status === 'running' ? 'default' : 'secondary';
  return <Badge variant={variant}>{t(`job.status.${job.status}`)}</Badge>;
}

/** The latest job: who and what, its counts and cost, why it stopped, and its last lines. */
function JobView({ job }: { job: RepairJob }) {
  const t = useTranslations('staffSentiment');
  const n = (value: number | undefined) => formatNumber(value ?? 0);
  const { totals } = job;
  const counts: [string, number | undefined][] =
    job.kind === 'count'
      ? [
          ['toCheck', totals.toCheck],
          ['brands', totals.brands],
          ['corrected', totals.corrected],
        ]
      : [
          ['checked', totals.checked],
          ['positive', totals.positive],
          ['negative', totals.negative],
          ['unchanged', totals.unchanged],
          ['failed', totals.failed],
        ];
  const finished = job.status === 'done';
  return (
    <div className="space-y-3" data-job-id={job.id}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge job={job} />
        <span className="text-muted-foreground">
          {t('job.meta', {
            kind: t(`job.kind.${job.kind}`),
            email: job.startedBy,
            from: job.from,
            to: job.to,
            time: formatDateTime(job.startedAt),
          })}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {counts.map(([key, value]) => (
          <div key={key} className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{t(`job.${key}`)}</dt>
            <dd className="text-lg font-semibold tabular-nums">{n(value)}</dd>
          </div>
        ))}
      </dl>
      {job.kind === 'run' && <UsageTable usage={job.usage} />}
      {totals.stopped === 'failing' && (
        <p className={WARNING}>
          {t('job.stoppedFailing', { error: totals.lastError ?? t('failures.noReason') })}
        </p>
      )}
      {totals.stopped === 'cap' && (
        <p className="text-muted-foreground">
          {t('job.stoppedCap', { max: formatNumber(job.maxCalls) })}
        </p>
      )}
      {finished && !totals.stopped && job.kind === 'run' && (totals.failed ?? 0) > 0 && (
        <p className={WARNING}>{t('job.someFailed', { count: totals.failed ?? 0 })}</p>
      )}
      {job.status === 'failed' && (
        <p className="text-destructive">
          {t('job.failedError', { error: job.error ?? t('failures.noReason') })}
        </p>
      )}
      {(totals.refreshFailed ?? 0) > 0 && (
        <p className={WARNING}>{t('job.refreshFailed', { count: totals.refreshFailed ?? 0 })}</p>
      )}
      {job.lines.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {t('job.lines')} · {t('job.updated', { time: formatDateTime(job.updatedAt) })}
          </p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 font-mono text-xs">
            {job.lines.join('\n')}
          </pre>
        </div>
      )}
    </div>
  );
}

function JobHistory({ jobs }: { jobs: RepairJob[] }) {
  const t = useTranslations('staffSentiment');
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('history.columns.started')}</TableHead>
          <TableHead>{t('history.columns.by')}</TableHead>
          <TableHead>{t('history.columns.kind')}</TableHead>
          <TableHead>{t('history.columns.days')}</TableHead>
          <TableHead>{t('history.columns.status')}</TableHead>
          <TableHead>{t('history.columns.result')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {jobs.map((job) => (
          <TableRow key={job.id}>
            <TableCell className="text-muted-foreground">{formatDateTime(job.startedAt)}</TableCell>
            <TableCell>{job.startedBy}</TableCell>
            <TableCell>{t(`job.kind.${job.kind}`)}</TableCell>
            <TableCell className="tabular-nums">
              {job.from} → {job.to}
            </TableCell>
            <TableCell>
              <StatusBadge job={job} />
            </TableCell>
            <TableCell className="tabular-nums">
              {job.kind === 'count'
                ? t('history.countResult', { count: formatNumber(job.totals.toCheck ?? 0) })
                : t('history.runResult', {
                    checked: formatNumber(job.totals.checked ?? 0),
                    changed: formatNumber((job.totals.positive ?? 0) + (job.totals.negative ?? 0)),
                    failed: formatNumber(job.totals.failed ?? 0),
                  })}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
