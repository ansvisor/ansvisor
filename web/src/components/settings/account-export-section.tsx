'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Check, Download, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { plainThousands } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import {
  ACCOUNT_EXPORT_KEEP_DAYS,
  ACCOUNT_EXPORT_MAX_PER_WINDOW,
  ACCOUNT_EXPORT_WINDOW_DAYS,
  isOpenAccountExport,
  type AccountExport,
  type AccountExportFormat,
  type AccountExportScope,
} from '@/lib/account-export';
import {
  accountExportDownloadUrl,
  cancelAccountExport,
  estimateAccountExport,
  listAccountExports,
  retryAccountExport,
  startAccountExport,
  type AccountExportFailure,
} from '@/lib/actions/account-exports';

/**
 * Settings › Organization › Export your data (00642, scale plan PR 20;
 * owner-approved mockup, 2026-12-17). Admins only. The card lists the
 * workspace's packages, read again every few seconds while one is being
 * prepared; "Prepare export…" opens the dialog: the whole workspace or some
 * brands, CSV or NDJSON, what the package holds and leaves out, and an
 * estimate. The "ready" e-mail links here with ?exports=1, which scrolls to
 * the card. Open while the workspace is read-only: taking your data is a right.
 */

/** How often the list reads again while a package is queued or being prepared. */
const POLL_MS = 5_000;

/** What the package holds, as the dialog lists it (the server's sections). */
const CONTENTS = [
  'brands',
  'prompts',
  'answers',
  'sources',
  'competitors',
  'visibility',
  'actionCenter',
  'drafts',
  'audits',
  'team',
  'activity',
] as const;

const STATUS_TONE: Record<AccountExport['status'], string> = {
  queued: 'bg-muted text-muted-foreground',
  running: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  ready: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  expired: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground',
  failed: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
};

/** A size as people read it: "1.1 GB", "27 MB", "820 KB". */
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

function useRefusal() {
  const t = useTranslations('settings.accountExport');
  return useCallback(
    (res: AccountExportFailure) =>
      res.failure === 'weekly'
        ? t('refused.weekly', {
            max: ACCOUNT_EXPORT_MAX_PER_WINDOW,
            days: ACCOUNT_EXPORT_WINDOW_DAYS,
          })
        : t(`refused.${res.failure}`),
    [t],
  );
}

export function AccountExportSection() {
  const t = useTranslations('settings.accountExport');
  const caughtError = useCaughtErrorText();
  const refusal = useRefusal();
  const [exports, setExports] = useState<AccountExport[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const read = useCallback(
    () =>
      listAccountExports().then(
        (res) => {
          if (res.ok) {
            setExports(res.exports);
            setListFailed(false);
          } else setListFailed(true);
        },
        () => setListFailed(true),
      ),
    [],
  );

  useEffect(() => {
    void read();
  }, [read]);

  const waiting = exports?.some((e) => isOpenAccountExport(e.status)) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void read(), POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, read]);

  // The "ready" e-mail's link (?exports=1): bring the card into view.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('exports') !== '1') return;
    document.getElementById('export-your-data')?.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <Card id="export-your-data">
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </div>
        <Button className="shrink-0" disabled={waiting} onClick={() => setDialogOpen(true)}>
          {t('prepare')}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <ExportList
          exports={exports}
          failed={listFailed}
          onChanged={read}
          refusal={refusal}
          caughtError={caughtError}
        />
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          {t('adminNote')}
        </p>
      </CardContent>
      <ExportDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onStarted={(started) => {
          setExports((list) => [started, ...(list ?? [])]);
          toast.success(t('started.title'), { description: t('started.description') });
          setDialogOpen(false);
        }}
        refusal={refusal}
        caughtError={caughtError}
      />
    </Card>
  );
}

