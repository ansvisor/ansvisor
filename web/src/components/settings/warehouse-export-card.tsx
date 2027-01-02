'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CircleCheck,
  CircleCheckBig,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Send,
  Check,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { CONTACT_SALES_URL, PLANS, type PlanId } from '@/config/plans';
import { siteConfig } from '@/config/site';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  disconnectWarehouseExport,
  getWarehouseExport,
  retryWarehouseExport,
  setWarehouseExportPaused,
  testWarehouseExport,
  writeWarehouseExportDay,
} from '@/lib/actions/warehouse-export';
import {
  WAREHOUSE_BQ_LABEL,
  WAREHOUSE_BQ_TABLES,
  WAREHOUSE_FIRST_DAYS,
  WAREHOUSE_LIST_DAYS,
  failedDays,
  groupFilesByDay,
  lastWrittenDay,
  warehouseBigQueryDayQuery,
  warehouseBigQueryUrl,
  warehouseDayBefore,
  warehouseErrorKey,
  warehouseFileKey,
  warehouseWriteUrl,
  type WarehouseExportView,
  type WarehouseFile,
} from '@/lib/warehouse-export';
import { cn } from '@/lib/utils';
import { InfoTip } from './info-tip';
import { useReportIntegration } from './integration-status';
import { WarehouseExportDialog } from './warehouse-export-dialog';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

/** Its key on Settings › Integrations: ?integration=, its card and its report. */
export const WAREHOUSE_EXPORT_KEY = 'warehouse-export';

/** The column guide (docs/guides/warehouse-export.mdx) and the sample files (public/samples). */
const COLUMN_GUIDE_URL = `${siteConfig.links.docs}/guides/warehouse-export`;
const SAMPLE_NDJSON = '/samples/warehouse-export-answers.ndjson';
const SAMPLE_CSV = '/samples/warehouse-export-answers.csv';
const READERS = ['Snowflake', 'BigQuery', 'Databricks', 'Redshift', 'Looker', 'Power BI'];

type Read =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'forbidden' }
  | { state: 'locked'; plan: PlanId }
  | { state: 'ready'; view: WarehouseExportView };

const bold = (chunks: ReactNode) => <b className="font-semibold text-foreground">{chunks}</b>;

