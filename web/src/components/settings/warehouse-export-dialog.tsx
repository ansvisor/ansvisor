'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { saveWarehouseExport, testWarehouseExport } from '@/lib/actions/warehouse-export';
import {
  WAREHOUSE_BQ_LABEL,
  WAREHOUSE_BUCKET_PLACEHOLDER,
  WAREHOUSE_S3_REGIONS,
  cleanWarehousePrefix,
  warehouseBigQueryLabelCommand,
  warehouseErrorKey,
  warehouseGcsCondition,
  warehouseS3Policy,
  warehouseWriteUrl,
  type WarehouseErrorCode,
  type WarehouseExportView,
  type WarehouseFormat,
  type WarehouseProvider,
} from '@/lib/warehouse-export';
import { cn } from '@/lib/utils';
import { InfoTip } from './info-tip';

const bold = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

/** A value the customer pastes in their console, with its copy button. */
export function CopyBox({ value, label }: { value: string; label?: string }) {
  const t = useTranslations('settings.warehouseExport.dialog');
  const [copied, setCopied] = useState(false);
  return (
    <span className="mt-1.5 flex items-start gap-2 rounded-md border bg-muted/50 px-2.5 py-1.5">
      <code className="min-w-0 flex-1 font-mono text-xs break-all">{value}</code>
      <button
        type="button"
        aria-label={label ?? t('copy')}
        title={copied ? t('copied') : t('copy')}
        onClick={async () => {
          await navigator.clipboard.writeText(value).catch(() => {});
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden />
        )}
      </button>
    </span>
  );
}

/** A choice drawn as a card with a round mark (the provider, the format, the brands). */
function Choice({
  picked,
  onPick,
  title,
  hint,
  name,
  value,
}: {
  picked: boolean;
  onPick: () => void;
  title: string;
  hint: string;
  name: string;
  value: string;
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-start transition-colors hover:border-foreground/25',
        picked && 'border-foreground/40 bg-muted/40',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={picked}
        onChange={onPick}
        className="mt-1 accent-foreground"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

function StepTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold">
      <span
        aria-hidden
        className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[11px] text-background"
      >
        {n}
      </span>
      {children}
    </h3>
  );
}

type Test =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'ok'; url: string }
  | { state: 'fail'; error: WarehouseErrorCode };

/**
 * The connect dialog (approved mockup 04/05; BigQuery, mockup 2026-12-24):
 * where the data goes, how Ansvisor may add it (an S3 role with our account
 * and the workspace's External ID, our GCS service account with Storage
 * Object Creator, or the same account with BigQuery Data Editor on a dataset
 * labelled with the workspace's id), what to send. Save waits for a test
 * (a file written, or the dataset checked) with the fields as they are.
 */
