'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { saveTrackingSettings } from '@/lib/actions/staff-tracking-health';
import { formatDateTime, formatNumber } from '@/lib/format';
import {
  ALERT_KINDS,
  BACKLOG_LIMIT,
  DISK_WARN_PERCENT,
  LATE_AFTER_HOURS,
  MAX_DISK_GB,
  MAX_WARN_DAYS,
  clockIn,
  duration,
  formatGb,
  readable,
  type TrackingAlertSettings,
  type TrackingDatabase,
  type TrackingHealth,
  type TrackingProvider,
  type TrackingRun,
  type TrackingRuns,
} from '@/lib/tracking-health';
import { StaffTitle } from '../accounts/_accounts-list';

const WARNING =
  'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200';
const DANGER =
  'rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive dark:bg-destructive/20';
const AMBER_BADGE =
  'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200';

const HOUR_MS = 3_600_000;

/** "Europe/Istanbul" → "Istanbul". */
const place = (zone: string) => (zone.split('/').pop() ?? zone).replaceAll('_', ' ');

function Stat({
  label,
  value,
  note,
  alert = false,
}: {
  label: string;
  value: string;
  note?: string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-medium tabular-nums ${alert ? 'text-destructive' : ''}`}>
        {value}
      </p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Bar({ share }: { share: number }) {
  const width = Math.round(Math.min(Math.max(share, 0), 1) * 100);
  return (
    <span className="me-2 inline-block h-1.5 w-8 overflow-hidden rounded-full bg-muted align-middle">
      <span className="block h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">{children}</CardContent>
    </Card>
  );
}

/**
 * Staff's Tracking health page (00632): a red line when the scraping
 * provider refuses tasks for credits, its card with the balance staff enter
 * after a top-up, today's run per brand (problems first), the last run per
 * time zone, the database's size and the alerts e-mailed to staff.
 */
export function TrackingHealthView({ health }: { health: TrackingHealth | null }) {
  const t = useTranslations('staffTrackingHealth');
  const provider = health ? readable(health.provider) : null;
  const runs = health ? readable(health.runs) : null;
  const database = health ? readable(health.database) : null;
  const now = health ? Date.parse(health.generatedAt) : 0;
  const refusing =
    provider?.lastCreditRefusalAt != null &&
    now - Date.parse(provider.lastCreditRefusalAt) <= HOUR_MS;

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

      {health === null ? (
        <p role="alert" className={WARNING}>
          {t('unavailable')}
        </p>
      ) : (
        <>
          {refusing && provider && (
            <p role="alert" className={DANGER}>
              <span className="font-semibold">{t('refusing.title')}</span>{' '}
              {t('refusing.body', {
                count: formatNumber(provider.today.refusedCredits),
                time: formatDateTime(provider.lastCreditRefusalAt!),
              })}
              {provider.lastBalance &&
                ` ${t('refusing.balance', { balance: formatNumber(provider.lastBalance.balance) })}`}
            </p>
          )}
          <ProviderCard provider={provider} settings={health.settings} />
          <RunsCard runs={runs} />
          <ZonesCard runs={runs} />
          <DatabaseCard database={database} />
          <AlertsCard sends={health.sends} />
        </>
      )}
    </div>
  );
}

function ProviderCard({
  provider,
  settings,
}: {
  provider: TrackingProvider | null;
  settings: TrackingAlertSettings;
}) {
  const t = useTranslations('staffTrackingHealth.provider');
  if (!provider) {
    return (
      <Section title={t('title')}>
        <p className="text-muted-foreground">{t('unreadable')}</p>
      </Section>
    );
  }
  const { today } = provider;
  const otherRefusals = today.refusedRateLimit + today.refusedServer + today.refusedOther;
  const low = provider.daysLeft != null && provider.daysLeft < settings.warn_days;
  return (
    <Section title={t('title')}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label={t('refusedCredits')}
          value={formatNumber(today.refusedCredits)}
          note={
            today.firstCreditRefusalAt
              ? t('firstAt', { time: formatDateTime(today.firstCreditRefusalAt) })
              : undefined
          }
          alert={today.refusedCredits > 0}
        />
        <Stat
          label={t('otherRefusals')}
          value={formatNumber(otherRefusals)}
          note={t('otherNote', {
            rateLimit: formatNumber(today.refusedRateLimit),
            server: formatNumber(today.refusedServer),
            other: formatNumber(today.refusedOther),
          })}
        />
        <Stat
          label={t('creditsToday')}
          value={formatNumber(Math.round(today.credits))}
          note={
            provider.averageCredits != null
              ? t('average', { credits: formatNumber(Math.round(provider.averageCredits)) })
              : undefined
          }
        />
        <Stat
          label={t('creditsLeft')}
          value={
            provider.creditsLeft == null
              ? '–'
              : `≈ ${formatNumber(Math.max(Math.round(provider.creditsLeft), 0))}`
          }
          note={
            provider.creditsLeft == null
              ? t('noBalance')
              : provider.creditsLeft <= 0
                ? t('usedUp')
                : provider.daysLeft == null
                  ? t('fromBalance')
                  : t('daysLeft', { days: provider.daysLeft.toFixed(1) })
          }
          alert={low}
        />
      </div>
      <p className="text-muted-foreground">{t('estimate')}</p>
      <SettingsForm settings={settings} />
    </Section>
  );
}

function SettingsForm({ settings }: { settings: TrackingAlertSettings }) {
  const t = useTranslations('staffTrackingHealth.settings');
  const router = useRouter();
  const [balance, setBalance] = useState('');
  const [warnDays, setWarnDays] = useState(String(settings.warn_days));
  const [diskGb, setDiskGb] = useState(String(settings.disk_limit_gb));
  const [recipients, setRecipients] = useState((settings.alert_recipients ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const cleaned = balance.replace(/[\s,.]/g, '');
    setBusy(true);
    setMessage(null);
    try {
      const result = await saveTrackingSettings({
        balance: cleaned === '' ? null : Number(cleaned),
        warnDays: Number(warnDays),
        diskLimitGb: Number(diskGb),
        recipients,
      });
      if (!result.ok) {
        setMessage({ text: t(result.reason), failed: true });
        return;
      }
      setBalance('');
      setMessage({ text: t('saved'), failed: false });
      router.refresh();
    } catch {
      setMessage({ text: t('failed'), failed: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="tracking-balance">{t('balance')}</Label>
          <Input
            id="tracking-balance"
            inputMode="numeric"
            className="w-40"
            value={balance}
            placeholder={
              settings.balance_after_top_up != null
                ? formatNumber(Number(settings.balance_after_top_up))
                : ''
            }
            onChange={(e) => setBalance(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tracking-warn-days">{t('warnDays')}</Label>
          <Input
            id="tracking-warn-days"
            type="number"
            min={1}
            max={MAX_WARN_DAYS}
            className="w-40"
            value={warnDays}
            onChange={(e) => setWarnDays(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="tracking-disk">{t('disk')}</Label>
          <Input
            id="tracking-disk"
            type="number"
            min={1}
            max={MAX_DISK_GB}
            className="w-40"
            value={diskGb}
            onChange={(e) => setDiskGb(e.target.value)}
          />
        </div>
        <div className="min-w-64 flex-1 space-y-1.5">
          <Label htmlFor="tracking-recipients">{t('recipients')}</Label>
          <Input
            id="tracking-recipients"
            type="text"
            inputMode="email"
            autoComplete="off"
            value={recipients}
            placeholder={t('recipientsPlaceholder')}
            onChange={(e) => setRecipients(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" disabled={busy}>
          {t('save')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {(settings.alert_recipients ?? []).length > 0
          ? t('recipientsSaved', { count: (settings.alert_recipients ?? []).length })
          : t('recipientsHint')}
      </p>
      <p className="text-xs text-muted-foreground">
        {settings.topped_up_at
          ? t('lastTopUp', {
              balance: formatNumber(Number(settings.balance_after_top_up ?? 0)),
              time: formatDateTime(settings.topped_up_at),
            })
          : t('hint')}
      </p>
      {message && (
        <p
          role={message.failed ? 'alert' : 'status'}
          className={message.failed ? 'text-destructive' : 'text-muted-foreground'}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}

function StatusBadge({ run }: { run: TrackingRun }) {
  const t = useTranslations('staffTrackingHealth.runs.status');
  if (run.status === 'not_started' || run.status === 'failed') {
    return (
      <Badge variant="destructive" title={run.failedReason ?? undefined}>
        {t(run.status)}
      </Badge>
    );
  }
  if (run.late) return <Badge variant="destructive">{t('late')}</Badge>;
  if (run.status === 'done' && run.missing > 0) {
    return (
      <Badge variant="outline" className={AMBER_BADGE}>
        {t('missing', { count: formatNumber(run.missing) })}
      </Badge>
    );
  }
  if (run.status === 'running' || run.status === 'queued') {
    return (
      <Badge variant="outline" className={AMBER_BADGE}>
        {t(run.status)}
      </Badge>
    );
  }
  return <Badge variant="secondary">{t(run.status)}</Badge>;
}

function ran(run: TrackingRun, t: (key: string) => string): string {
  if (!run.startedAt) return t('notYet');
  const start = clockIn(run.startedAt, run.zone);
  return `${start}–${run.finishedAt ? clockIn(run.finishedAt, run.zone) : ''}`;
}

function RunsCard({ runs }: { runs: TrackingRuns | null }) {
  const t = useTranslations('staffTrackingHealth.runs');
  const [all, setAll] = useState(false);
  if (!runs) {
    return (
      <Section title={t('title')}>
        <p className="text-muted-foreground">{t('unreadable')}</p>
      </Section>
    );
  }
  const { counts, tasks } = runs.summary;
  const problems = runs.rows.filter((r) => r.problem);
  const shown = all ? runs.rows : problems;
  const answeredShare = (r: TrackingRun) =>
    r.planned && r.answered != null ? r.answered / r.planned : 0;

  return (
    <Section title={t('title')}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={t('due')} value={formatNumber(counts.due)} />
        <Stat label={t('done')} value={formatNumber(counts.done)} />
        <Stat label={t('running')} value={formatNumber(counts.running)} />
        <Stat
          label={t('notStarted')}
          value={formatNumber(counts.notStarted)}
          note={t('notStartedNote', { hours: LATE_AFTER_HOURS })}
          alert={counts.notStarted > 0}
        />
        <Stat label={t('failed')} value={formatNumber(counts.failed)} alert={counts.failed > 0} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t('planned')} value={formatNumber(tasks.planned)} />
        <Stat label={t('answered')} value={formatNumber(tasks.answered)} />
        <Stat
          label={t('waiting')}
          value={formatNumber(tasks.waiting)}
          note={t('waitingNote', { count: formatNumber(tasks.waitingOverAnHour) })}
          alert={tasks.waitingOverAnHour > BACKLOG_LIMIT}
        />
        <Stat
          label={t('missing')}
          value={formatNumber(tasks.missing)}
          note={
            tasks.caughtUp ? t('caughtUpNote', { count: formatNumber(tasks.caughtUp) }) : undefined
          }
          alert={tasks.missing > 0}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground">{runs.rows.length ? t('noProblems') : t('none')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('brand')}</TableHead>
              <TableHead>{t('ran')}</TableHead>
              <TableHead className="text-end">{t('answeredColumn')}</TableHead>
              <TableHead className="text-end">{t('waitingColumn')}</TableHead>
              <TableHead className="text-end">{t('missingColumn')}</TableHead>
              <TableHead>{t('statusColumn')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((run) => (
              <TableRow key={run.brandId}>
                <TableCell>
                  <div>{run.brandName}</div>
                  <div className="text-xs text-muted-foreground">{place(run.zone)}</div>
                </TableCell>
                <TableCell className="tabular-nums">{ran(run, t)}</TableCell>
                <TableCell className="text-end tabular-nums">
                  {run.planned == null ? (
                    '–'
                  ) : (
                    <>
                      <Bar share={answeredShare(run)} />
                      {formatNumber(run.answered ?? 0)} / {formatNumber(run.planned)}
                    </>
                  )}
                </TableCell>
                <TableCell className="text-end tabular-nums">{formatNumber(run.waiting)}</TableCell>
                <TableCell className="text-end tabular-nums">{formatNumber(run.missing)}</TableCell>
                <TableCell>
                  <StatusBadge run={run} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="text-xs text-muted-foreground">
        {all ? t('showingAll') : t('folded', { count: runs.rows.length - problems.length })}{' '}
        {runs.rows.length > problems.length && (
          <button
            type="button"
            className="text-foreground underline underline-offset-4"
            onClick={() => setAll(!all)}
          >
            {all ? t('problemsOnly') : t('showAll', { count: runs.rows.length })}
          </button>
        )}
      </p>
    </Section>
  );
}

function ZonesCard({ runs }: { runs: TrackingRuns | null }) {
  const t = useTranslations('staffTrackingHealth.zones');
  if (!runs || runs.summary.zones.length === 0) return null;
  return (
    <Section title={t('title')}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('zone')}</TableHead>
            <TableHead className="text-end">{t('brands')}</TableHead>
            <TableHead>{t('start')}</TableHead>
            <TableHead>{t('lastDone')}</TableHead>
            <TableHead>{t('took')}</TableHead>
            <TableHead className="text-end">{t('tasks')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.summary.zones.map((z) => (
            <TableRow key={z.zone}>
              <TableCell>{z.zone}</TableCell>
              <TableCell className="text-end tabular-nums">{formatNumber(z.brands)}</TableCell>
              <TableCell className="tabular-nums">{clockIn(z.dueAt, z.zone)}</TableCell>
              <TableCell className={`tabular-nums ${z.late ? 'text-destructive' : ''}`}>
                {z.lastFinishedAt ? clockIn(z.lastFinishedAt, z.zone) : t('stillRunning')}
              </TableCell>
              <TableCell className="tabular-nums">
                {z.lastFinishedAt ? duration(z.dueAt, z.lastFinishedAt) : '–'}
              </TableCell>
              <TableCell className="text-end tabular-nums">{formatNumber(z.tasks)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">{t('note', { hours: LATE_AFTER_HOURS })}</p>
    </Section>
  );
}

function DatabaseCard({ database }: { database: TrackingDatabase | null }) {
  const t = useTranslations('staffTrackingHealth.database');
  if (!database) {
    return (
      <Section title={t('title')}>
        <p className="text-muted-foreground">{t('unreadable')}</p>
      </Section>
    );
  }
  const growth = (bytes: number | null) =>
    bytes == null ? '–' : `${bytes >= 0 ? '+' : '−'}${formatGb(Math.abs(bytes))}`;
  const share = (bytes: number) => (database.diskBytes > 0 ? bytes / database.diskBytes : 0);
  const rows = [
    { name: 'prompt_results', size: database.tables.results },
    { name: 'prompt_result_citations', size: database.tables.citations },
    { name: t('other'), size: database.tables.other },
  ];
  const full = database.share != null && database.share * 100 >= DISK_WARN_PERCENT;
  return (
    <Section title={t('title')}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('table')}</TableHead>
            <TableHead className="text-end">{t('size')}</TableHead>
            <TableHead className="text-end">{t('rows')}</TableHead>
            <TableHead className="text-end">{t('growth')}</TableHead>
            <TableHead>{t('share')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ name, size }) => (
            <TableRow key={name}>
              <TableCell className={name.includes('_') ? 'font-mono text-xs' : ''}>
                {name}
              </TableCell>
              <TableCell className="text-end tabular-nums">{formatGb(size.bytes)}</TableCell>
              <TableCell className="text-end tabular-nums">
                {size.rows == null ? '–' : formatNumber(size.rows)}
              </TableCell>
              <TableCell className="text-end tabular-nums">{growth(size.growth)}</TableCell>
              <TableCell className="tabular-nums">
                <Bar share={share(size.bytes)} />
                {Math.round(share(size.bytes) * 100)}%
              </TableCell>
            </TableRow>
          ))}
          <TableRow className="font-medium">
            <TableCell>{t('database')}</TableCell>
            <TableCell className="text-end tabular-nums">
              {formatGb(database.database.bytes)}
            </TableCell>
            <TableCell />
            <TableCell className="text-end tabular-nums">
              {growth(database.database.growth)}
            </TableCell>
            <TableCell className={`tabular-nums ${full ? 'text-destructive' : ''}`}>
              {t('ofDisk', {
                percent: Math.round((database.share ?? 0) * 100),
                disk: formatGb(database.diskBytes),
              })}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <p
        className={
          full ? DANGER : database.weeksToFull != null ? WARNING : 'text-xs text-muted-foreground'
        }
      >
        {database.weeksToFull != null
          ? t('weeksToFull', {
              weeks: Math.round(database.weeksToFull),
              percent: DISK_WARN_PERCENT,
            })
          : t('noGrowth', { percent: DISK_WARN_PERCENT })}
      </p>
    </Section>
  );
}

function AlertsCard({ sends }: { sends: Record<string, string> }) {
  const t = useTranslations('staffTrackingHealth.alerts');
  return (
    <Section title={t('title')}>
      <p className="text-muted-foreground">{t('description')}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('when')}</TableHead>
            <TableHead>{t('lastSent')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ALERT_KINDS.map((kind) => (
            <TableRow key={kind}>
              <TableCell className="whitespace-normal">
                {t(`kinds.${kind}`, {
                  hours: LATE_AFTER_HOURS,
                  count: formatNumber(BACKLOG_LIMIT),
                  percent: DISK_WARN_PERCENT,
                })}
              </TableCell>
              <TableCell className="tabular-nums">
                {sends[kind] ? formatDateTime(sends[kind]) : '–'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}