/** A size as people read it: "5.4 MB", "820 KB". */
function useSize() {
  const format = useFormatter();
  return (bytes: number) => {
    const gb = bytes / 1024 ** 3;
    if (gb >= 1) return `${format.number(gb, { maximumFractionDigits: 1 })} GB`;
    const mb = bytes / 1024 ** 2;
    if (mb >= 1) return `${format.number(mb, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
    return `${format.number(Math.max(1, Math.round(bytes / 1024)))} KB`;
  };
}

function Box({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
  'data-slot'?: string;
}) {
  return (
    <div className={cn('rounded-xl border bg-card p-4', className)} {...rest}>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-start gap-3 py-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}

const Mono = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all">{children}</code>
);

/** What each day's files hold, with the samples and the column guide. */
function WhatsInside() {
  const t = useTranslations('settings.warehouseExport.what');
  const link =
    'inline-flex items-center gap-1 text-xs font-medium underline-offset-4 hover:underline';
  return (
    <section className="space-y-2.5" data-slot="warehouse-what">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        {t('title')}
        <InfoTip label={t('title')} text={[t('tip1'), t('tip2'), t('tip3')]} />
      </h3>
      <ul className="space-y-1.5 text-sm text-muted-foreground">
        {(['answers', 'scores', 'others', 'searches', 'summary'] as const).map((k) => (
          <li key={k} className="flex items-start gap-2">
            <Check
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
            <span>{t.rich(k, { b: bold })}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-4 pt-1">
        <a href={SAMPLE_NDJSON} download className={link}>
          <FileText className="h-3.5 w-3.5" aria-hidden />
          {t('sampleNdjson')}
        </a>
        <a href={SAMPLE_CSV} download className={link}>
          <FileText className="h-3.5 w-3.5" aria-hidden />
          {t('sampleCsv')}
        </a>
        <a href={COLUMN_GUIDE_URL} target="_blank" rel="noopener noreferrer" className={link}>
          {t('columnGuide')}
          <ExternalLink className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
        </a>
      </div>
    </section>
  );
}

function Readers({ locked }: { locked: boolean }) {
  const t = useTranslations('settings.warehouseExport.readers');
  return (
    <section className="space-y-2" data-slot="warehouse-readers">
      <h3 className="text-sm font-semibold">{t('title')}</h3>
      <p className="text-sm text-muted-foreground">{locked ? t('lockedBody') : t('body')}</p>
      <div className="flex flex-wrap gap-1.5">
        {READERS.map((r) => (
          <Badge key={r} variant="outline" className="font-normal">
            {r}
          </Badge>
        ))}
      </div>
    </section>
  );
}

/**
 * Settings › Integrations › Data warehouse export (00645, scale plan PR 18,
 * approved mockup 2026-12-17): its panel in the drawer. Locked with Contact
 * sales on a plan without it; for the workspace's Admins, connect a bucket,
 * then the last file, where it goes and the last 30 days' files, a failure
 * and what to check. It reports its state to its card.
 */
export function WarehouseExportCard() {
  const t = useTranslations('settings.warehouseExport');
  const tCards = useTranslations('settings.integrationCards');
  const format = useFormatter();
  const caught = useCaughtErrorText();
  const size = useSize();
  const [read, setRead] = useState<Read>({ state: 'loading' });
  const [dialog, setDialog] = useState(false);
  const [pastDay, setPastDay] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [brandFilter, setBrandFilter] = useState('all');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getWarehouseExport();
      if (res.ok) setRead({ state: 'ready', view: res.view });
      else if (res.failure === 'locked') setRead({ state: 'locked', plan: res.requiredPlan });
      else if (res.failure === 'forbidden') setRead({ state: 'forbidden' });
      else setRead({ state: 'failed' });
    } catch {
      setRead({ state: 'failed' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const view = read.state === 'ready' ? read.view : null;
  const connection = view?.connection ?? null;
  const files = useMemo(() => view?.files ?? [], [view]);
  const last = useMemo(() => lastWrittenDay(files), [files]);
  const today = warehouseDayBefore(0);

  // While files wait to be written, look again every half minute.
  const waiting = files.some((f) => f.status === 'queued' || f.status === 'writing');
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [waiting, load]);

  const dayLabel = (day: string) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  const timeLabel = (iso: string) =>
    format.dateTime(new Date(iso), { hour: '2-digit', minute: '2-digit' });
  const whenLabel = (iso: string) =>
    iso.slice(0, 10) === today
      ? t('status.today', { time: timeLabel(iso) })
      : `${dayLabel(iso.slice(0, 10))}, ${timeLabel(iso)}`;

  // The card's state on the page.
  const failing = connection?.status === 'failed';
  useReportIntegration(
    WAREHOUSE_EXPORT_KEY,
    read.state === 'loading'
      ? { state: 'checking' }
      : read.state === 'failed'
        ? { state: 'unavailable' }
        : read.state === 'locked'
          ? { state: 'locked', label: tCards('status.planNeeded', { plan: PLANS[read.plan].name }) }
          : read.state === 'forbidden'
            ? { state: 'checking' }
            : !connection
              ? { state: 'not_connected' }
              : connection.status === 'paused'
                ? { state: 'off', meta: t('card.paused') }
                : failing
                  ? {
                      state: 'attention',
                      meta: last
                        ? connection.provider === 'bigquery'
                          ? t('card.lastLoad', { day: dayLabel(last.day) })
                          : t('card.lastFile', { day: dayLabel(last.day) })
                        : null,
                    }
                  : {
                      state: 'connected',
                      meta: last
                        ? t('card.connected', {
                            url: warehouseWriteUrl(connection, view?.organizationId ?? ''),
                            when: whenLabel(last.writtenAt),
                          })
                        : warehouseWriteUrl(connection, view?.organizationId ?? ''),
                    },
  );

  const act = async (name: string, run: () => Promise<{ ok: boolean }>, success: string) => {
    setBusy(name);
    try {
      const res = await run();
      if (res.ok) toast.success(success);
      else toast.error(t('toasts.failed'));
      await load();
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy('test');
    try {
      const res = await testWarehouseExport();
      if (res.ok)
        toast.success(
          connection?.provider === 'bigquery'
            ? t('toasts.checkOk', { dataset: warehouseWriteUrl(connection, '') })
            : t('toasts.testOk', { url: res.url }),
        );
      else if ('error' in res)
        toast.error(t(warehouseErrorKey(res.error, connection?.provider ?? 's3')));
      else toast.error(t('toasts.failed'));
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setBusy(null);
    }
  };

  const retryFile = (file: WarehouseFile) =>
    act(
      `retry-${file.brandId}-${file.day}`,
      () => writeWarehouseExportDay({ day: file.day, brandId: file.brandId }),
      connection?.provider === 'bigquery'
        ? t('toasts.queuedBq', { count: 1 })
        : t('toasts.queued', { count: 1 }),
    );

  if (read.state === 'loading') {
    return (
      <div className="space-y-3" data-slot="warehouse-loading">
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  if (read.state === 'failed') {
    return <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>;
  }

  if (read.state === 'forbidden') {
    return <p className="text-sm text-muted-foreground">{t('forbidden')}</p>;
  }

  if (read.state === 'locked') {
    const plan = PLANS[read.plan].name;
    return (
      <div className="space-y-5" data-slot="warehouse-locked">
        <Box className="flex flex-col items-start gap-3">
          <Crown className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden />
          <div>
            <p className="font-medium">{t('locked.title', { plan })}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('locked.body')}</p>
          </div>
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants()}
          >
            {t('locked.contactSales')}
          </a>
        </Box>
        <WhatsInside />
        <Readers locked />
      </div>
    );
  }

  const v = read.view;
  const brandName = new Map(v.brands.map((b) => [b.id, b.name]));
  const brandSlug = new Map(v.brands.map((b) => [b.id, b.slug]));

  if (!connection) {
    return (
      <div className="space-y-5" data-slot="warehouse-not-connected">
        <Box className="space-y-3">
          <div>
            <p className="font-medium">{t('intro.title')}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t('intro.body')}</p>
          </div>
          <ul className="space-y-1.5 text-sm">
            {(['point1', 'point2', 'point3'] as const).map((k) => (
              <li key={k} className="flex items-start gap-2">
                <CircleCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
                {t(`intro.${k}`)}
              </li>
            ))}
          </ul>
          <Button onClick={() => setDialog(true)}>{t('intro.connect')}</Button>
        </Box>
        <WhatsInside />
        <Readers locked={false} />
        <WarehouseExportDialog open={dialog} onOpenChange={setDialog} view={v} onSaved={load} />
      </div>
    );
  }

  const s3 = connection.provider === 's3';
  const bq = connection.provider === 'bigquery';
  const bucketUrl = warehouseWriteUrl(connection, v.organizationId);
  const account = s3
    ? (v.awsAccountId ?? '—')
    : bq
      ? (v.bigqueryServiceAccount ?? v.gcsServiceAccount ?? '—')
      : (v.gcsServiceAccount ?? '—');
  const consoleUrl = bq
    ? warehouseBigQueryUrl(connection.project ?? '', connection.dataset ?? '')
    : null;
  const missedDays = failedDays(files, today);
  const sentBrands = connection.brandIds
    ? v.brands.filter((b) => connection.brandIds!.includes(b.id))
    : v.brands;
  const exampleBrand = sentBrands[0] ?? v.brands[0];
  const exampleKey = warehouseFileKey({
    prefix: '',
    day: last?.day ?? today,
    brandSlug: exampleBrand?.slug ?? 'brand',
    format: connection.format,
  });
  const filtered = brandFilter === 'all' ? files : files.filter((f) => f.brandId === brandFilter);
  const groups = groupFilesByDay(
    filtered,
    sentBrands.map((b) => b.id),
  );
  const shownGroups = showAll ? groups : groups.slice(0, WAREHOUSE_FIRST_DAYS);
  const fileUrl = (f: WarehouseFile) =>
    bq
      ? warehouseBigQueryDayQuery({
          project: connection.project ?? '',
          dataset: connection.dataset ?? '',
          day: f.day,
          brandId: f.brandId,
        })
      : `${bucketUrl}${warehouseFileKey({ prefix: '', day: f.day, brandSlug: brandSlug.get(f.brandId) ?? f.brandId, format: connection.format })}`;

  const statusBadge = (f: WarehouseFile) => {
    const tone = {
      written: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
      failed: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
      empty: 'text-muted-foreground',
      queued: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
      writing: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
    }[f.status];
    const label = {
      written: bq ? t('files.statusLoaded') : t('files.statusWritten'),
      failed: t('files.statusFailed'),
      empty: t('files.statusEmpty'),
      queued: t('files.statusQueued'),
      writing: bq ? t('files.statusLoading') : t('files.statusWriting'),
    }[f.status];
    return (
      <Badge
        variant="outline"
        className={tone}
        title={
          f.status === 'failed' && f.error
            ? t(warehouseErrorKey(f.error, connection.provider))
            : undefined
        }
      >
        {label}
      </Badge>
    );
  };

  return (
    <div className="space-y-4" data-slot="warehouse-connected">
      {failing ? (
        <Box
          data-slot="warehouse-failed"
          className="space-y-3 border-red-500/30 bg-red-500/5 dark:bg-red-500/10"
        >
          <p className="flex items-start gap-2 font-medium text-red-800 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {bq
              ? t('failed.titleBq', { days: missedDays.length })
              : t('failed.title', { days: missedDays.length })}
          </p>
          {connection.lastError && (
            <p className="text-sm text-red-800/90 dark:text-red-300/90">
              {t(warehouseErrorKey(connection.lastError, connection.provider))}{' '}
              <Mono>{bucketUrl}</Mono>
            </p>
          )}
          <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
            {bq ? (
              <>
                <li>{t('failed.bqCheck1', { account })}</li>
                <li>{t('failed.bqCheckLabel', { label: WAREHOUSE_BQ_LABEL })}</li>
                <li>{t('failed.bqCheck2')}</li>
              </>
            ) : s3 ? (
              <>
                <li>{t('failed.s3Check1', { account })}</li>
                <li>{t('failed.s3Check2')}</li>
              </>
            ) : (
              <>
                <li>{t('failed.gcsCheck1', { account })}</li>
                <li>{t('failed.gcsCheckCondition')}</li>
                <li>{t('failed.gcsCheck2')}</li>
              </>
            )}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy !== null}
              onClick={() => act('retry', retryWarehouseExport, t('toasts.retrying'))}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              {t('failed.tryAgain')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialog(true)}>
              {t('failed.checkSetup')}
            </Button>
          </div>
          {missedDays.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t(bq ? 'failed.catchUpBq' : 'failed.catchUp', {
                days: format.list(missedDays.map(dayLabel), { type: 'conjunction' }),
                count: missedDays.length,
              })}
            </p>
          )}
        </Box>
      ) : (
        <Box data-slot="warehouse-status">
          <Row label={bq ? t('status.lastLoad') : t('status.lastFile')}>
            {last ? (
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CircleCheck className="h-4 w-4" aria-hidden />
                  {whenLabel(last.writtenAt)}
                </span>
                <span className="text-muted-foreground">
                  ·{' '}
                  {bq
                    ? t('status.lastLoadValue', {
                        brands: last.brands,
                        rows: format.number(last.answers),
                      })
                    : t('status.lastFileValue', {
                        brands: last.brands,
                        answers: format.number(last.answers),
                        size: size(last.bytes),
                      })}
                </span>
              </span>
            ) : (
              <span className="text-muted-foreground">
                {bq ? t('status.noLoadYet') : t('status.noFileYet')}
              </span>
            )}
          </Row>
          <Row label={t('status.nextRun')}>
            {connection.status === 'paused' ? (
              <span className="text-muted-foreground">
                {bq ? t('status.pausedValueBq') : t('status.pausedValue')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                {t('status.nextRunValue')}
                <InfoTip
                  label={t('status.nextRun')}
                  text={
                    bq
                      ? [t('status.nextRunTipBq1'), t('status.nextRunTipBq2')]
                      : [t('status.nextRunTip1'), t('status.nextRunTip2')]
                  }
                />
              </span>
            )}
          </Row>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={sendTest}>
              {bq ? (
                <CircleCheckBig className="h-4 w-4" aria-hidden />
              ) : (
                <Send className="h-4 w-4" aria-hidden />
              )}
              {bq ? t('status.checkDataset') : t('status.sendTest')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPastDay(true)}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              {t('status.writePastDay')}
            </Button>
            {consoleUrl && (
              <a
                href={consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: 'sm', variant: 'ghost' })}
              >
                {t('status.openBigQuery')}
                <ExternalLink className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
              </a>
            )}
          </div>
        </Box>
      )}

      <Box data-slot="warehouse-where">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('where.title')}</h3>
          <Button size="sm" variant="outline" onClick={() => setDialog(true)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden />
            {t('where.edit')}
          </Button>
        </div>
        {bq ? (
          <>
            <Row label={t('where.dataset')}>
              <span className="flex flex-wrap items-center gap-1.5">
                {t('dialog.bigquery')} <Mono>{bucketUrl}</Mono>
              </span>
            </Row>
            <Row label={t('where.tables')}>
              <span className="flex flex-wrap items-center gap-1.5">
                {WAREHOUSE_BQ_TABLES.map((table) => (
                  <Mono key={table}>{table}</Mono>
                ))}
                <InfoTip
                  label={t('where.tables')}
                  text={[t('where.tablesTip1'), t('where.tablesTip2')]}
                />
                <span className="basis-full text-xs text-muted-foreground">
                  {t('where.tablesNote')}
                </span>
              </span>
            </Row>
          </>
        ) : (
          <Row label={t('where.bucket')}>
            <span className="flex flex-wrap items-center gap-1.5">
              {s3 ? t('dialog.s3') : t('dialog.gcs')} <Mono>{bucketUrl}</Mono>
            </span>
          </Row>
        )}
        <Row label={t('where.access')}>
          <span className="font-mono text-xs break-all">{s3 ? connection.roleArn : account}</span>
        </Row>
        {bq && (
          <Row label={t('where.ownership')}>
            {connection.lastError === 'dataset_not_verified' ? (
              <Badge
                variant="outline"
                className="border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400"
              >
                {t('where.notVerified')}
              </Badge>
            ) : (
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  <CircleCheck className="h-3 w-3" aria-hidden />
                  {t('where.verified')}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {t.rich('where.verifiedBy', {
                    label: WAREHOUSE_BQ_LABEL,
                    mono: (chunks) => <span className="font-mono">{chunks}</span>,
                  })}
                </span>
              </span>
            )}
          </Row>
        )}
        {!bq && (
          <Row label={t('where.format')}>
            <span className="inline-flex items-center gap-1">
              {connection.format === 'csv' ? t('where.formatCsv') : t('where.formatNdjson')}
              <InfoTip
                label={t('where.format')}
                text={
                  connection.format === 'csv'
                    ? [t('where.formatTipCsv1'), t('where.formatTipCsv2')]
                    : [t('where.formatTipNdjson1'), t('where.formatTipNdjson2')]
                }
              />
            </span>
          </Row>
        )}
        <Row label={t('where.brands')}>
          {connection.brandIds ? (
            t('where.someBrands', { count: sentBrands.length })
          ) : (
            <>
              {t('where.allBrands', { count: v.brands.length })}{' '}
              <span className="text-xs text-muted-foreground">{t('where.allBrandsNote')}</span>
            </>
          )}
        </Row>
        {!bq && (
          <Row label={t('where.files')}>
            <span className="flex items-start gap-1">
              <Mono>…/{exampleKey}</Mono>
              <InfoTip
                label={t('where.files')}
                text={[t('where.filesTip1'), t('where.filesTip2')]}
              />
            </span>
          </Row>
        )}
      </Box>

      <section className="space-y-2" data-slot="warehouse-files">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            {bq ? t('files.titleBq') : t('files.title')}
            <InfoTip
              label={bq ? t('files.titleBq') : t('files.title')}
              text={
                bq
                  ? [t('files.tipBq1'), t('files.tipBq2'), t('files.tipBq3')]
                  : [t('files.tip1'), t('files.tip2'), t('files.tip3')]
              }
            />
          </h3>
          <Select value={brandFilter} onValueChange={(val) => val && setBrandFilter(val)}>
            <SelectTrigger className="h-8 w-44" aria-label={t('files.brandFilter')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('files.allBrands')}</SelectItem>
              {sentBrands.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {groups.length === 0 ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">
            {bq ? t('files.noneBq') : t('files.none')}
          </p>
        ) : (
          <div className={cn('overflow-hidden rounded-xl border', TABLE_SURFACE)}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-start font-medium">{t('files.brand')}</th>
                  <th className="px-3 py-2 text-end font-medium">
                    {bq ? t('files.rows') : t('files.answers')}
                  </th>
                  {!bq && <th className="px-3 py-2 text-end font-medium">{t('files.size')}</th>}
                  <th className="px-3 py-2 text-start font-medium">{t('files.status')}</th>
                  <th className="w-10 px-2 py-2">
                    <span className="sr-only">
                      {bq ? t('files.copyQuery') : t('files.copyPath')}
                    </span>
                  </th>
                </tr>
              </thead>
              {shownGroups.map((g) => (
                <tbody key={g.day}>
                  <tr className="bg-muted/50">
                    <td colSpan={bq ? 4 : 5} className="px-3 py-1.5 text-xs">
                      <span className="font-semibold">
                        {g.day === today
                          ? t('files.dayToday', { day: dayLabel(g.day) })
                          : dayLabel(g.day)}
                      </span>
                      <span className="text-muted-foreground">
                        {' · '}
                        {g.writtenAt && !g.failed
                          ? t(bq ? 'files.loaded' : 'files.written', {
                              time: timeLabel(g.writtenAt),
                            })
                          : bq
                            ? t('files.notLoaded')
                            : t('files.notWritten')}
                      </span>
                    </td>
                  </tr>
                  {g.files.map((f) => {
                    const blank = f.status !== 'written';
                    return (
                      <tr key={`${f.brandId}-${f.day}`} className="border-t">
                        <td className="px-3 py-2">{brandName.get(f.brandId) ?? '—'}</td>
                        <td className="px-3 py-2 text-end tabular-nums">
                          {blank ? '—' : format.number(f.rowCount)}
                        </td>
                        {!bq && (
                          <td className="px-3 py-2 text-end tabular-nums">
                            {blank ? '—' : size(f.byteSize)}
                          </td>
                        )}
                        <td className="px-3 py-2">{statusBadge(f)}</td>
                        <td className="px-2 py-2 text-end">
                          {f.status === 'written' && <CopyPath url={fileUrl(f)} query={bq} />}
                          {f.status === 'failed' && (
                            <button
                              type="button"
                              aria-label={bq ? t('files.retryBq') : t('files.retry')}
                              title={bq ? t('files.retryBq') : t('files.retry')}
                              disabled={busy !== null}
                              onClick={() => retryFile(f)}
                              className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
            <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
              {!showAll && groups.length > WAREHOUSE_FIRST_DAYS ? (
                <button
                  type="button"
                  onClick={() => setShowAll(true)}
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {t('files.showOlder')}
                </button>
              ) : (
                <span />
              )}
              <span>{t('files.last30')}</span>
            </div>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        {connection.status === 'paused' ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              act('resume', () => setWarehouseExportPaused(false), t('toasts.resumed'))
            }
          >
            <Play className="h-4 w-4" aria-hidden />
            {t('footer.resume')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => act('pause', () => setWarehouseExportPaused(true), t('toasts.paused'))}
          >
            <Pause className="h-4 w-4" aria-hidden />
            {t('footer.pause')}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="text-red-700 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
          onClick={() => setConfirmDisconnect(true)}
        >
          {t('footer.disconnect')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {bq ? t('footer.noteBq') : t('footer.note')}
        </span>
      </div>

      <WarehouseExportDialog open={dialog} onOpenChange={setDialog} view={v} onSaved={load} />
      <PastDayDialog
        open={pastDay}
        onOpenChange={setPastDay}
        brands={sentBrands}
        bigQuery={bq}
        onWritten={load}
      />
      <Dialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('footer.confirmTitle')}</DialogTitle>
            <DialogDescription>
              {bq ? t('footer.confirmBodyBq') : t('footer.confirmBody')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmDisconnect(false)}>
              {t('footer.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={async () => {
                setConfirmDisconnect(false);
                await act('disconnect', disconnectWarehouseExport, t('toasts.disconnected'));
              }}
            >
              {t('footer.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Copy a file's path, or on BigQuery a query for the brand's day. */
function CopyPath({ url, query = false }: { url: string; query?: boolean }) {
  const t = useTranslations('settings.warehouseExport.files');
  const [copied, setCopied] = useState(false);
  const label = query ? t('copyQuery') : t('copyPath');
  return (
    <button
      type="button"
      aria-label={label}
      title={copied ? (query ? t('queryCopied') : t('copied')) : label}
      onClick={async () => {
        await navigator.clipboard.writeText(url).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden />
      )}
    </button>
  );
}

/** "Write a past day…": a day of the last 30, for every brand or one. */
function PastDayDialog({
  open,
  onOpenChange,
  brands,
  bigQuery,
  onWritten,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brands: { id: string; name: string }[];
  bigQuery: boolean;
  onWritten: () => void;
}) {
  const t = useTranslations('settings.warehouseExport');
  const caught = useCaughtErrorText();
  const [day, setDay] = useState<string | null>(warehouseDayBefore(1));
  const [brand, setBrand] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDay(warehouseDayBefore(1));
    setBrand('all');
    setError(null);
  }, [open]);

  const write = async () => {
    if (!day) return;
    setBusy(true);
    setError(null);
    try {
      const res = await writeWarehouseExportDay({ day, brandId: brand === 'all' ? null : brand });
      if (res.ok) {
        toast.success(
          bigQuery
            ? t('toasts.queuedBq', { count: res.queued })
            : t('toasts.queued', { count: res.queued }),
        );
        onOpenChange(false);
        onWritten();
      } else if ('error' in res) {
        setError(
          res.error === 'gcs_replace'
            ? t('pastDay.gcsReplace')
            : res.error === 'range'
              ? t('pastDay.range')
              : t('pastDay.noBrands'),
        );
      } else {
        setError(t('toasts.failed'));
      }
    } catch (err) {
      setError(caught(err, t('toasts.failed')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('pastDay.title')}</DialogTitle>
          <DialogDescription>
            {bigQuery ? t('pastDay.descriptionBq') : t('pastDay.description')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="warehouse-past-day">{t('pastDay.day')}</Label>
            <DatePicker
              id="warehouse-past-day"
              value={day}
              onChange={setDay}
              min={warehouseDayBefore(WAREHOUSE_LIST_DAYS)}
              max={warehouseDayBefore(0)}
              className="w-full"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="warehouse-past-brand">{t('pastDay.brand')}</Label>
            <Select value={brand} onValueChange={(val) => val && setBrand(val)}>
              <SelectTrigger id="warehouse-past-brand" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('pastDay.allBrands')}</SelectItem>
                {brands.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('pastDay.cancel')}
          </Button>
          <Button onClick={write} disabled={!day || busy}>
            {t('pastDay.write')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