export function WarehouseExportDialog({
  open,
  onOpenChange,
  view,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: WarehouseExportView;
  onSaved: () => void;
}) {
  const t = useTranslations('settings.warehouseExport');
  const td = useTranslations('settings.warehouseExport.dialog');
  const caught = useCaughtErrorText();
  const saved = view.connection;
  const editing = Boolean(saved);

  const [provider, setProvider] = useState<WarehouseProvider>(saved?.provider ?? 's3');
  const [bucket, setBucket] = useState(saved?.bucket ?? '');
  const [prefix, setPrefix] = useState(saved?.prefix ?? '');
  const [region, setRegion] = useState(saved?.region ?? 'eu-west-1');
  const [roleArn, setRoleArn] = useState(saved?.roleArn ?? '');
  const [project, setProject] = useState(saved?.project ?? '');
  const [dataset, setDataset] = useState(saved?.dataset ?? '');
  const [format, setFormat] = useState<WarehouseFormat>(saved?.format ?? 'ndjson');
  const [pick, setPick] = useState(Boolean(saved?.brandIds));
  const [brandIds, setBrandIds] = useState<string[]>(
    saved?.brandIds ?? view.brands.map((b) => b.id),
  );
  const [backfill, setBackfill] = useState(true);
  const [test, setTest] = useState<Test>({ state: 'idle' });
  const [saving, setSaving] = useState(false);

  // Each time it opens, it starts from the saved connection.
  useEffect(() => {
    if (!open) return;
    setProvider(saved?.provider ?? 's3');
    setBucket(saved?.bucket ?? '');
    setPrefix(saved?.prefix ?? '');
    setRegion(saved?.region ?? 'eu-west-1');
    setRoleArn(saved?.roleArn ?? '');
    setProject(saved?.project ?? '');
    setDataset(saved?.dataset ?? '');
    setFormat(saved?.format ?? 'ndjson');
    setPick(Boolean(saved?.brandIds));
    setBrandIds(saved?.brandIds ?? view.brands.map((b) => b.id));
    setBackfill(true);
    setTest({ state: 'idle' });
  }, [open, saved, view.brands]);

  // A test is for the fields it was written with: a change asks for another.
  const where = `${provider}|${bucket}|${prefix}|${region}|${roleArn}|${project}|${dataset}`;
  useEffect(() => {
    setTest({ state: 'idle' });
  }, [where]);

  const connection = () =>
    provider === 'bigquery'
      ? { provider, bucket: '', prefix: '', project: project.trim(), dataset: dataset.trim() }
      : {
          provider,
          bucket: bucket.trim(),
          prefix: cleanWarehousePrefix(prefix),
          ...(provider === 's3' ? { region: region.trim(), roleArn: roleArn.trim() } : {}),
        };

  const runTest = async () => {
    setTest({ state: 'running' });
    try {
      const res = await testWarehouseExport(connection());
      if (res.ok) setTest({ state: 'ok', url: res.url });
      else if ('error' in res) setTest({ state: 'fail', error: res.error });
      else setTest({ state: 'fail', error: 'write_failed' });
    } catch (err) {
      setTest({ state: 'idle' });
      toast.error(caught(err, t('toasts.failed')));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await saveWarehouseExport({
        ...connection(),
        format,
        brandIds: pick ? brandIds : null,
        backfill,
      });
      if (res.ok) {
        toast.success(editing ? t('toasts.updated') : t('toasts.saved'));
        onOpenChange(false);
        onSaved();
      } else if ('error' in res) {
        setTest({ state: 'fail', error: res.error });
      } else {
        toast.error(t('toasts.failed'));
      }
    } catch (err) {
      toast.error(caught(err, t('toasts.failed')));
    } finally {
      setSaving(false);
    }
  };

  const s3 = provider === 's3';
  const bq = provider === 'bigquery';
  const bqProject = project.trim();
  const bqDataset = dataset.trim();
  const bqTable = (table: string) => `${bqProject || 'project'}.${bqDataset || 'dataset'}.${table}`;
  const notOnServer = td('notOnServer');
  const regions = WAREHOUSE_S3_REGIONS.includes(region as (typeof WAREHOUSE_S3_REGIONS)[number])
    ? WAREHOUSE_S3_REGIONS
    : [region, ...WAREHOUSE_S3_REGIONS];
  const toggleBrand = (id: string, on: boolean) =>
    setBrandIds((ids) => (on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id)));
  const canSave = test.state === 'ok' && !saving && (!pick || brandIds.length > 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>
            {bq
              ? editing
                ? td('titleEditBq')
                : td('titleNewBq')
              : editing
                ? td('titleEdit')
                : td('titleNew')}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {bq ? td('descriptionBq') : td('description')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4" data-slot="warehouse-dialog">
          <section className="space-y-2.5">
            <StepTitle n={1}>{bq ? td('step1Bq') : td('step1')}</StepTitle>
            <div className="grid gap-2 sm:grid-cols-3">
              <Choice
                name="warehouse-provider"
                value="s3"
                picked={s3}
                onPick={() => setProvider('s3')}
                title={td('s3')}
                hint={td('s3Hint')}
              />
              <Choice
                name="warehouse-provider"
                value="gcs"
                picked={provider === 'gcs'}
                onPick={() => setProvider('gcs')}
                title={td('gcs')}
                hint={td('gcsHint')}
              />
              <Choice
                name="warehouse-provider"
                value="bigquery"
                picked={bq}
                onPick={() => setProvider('bigquery')}
                title={td('bigquery')}
                hint={td('bigqueryHint')}
              />
            </div>
          </section>

          <section className="space-y-3">
            <StepTitle n={2}>
              {bq ? td('step2Bq') : td('step2')}
              <InfoTip
                label={bq ? td('step2Bq') : td('step2')}
                text={
                  bq
                    ? [td('bqTip1'), td('bqTip2'), td('bqTip3'), td('bqTip4')]
                    : s3
                      ? [td('s3Tip1'), td('s3Tip2'), td('s3Tip3')]
                      : [td('gcsTip1'), td('gcsTip2'), td('gcsTip4'), td('gcsTip3')]
                }
              />
            </StepTitle>
            {bq ? (
              <BigQueryAccess
                project={project}
                dataset={dataset}
                onProject={setProject}
                onDataset={setDataset}
                table={bqTable}
                organizationId={view.organizationId}
                serviceAccount={view.bigqueryServiceAccount ?? notOnServer}
              />
            ) : (
              <>
                <div className={cn('grid gap-3', s3 && 'sm:grid-cols-2')}>
                  <div className="space-y-1.5">
                    <Label htmlFor="warehouse-bucket">{td('bucketName')}</Label>
                    <Input
                      id="warehouse-bucket"
                      value={bucket}
                      onChange={(e) => setBucket(e.target.value)}
                      placeholder="acme-analytics"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                  {s3 && (
                    <div className="space-y-1.5">
                      <Label htmlFor="warehouse-region">{td('region')}</Label>
                      <Select value={region} onValueChange={(v) => v && setRegion(v)}>
                        <SelectTrigger id="warehouse-region" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {regions.map((r) => (
                            <SelectItem key={r} value={r}>
                              {r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="warehouse-prefix">{td('folder')}</Label>
                  <Input
                    id="warehouse-prefix"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="ansvisor"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="text-xs break-all text-muted-foreground">
                    {s3
                      ? td('folderHint')
                      : td.rich('gcsFolderHint', {
                          url: warehouseWriteUrl(
                            {
                              provider: 'gcs',
                              bucket: bucket.trim() || WAREHOUSE_BUCKET_PLACEHOLDER,
                              prefix,
                            },
                            view.organizationId,
                          ),
                          mono: (chunks) => <span className="font-mono">{chunks}</span>,
                        })}
                  </p>
                </div>

                <div className="rounded-lg border bg-muted/30 p-3.5">
                  <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {s3 ? td('awsConsole') : td('gcsConsole')}
                  </p>
                  {s3 ? (
                    <ol className="list-decimal space-y-2.5 ps-5 text-sm">
                      <li>{td.rich('awsStep1', { b: bold })}</li>
                      <li>
                        {td('awsStep2')}
                        <CopyBox value={view.awsAccountId ?? notOnServer} />
                      </li>
                      <li>
                        {td.rich('awsStep3', { b: bold })}
                        <CopyBox value={view.externalId} />
                      </li>
                      <li>
                        {td('awsStep4')}
                        <CopyBox
                          value={warehouseS3Policy(bucket.trim(), cleanWarehousePrefix(prefix))}
                        />
                      </li>
                      <li>{td('awsStep5')}</li>
                    </ol>
                  ) : (
                    <ol className="list-decimal space-y-2.5 ps-5 text-sm">
                      <li>
                        {td.rich('gcsStep1', {
                          b: bold,
                          bucket: bucket.trim() || td('gcsStep1Bucket'),
                        })}
                      </li>
                      <li>
                        {td.rich('gcsStep2', { b: bold })}
                        <CopyBox value={view.gcsServiceAccount ?? notOnServer} />
                      </li>
                      <li>{td.rich('gcsStep3', { b: bold })}</li>
                      <li>
                        {td.rich('gcsStep4', { b: bold })}
                        <CopyBox
                          value={warehouseGcsCondition(
                            bucket.trim(),
                            cleanWarehousePrefix(prefix),
                            view.organizationId,
                          )}
                        />
                      </li>
                    </ol>
                  )}
                </div>

                {s3 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="warehouse-role">{td('roleArn')}</Label>
                    <Input
                      id="warehouse-role"
                      value={roleArn}
                      onChange={(e) => setRoleArn(e.target.value)}
                      placeholder="arn:aws:iam::555000111222:role/ansvisor-export"
                      autoComplete="off"
                      spellCheck={false}
                      className="font-mono text-xs"
                    />
                  </div>
                )}
              </>
            )}
          </section>

          <section className="space-y-3">
            <StepTitle n={3}>{td('step3')}</StepTitle>
            {!bq && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice
                  name="warehouse-format"
                  value="ndjson"
                  picked={format === 'ndjson'}
                  onPick={() => setFormat('ndjson')}
                  title={td('ndjson')}
                  hint={td('ndjsonHint')}
                />
                <Choice
                  name="warehouse-format"
                  value="csv"
                  picked={format === 'csv'}
                  onPick={() => setFormat('csv')}
                  title={td('csv')}
                  hint={td('csvHint')}
                />
              </div>
            )}
            <p className="text-sm font-medium">{td('brands')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice
                name="warehouse-brands"
                value="all"
                picked={!pick}
                onPick={() => setPick(false)}
                title={td('allBrands')}
                hint={td('allBrandsHint')}
              />
              <Choice
                name="warehouse-brands"
                value="pick"
                picked={pick}
                onPick={() => setPick(true)}
                title={td('pickBrands')}
                hint={td('picked', { count: brandIds.length })}
              />
            </div>
            {pick && (
              <div className="grid gap-1.5 rounded-lg border p-3 sm:grid-cols-2">
                {view.brands.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={brandIds.includes(b.id)}
                      onCheckedChange={(on) => toggleBrand(b.id, on === true)}
                    />
                    <span className="truncate">{b.name}</span>
                  </label>
                ))}
              </div>
            )}
            {!editing && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={backfill} onCheckedChange={(on) => setBackfill(on === true)} />
                {td('backfill')}
                <InfoTip
                  label={td('backfill')}
                  text={bq ? td('backfillTipBq') : td('backfillTip')}
                />
              </label>
            )}
          </section>
        </div>

        <DialogFooter className="flex-col items-stretch gap-3 border-t px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-xs" data-slot="warehouse-test" aria-live="polite">
            {test.state === 'idle' && (
              <span className="text-muted-foreground">{bq ? td('checkIdle') : td('testIdle')}</span>
            )}
            {test.state === 'running' && (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {bq ? td('checkRunning') : td('testRunning')}
              </span>
            )}
            {test.state === 'ok' && (
              <span className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CircleCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {bq ? (
                  <span className="min-w-0">
                    {td.rich('checkOk', {
                      dataset: `${bqProject}.${bqDataset}`,
                      b: (chunks) => <b className="font-semibold">{chunks}</b>,
                      mono: (chunks) => <span className="font-mono break-all">{chunks}</span>,
                    })}{' '}
                    <a
                      href={test.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-medium underline-offset-4 hover:underline"
                    >
                      {td('openBigQuery')}
                      <ExternalLink className="h-3 w-3 rtl:-scale-x-100" aria-hidden />
                    </a>
                  </span>
                ) : (
                  <span className="break-all">{td('testOk', { url: test.url })}</span>
                )}
              </span>
            )}
            {test.state === 'fail' && (
              <span className="flex items-start gap-1.5 text-red-700 dark:text-red-400">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                {t(warehouseErrorKey(test.error, provider))}
              </span>
            )}
          </p>
          <div className="flex shrink-0 items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {td('cancel')}
            </Button>
            <Button variant="outline" onClick={runTest} disabled={test.state === 'running'}>
              {bq ? td('checkDataset') : td('sendTest')}
            </Button>
            <Button onClick={save} disabled={!canSave}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {editing ? td('save') : td('start')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * BigQuery's step 2 (mockup 2026-12-24): the project and dataset, then the
 * three steps in the Google Cloud console: make the dataset, label it with
 * the workspace's id (only its owner can, so the label proves it is the
 * workspace's), give our service account BigQuery Data Editor on it.
 */
function BigQueryAccess({
  project,
  dataset,
  onProject,
  onDataset,
  table,
  organizationId,
  serviceAccount,
}: {
  project: string;
  dataset: string;
  onProject: (v: string) => void;
  onDataset: (v: string) => void;
  table: (name: string) => string;
  organizationId: string;
  serviceAccount: string;
}) {
  const td = useTranslations('settings.warehouseExport.dialog');
  const mono = (chunks: ReactNode) => <span className="font-mono break-all">{chunks}</span>;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="warehouse-bq-project">{td('project')}</Label>
          <Input
            id="warehouse-bq-project"
            value={project}
            onChange={(e) => onProject(e.target.value)}
            placeholder="acme-data"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="warehouse-bq-dataset">{td('dataset')}</Label>
          <Input
            id="warehouse-bq-dataset"
            value={dataset}
            onChange={(e) => onDataset(e.target.value)}
            placeholder="ansvisor"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {td.rich('bqTablesHint', { answers: table('answers'), summary: table('summary'), mono })}
      </p>

      <div className="rounded-lg border bg-muted/30 p-3.5">
        <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {td('gcsConsole')}
        </p>
        <ol className="list-decimal space-y-2.5 ps-5 text-sm">
          <li>
            {td.rich('bqStep1', { b: bold, project: project.trim() || td('bqStep1Project') })}
          </li>
          <li>
            {td.rich('bqStep2', { b: bold, label: WAREHOUSE_BQ_LABEL })}
            <CopyBox value={organizationId} />
            <span className="mt-1 block text-xs text-muted-foreground">{td('bqStep2Why')}</span>
          </li>
          <li>
            {td.rich('bqStep3', { b: bold })}
            <CopyBox value={serviceAccount} />
          </li>
        </ol>
      </div>

      <details className="group text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="h-3.5 w-3.5 transition-transform group-open:rotate-90 rtl:-scale-x-100"
            aria-hidden
          />
          {td('bqCli')}
        </summary>
        <div className="mt-2 ps-5 text-sm">
          {td('bqCliBody')}
          <CopyBox
            value={warehouseBigQueryLabelCommand(
              organizationId,
              project.trim() || 'your-project',
              dataset.trim() || 'your_dataset',
            )}
          />
        </div>
      </details>
    </>
  );
}