function ExportList({
  exports,
  failed,
  onChanged,
  refusal,
  caughtError,
}: {
  exports: AccountExport[] | null;
  failed: boolean;
  onChanged: () => Promise<void>;
  refusal: (res: AccountExportFailure) => string;
  caughtError: (err: unknown, fallback: string) => string;
}) {
  const t = useTranslations('settings.accountExport');
  const format = useFormatter();
  const size = useSize();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(id: string, run: () => Promise<{ ok: true } | AccountExportFailure>) {
    setBusy(id);
    try {
      const res = await run();
      if (!res.ok) toast.error(refusal(res));
      await onChanged();
    } catch (err) {
      toast.error(caughtError(err, t('refused.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function download(id: string) {
    setBusy(id);
    try {
      const res = await accountExportDownloadUrl(id);
      if (!res.ok) {
        toast.error(t('refused.gone'));
        await onChanged();
        return;
      }
      // The API sends the file as an attachment: the page stays.
      window.location.assign(res.url);
    } catch (err) {
      toast.error(caughtError(err, t('refused.failed')));
    } finally {
      setBusy(null);
    }
  }

  if (exports === null) {
    return failed ? (
      <p className="py-4 text-sm text-muted-foreground">{t('list.failed')}</p>
    ) : (
      <div className="flex justify-center py-6">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (exports.length === 0) {
    return (
      <p className="rounded-md border border-dashed py-6 text-center text-sm text-muted-foreground">
        {t('list.empty')}
      </p>
    );
  }

  const now = new Date();
  const columns = 'grid grid-cols-[minmax(0,1fr)_9rem_8.5rem] items-center gap-3';
  return (
    <div>
      <div className={cn(columns, 'pb-1.5 text-xs text-muted-foreground')}>
        <span>{t('list.export')}</span>
        <span>{t('list.status')}</span>
        <span />
      </div>
      {exports.map((e) => {
        const name =
          e.scope === 'workspace'
            ? e.brands.length > 0
              ? t('list.workspaceBrands', { count: e.brands.length })
              : t('list.workspace')
            : e.brands.length === 1
              ? e.brands[0]
              : t('list.someBrands', { count: e.brands.length });
        const meta = [
          e.format === 'ndjson' ? 'NDJSON' : 'CSV',
          e.status === 'ready' || e.status === 'expired'
            ? t('list.rows', { count: e.rowCount, rows: format.number(e.rowCount) })
            : null,
          e.status === 'ready' ? size(e.byteSize) : null,
          e.requestedBy,
          isOpenAccountExport(e.status) ? format.relativeTime(new Date(e.createdAt), now) : null,
        ].filter(Boolean);
        const total = e.sectionsTotal ?? 0;
        const percent = total > 0 ? Math.round((e.sectionsDone / total) * 100) : 0;
        const working = busy === e.id;
        const sub =
          e.status === 'running'
            ? t('list.progress', { percent })
            : e.status === 'queued'
              ? t('list.queued')
              : e.status === 'ready' && e.expiresAt
                ? t('list.removedIn', { when: format.relativeTime(new Date(e.expiresAt), now) })
                : e.status === 'expired' && e.expiresAt
                  ? t('list.removedOn', {
                      day: format.dateTime(new Date(e.expiresAt), {
                        day: 'numeric',
                        month: 'short',
                      }),
                    })
                  : e.status === 'failed'
                    ? t(
                        `list.error.${e.error === 'too_large' || e.error === 'forbidden' ? e.error : 'other'}`,
                      )
                    : null;
        return (
          <div key={e.id} className={cn(columns, 'border-t py-3')}>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{name}</div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                {meta.join(' · ')}
              </div>
              {e.status === 'running' && (
                <div className="mt-2 h-1 max-w-64 rounded-full bg-muted">
                  <div className="h-1 rounded-full bg-gold" style={{ width: `${percent}%` }} />
                </div>
              )}
            </div>
            <div>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
                  STATUS_TONE[e.status],
                )}
              >
                {e.status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
                {t(`status.${e.status}`)}
              </span>
              {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
            </div>
            <div className="flex justify-end gap-2">
              {e.status === 'ready' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working}
                  onClick={() => void download(e.id)}
                >
                  {working ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {t('actions.download')}
                </Button>
              )}
              {isOpenAccountExport(e.status) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working}
                  onClick={() => void act(e.id, () => cancelAccountExport(e.id))}
                >
                  {t('actions.cancel')}
                </Button>
              )}
              {(e.status === 'expired' || e.status === 'failed') && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working}
                  onClick={() => void act(e.id, () => retryAccountExport(e.id))}
                >
                  {e.status === 'expired' ? t('actions.again') : t('actions.retry')}
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Choice({
  selected,
  onSelect,
  title,
  description,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex-1 rounded-lg border p-3 text-start transition-colors',
        selected ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted/50',
      )}
    >
      <div className="text-sm font-medium">{title}</div>
      <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>
    </button>
  );
}

function ExportDialog({
  open,
  onOpenChange,
  onStarted,
  refusal,
  caughtError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (started: AccountExport) => void;
  refusal: (res: AccountExportFailure) => string;
  caughtError: (err: unknown, fallback: string) => string;
}) {
  const t = useTranslations('settings.accountExport');
  const locale = useLocale();
  const format = useFormatter();
  const size = useSize();
  const brands = useBrandStore((s) => s.brands);
  const [scope, setScope] = useState<AccountExportScope>('workspace');
  const [picked, setPicked] = useState<string[]>([]);
  const [fileFormat, setFileFormat] = useState<AccountExportFormat>('csv');
  const [estimate, setEstimate] = useState<{
    answers: number;
    bytes: number;
    email: string | null;
  } | null>(null);
  const [starting, setStarting] = useState(false);

  const brandIds = scope === 'brands' ? picked : [];
  const key = `${scope}:${brandIds.join(',')}`;
  const [estimated, setEstimated] = useState<string | null>(null);
  useEffect(() => {
    if (!open || (scope === 'brands' && picked.length === 0)) return;
    let live = true;
    void estimateAccountExport({ scope, brandIds: scope === 'brands' ? picked : [] })
      .then((res) => {
        if (!live || !res.ok) return;
        setEstimate({ answers: res.answers, bytes: res.bytes, email: res.email });
        setEstimated(`${scope}:${(scope === 'brands' ? picked : []).join(',')}`);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, scope, picked]);
  const shown = estimated === key ? estimate : null;

  async function start() {
    setStarting(true);
    try {
      const res = await startAccountExport({ scope, brandIds, format: fileFormat });
      if (res.ok) onStarted(res.export);
      else toast.error(refusal(res));
    } catch (err) {
      toast.error(caughtError(err, t('refused.failed')));
    } finally {
      setStarting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('dialog.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="text-sm font-medium">{t('dialog.what')}</div>
            <div role="radiogroup" className="flex gap-3">
              <Choice
                selected={scope === 'workspace'}
                onSelect={() => setScope('workspace')}
                title={t('dialog.workspace')}
                description={t('dialog.workspaceHint', { count: brands.length })}
              />
              <Choice
                selected={scope === 'brands'}
                onSelect={() => setScope('brands')}
                title={t('dialog.brands')}
                description={t('dialog.brandsHint')}
              />
            </div>
            {scope === 'brands' && (
              <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto rounded-md border p-3">
                {brands.map((b) => (
                  <label key={b.id} className="flex min-w-0 items-center gap-2 text-sm">
                    <Checkbox
                      checked={picked.includes(b.id)}
                      onCheckedChange={(checked) =>
                        setPicked((list) =>
                          checked ? [...list, b.id] : list.filter((id) => id !== b.id),
                        )
                      }
                    />
                    <span className="truncate">{b.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-sm font-medium">{t('dialog.format')}</div>
            <div role="radiogroup" className="flex gap-3">
              <Choice
                selected={fileFormat === 'csv'}
                onSelect={() => setFileFormat('csv')}
                title="CSV"
                description={t('dialog.csvHint')}
              />
              <Choice
                selected={fileFormat === 'ndjson'}
                onSelect={() => setFileFormat('ndjson')}
                title="NDJSON"
                description={t('dialog.ndjsonHint')}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-medium">{t('dialog.contents')}</div>
            <div className="flex flex-wrap gap-1.5">
              {CONTENTS.filter(
                (c) => scope === 'workspace' || (c !== 'team' && c !== 'activity'),
              ).map((c) => (
                <span
                  key={c}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs"
                >
                  <Check className="h-3 w-3 text-muted-foreground" />
                  {t(`contents.${c}`)}
                </span>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{t('dialog.leftOut')}</p>
          </div>

          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            {t('dialog.retention')}
            {scope === 'workspace' && ` ${t('dialog.personal')}`}
          </p>

          <div className="space-y-1 text-sm text-muted-foreground">
            {shown && (
              <p>
                {t('dialog.estimate', {
                  rows: plainThousands(
                    format.number(shown.answers, { notation: 'compact' }),
                    locale,
                  ),
                  size: size(shown.bytes),
                })}
              </p>
            )}
            <p>
              {t('dialog.limits', {
                max: ACCOUNT_EXPORT_MAX_PER_WINDOW,
                days: ACCOUNT_EXPORT_WINDOW_DAYS,
              })}
            </p>
            <p>
              {shown?.email
                ? t('dialog.emailTo', { email: shown.email, keep: ACCOUNT_EXPORT_KEEP_DAYS })
                : t('dialog.email', { keep: ACCOUNT_EXPORT_KEEP_DAYS })}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('actions.close')}
          </Button>
          <Button
            disabled={starting || (scope === 'brands' && picked.length === 0)}
            onClick={() => void start()}
          >
            {starting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t('actions.start')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
