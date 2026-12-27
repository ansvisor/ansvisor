'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Download, FileText, List, Loader2, Mail, Info } from 'lucide-react';
import { toast } from 'sonner';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CustomRangeInputs } from '@/components/filters/date-range-filter';
import { UpgradeBadge } from '@/components/ui/upgrade-badge';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { cn } from '@/lib/utils';
import { PLANS } from '@/config/plans';
import {
  EXPORT_FORMATS,
  EXPORT_KEEP_DAYS,
  EXPORT_LAYOUTS,
  EXPORT_MAX_DAYS,
  EXPORT_MAX_OPEN,
  EXPORT_MAX_PER_DAY,
  EXPORT_RANGES,
  SHEET_MAX_ROWS,
  exportRangeDays,
  isOpenExport,
  rangeProblem,
  type AnswerExport,
  type AnswerExportFilters,
  type AnswerExportFormat,
  type AnswerExportLayout,
  type AnswerExportRange,
} from '@/lib/answer-export';
import {
  answerExportDownloadUrl,
  cancelAnswerExport,
  estimateAnswerExport,
  listAnswerExports,
  retryAnswerExport,
  startAnswerExport,
  type AnswerExportFailure,
} from '@/lib/actions/answer-exports';

/**
 * Visibility's Export menu and its "All answers" dialog (00633, scale plan
 * PR 9; owner-approved mockup, 2026-12-15). The quick CSV stays first and
 * unchanged. "Export all answers…" opens the dialog on its New export tab:
 * a range, the page's filters, CSV or NDJSON (gzipped), an estimate, and a
 * note that the file is e-mailed when ready. My exports lists the brand's
 * exports with their status, read again every few seconds while one is
 * queued or running.
 */

type Tab = 'new' | 'list';

/** How often the list reads again while an export is queued or running. */
const POLL_MS = 5_000;

export function AnswerExportMenu({
  brandId,
  filters,
  filterLabels,
  quickExporting,
  onQuickCsv,
  openFor,
}: {
  brandId: string;
  /** The page's filters, given to the export. */
  filters: AnswerExportFilters;
  /** The same filters as the page names them ("All platforms"…). */
  filterLabels: string[];
  quickExporting: boolean;
  onQuickCsv: () => void;
  /** Open on My exports at once (the e-mail's link: ?exports=<brand>). */
  openFor?: Tab | null;
}) {
  const t = useTranslations('insights.answerExport');
  const { canUse } = useFeatureGate();
  const allowed = canUse('answer_export') && brandId !== '';
  const [open, setOpen] = useState<Tab | null>(openFor ?? null);
  const [summary, setSummary] = useState<{ running: number; ready: number } | null>(null);

  // A new link's ?exports= opens the list (set while rendering, not in an effect).
  const [openedFor, setOpenedFor] = useState(openFor ?? null);
  if (openFor && openFor !== openedFor) {
    setOpenedFor(openFor);
    setOpen(openFor);
  }

  return (
    <>
      <DropdownMenu
        onOpenChange={(next) => {
          if (!next || !allowed) return;
          // The menu's third line: how many are on their way, and ready.
          void listAnswerExports(brandId)
            .then((res) => {
              if (!res.ok) return;
              setSummary({
                running: res.exports.filter((e) => isOpenExport(e.status)).length,
                ready: res.exports.filter((e) => e.status === 'ready').length,
              });
            })
            .catch(() => {});
        }}
      >
        <HeaderIconAction label={t('menu.button')}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('menu.button')}
                aria-busy={quickExporting || undefined}
                className="text-muted-foreground"
                disabled={quickExporting}
              />
            }
          >
            {quickExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
          </DropdownMenuTrigger>
        </HeaderIconAction>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuItem onClick={onQuickCsv}>
            <Download className="me-2 h-4 w-4 shrink-0 self-start mt-0.5" />
            <div className="min-w-0">
              <div className="text-sm">{t('menu.quick')}</div>
              <div className="text-xs text-muted-foreground">{t('menu.quickHint')}</div>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!allowed} onClick={() => setOpen('new')}>
            <FileText className="me-2 h-4 w-4 shrink-0 self-start mt-0.5" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm">
                {t('menu.all')}
                <UpgradeBadge feature="answer_export" />
              </div>
              <div className="text-xs text-muted-foreground">{t('menu.allHint')}</div>
            </div>
          </DropdownMenuItem>
          {allowed && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setOpen('list')}>
                <List className="me-2 h-4 w-4 shrink-0 self-start mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm">{t('menu.mine')}</div>
                  {summary && (summary.running > 0 || summary.ready > 0) && (
                    <div className="text-xs text-muted-foreground">
                      {t('menu.mineHint', { running: summary.running, ready: summary.ready })}
                    </div>
                  )}
                </div>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {allowed && (
        <AnswerExportDialog
          brandId={brandId}
          filters={filters}
          filterLabels={filterLabels}
          tab={open}
          onTabChange={setOpen}
        />
      )}
    </>
  );
}

export function AnswerExportDialog({
  brandId,
  filters,
  filterLabels,
  tab,
  onTabChange,
}: {
  brandId: string;
  filters: AnswerExportFilters;
  filterLabels: string[];
  /** The open tab, or null when the dialog is closed. */
  tab: Tab | null;
  onTabChange: (tab: Tab | null) => void;
}) {
  const t = useTranslations('insights.answerExport');
  const caughtError = useCaughtErrorText();
  const [exports, setExports] = useState<AnswerExport[] | null>(null);
  const [listFailed, setListFailed] = useState(false);

  const read = useCallback(
    () =>
      listAnswerExports(brandId).then(
        (res) => {
          if (res.ok) {
            setExports(res.exports);
            setListFailed(false);
          } else setListFailed(true);
        },
        () => setListFailed(true),
      ),
    [brandId],
  );

  // Read when the dialog opens, and again while one is on its way.
  useEffect(() => {
    if (tab === null) return;
    let live = true;
    listAnswerExports(brandId).then(
      (res) => {
        if (!live) return;
        if (res.ok) {
          setExports(res.exports);
          setListFailed(false);
        } else setListFailed(true);
      },
      () => live && setListFailed(true),
    );
    return () => {
      live = false;
    };
  }, [tab, brandId]);
  const waiting = exports?.some((e) => isOpenExport(e.status)) ?? false;
  useEffect(() => {
    if (tab === null || !waiting) return;
    const timer = setInterval(() => void read(), POLL_MS);
    return () => clearInterval(timer);
  }, [tab, waiting, read]);

  const refusal = useCallback(
    (res: AnswerExportFailure) => {
      if (res.failure === 'range') return t(`range.${res.problem}`, { max: EXPORT_MAX_DAYS });
      if (res.failure === 'busy') return t('refused.busy', { max: EXPORT_MAX_OPEN });
      if (res.failure === 'daily') return t('refused.daily', { max: EXPORT_MAX_PER_DAY });
      if (res.failure === 'locked')
        return t('refused.locked', { plan: PLANS[res.requiredPlan]?.name ?? res.requiredPlan });
      return t('refused.failed');
    },
    [t],
  );

  return (
    <Dialog open={tab !== null} onOpenChange={(next) => !next && onTabChange(null)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {tab === 'list' ? t('listDescription', { days: EXPORT_KEEP_DAYS }) : t('description')}
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab ?? 'new'} onValueChange={(value) => onTabChange(value as Tab)}>
          <TabsList
            variant="line"
            className="-mx-4 w-[calc(100%+2rem)] justify-start border-b px-4"
          >
            <TabsTrigger value="new" className="flex-none">
              {t('tabs.new')}
            </TabsTrigger>
            <TabsTrigger value="list" className="flex-none">
              {t('tabs.list')}
              {exports && exports.length > 0 && (
                <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground">
                  {exports.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="new" className="pt-4">
            <NewExport
              brandId={brandId}
              filters={filters}
              filterLabels={filterLabels}
              onCancel={() => onTabChange(null)}
              onStarted={(started) => {
                setExports((list) => [started, ...(list ?? [])]);
                toast.success(t('started.title'), { description: t('started.description') });
                onTabChange('list');
              }}
              refusal={refusal}
              caughtError={caughtError}
            />
          </TabsContent>
          <TabsContent value="list" className="pt-2">
            <ExportList
              exports={exports}
              failed={listFailed}
              onChanged={read}
              refusal={refusal}
              caughtError={caughtError}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/** "15 Nov 2026 – 14 Dec 2026", in UTC days as the export reads them. */
function useDayRange() {
  const format = useFormatter();
  return (from: string, to: string) => {
    const day = (d: string) =>
      format.dateTime(new Date(`${d}T00:00:00Z`), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    return from === to ? day(from) : `${day(from)} – ${day(to)}`;
  };
}

/** A size as people read it: "27 MB", "820 KB". */
function useSize() {
  const format = useFormatter();
  return (bytes: number) => {
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${format.number(mb, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
    return `${format.number(Math.max(1, Math.round(bytes / 1024)))} KB`;
  };
}

function NewExport({
  brandId,
  filters,
  filterLabels,
  onCancel,
  onStarted,
  refusal,
  caughtError,
}: {
  brandId: string;
  filters: AnswerExportFilters;
  filterLabels: string[];
  onCancel: () => void;
  onStarted: (started: AnswerExport) => void;
  refusal: (res: AnswerExportFailure) => string;
  caughtError: (err: unknown, fallback: string) => string;
}) {
  const t = useTranslations('insights.answerExport');
  const format = useFormatter();
  const dayRange = useDayRange();
  const size = useSize();
  const [range, setRange] = useState<AnswerExportRange>('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [fileFormat, setFileFormat] = useState<AnswerExportFormat>('csv');
  const [layout, setLayout] = useState<AnswerExportLayout>('single');
  const [estimate, setEstimate] = useState<{ answers: number; bytes: number } | null>(null);
  const [starting, setStarting] = useState(false);

  const days = useMemo(() => exportRangeDays(range, custom), [range, custom]);
  const problem = rangeProblem(days);

  useEffect(() => {
    setEstimate(null);
    if (!days || problem) return;
    let live = true;
    void estimateAnswerExport(brandId, days)
      .then((res) => live && res.ok && setEstimate({ answers: res.answers, bytes: res.bytes }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId, days, problem]);

  async function start() {
    if (!days || problem) return;
    setStarting(true);
    try {
      const res = await startAnswerExport(brandId, {
        dayFrom: days.dayFrom,
        dayTo: days.dayTo,
        format: fileFormat,
        layout,
        filters,
      });
      if (res.ok) onStarted(res.export);
      else toast.error(refusal(res));
    } catch (err) {
      toast.error(caughtError(err, t('refused.failed')));
    } finally {
      setStarting(false);
    }
  }

  const label = 'mb-1.5 block text-xs font-medium text-muted-foreground';
  return (
    <div className="grid gap-4">
      <div>
        <span className={label}>{t('range.label')}</span>
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex h-8 overflow-hidden rounded-md border"
            role="group"
            aria-label={t('range.label')}
          >
            {EXPORT_RANGES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRange(preset)}
                aria-pressed={range === preset}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium transition-colors',
                  range === preset
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-card hover:bg-muted text-foreground',
                )}
              >
                {t(`range.${preset}`)}
              </button>
            ))}
          </div>
          {days && range !== 'custom' && (
            <span className="text-[13px] text-muted-foreground">
              {dayRange(days.dayFrom, days.dayTo)}
            </span>
          )}
        </div>
        {range === 'custom' && (
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <CustomRangeInputs
              from={custom.from}
              to={custom.to}
              onFromChange={(from) => setCustom((c) => ({ ...c, from }))}
              onToChange={(to) => setCustom((c) => ({ ...c, to }))}
            />
          </div>
        )}
        {problem && problem !== 'empty' && (
          <p className="mt-1.5 text-xs text-destructive">
            {t(`range.${problem}`, { max: EXPORT_MAX_DAYS })}
          </p>
        )}
      </div>

      <div>
        <span className={label}>
          {t('filters.label')} <span className="font-normal">· {t('filters.hint')}</span>
        </span>
        <div className="flex flex-wrap gap-1.5">
          {filterLabels.map((text) => (
            <span key={text} className="rounded-full px-2 py-0.5 text-xs ring-1 ring-border">
              {text}
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <ChoiceGroup
          label={t('format.label')}
          value={fileFormat}
          onChange={setFileFormat}
          options={EXPORT_FORMATS.map((value) => ({
            value,
            title: t(`format.${value}`),
            hint: t(`format.${value}Hint`),
          }))}
        />
        <ChoiceGroup
          label={t('layout.label')}
          value={layout}
          onChange={setLayout}
          options={EXPORT_LAYOUTS.map((value) => ({
            value,
            title: t(`layout.${value}`),
            hint: t(`layout.${value}Hint`),
            ext: value === 'daily' ? '.zip' : fileFormat === 'csv' ? '.csv.gz' : '.ndjson.gz',
          }))}
        />
      </div>
      {estimate &&
        estimate.answers > SHEET_MAX_ROWS &&
        layout === 'single' &&
        fileFormat === 'csv' && (
          <p className="-mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            {t('layout.tooManyRows', { rows: format.number(SHEET_MAX_ROWS) })}
          </p>
        )}

      <div className="grid gap-1.5 rounded-lg bg-muted px-3 py-2.5">
        <div className="flex justify-between gap-3 text-[13px]">
          <span className="text-muted-foreground">{t('estimate.label')}</span>
          <span className="font-medium">
            {estimate
              ? t('estimate.value', {
                  answers: format.number(estimate.answers),
                  size: size(estimate.bytes),
                })
              : '—'}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t.rich('estimate.columns', {
            b: (chunks) => <b className="font-medium text-foreground">{chunks}</b>,
          })}
        </p>
      </div>

      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Mail className="h-3.5 w-3.5 shrink-0" />
        <span>
          {t.rich('email', {
            days: EXPORT_KEEP_DAYS,
            b: (chunks) => <b className="font-medium text-foreground">{chunks}</b>,
          })}
        </span>
      </p>

      <DialogFooter className="sm:items-center sm:justify-between">
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5 shrink-0" />
          {t('limits', { days: EXPORT_MAX_DAYS, open: EXPORT_MAX_OPEN })}
        </span>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void start()} disabled={!!problem || starting}>
            {starting && <Loader2 className="h-4 w-4 animate-spin" />}
            {t('start')}
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}

/** A labelled group of radio cards (the dialog's format and files). */
function ChoiceGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; title: string; hint: string; ext?: string }[];
}) {
  return (
    <div role="radiogroup" aria-label={label}>
      <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{label}</span>
      <div className="grid gap-2">
        {options.map((option) => {
          const on = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(option.value)}
              className={cn(
                'rounded-lg px-3 py-2.5 text-start transition-colors',
                on
                  ? 'bg-card shadow-[0_0_0_1px_var(--gold)]'
                  : 'shadow-[0_0_0_1px_var(--border)] hover:bg-muted/50',
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px]',
                    on ? 'border-foreground' : 'border-border',
                  )}
                >
                  {on && <span className="size-1.5 rounded-full bg-foreground" />}
                </span>
                <span className="text-sm font-medium">{option.title}</span>
                {option.ext && (
                  <span className="font-mono text-xs text-muted-foreground">{option.ext}</span>
                )}
              </span>
              <span className="mt-1 block ps-[22px] text-xs text-muted-foreground">
                {option.hint}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const STATUS_TONE: Record<AnswerExport['status'], string> = {
  queued: 'bg-muted text-muted-foreground',
  running: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  ready: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  expired: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground',
  failed: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
};

function ExportList({
  exports,
  failed,
  onChanged,
  refusal,
  caughtError,
}: {
  exports: AnswerExport[] | null;
  failed: boolean;
  onChanged: () => Promise<void>;
  refusal: (res: AnswerExportFailure) => string;
  caughtError: (err: unknown, fallback: string) => string;
}) {
  const t = useTranslations('insights.answerExport');
  const format = useFormatter();
  const dayRange = useDayRange();
  const size = useSize();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(id: string, run: () => Promise<{ ok: true } | AnswerExportFailure>) {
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
      const res = await answerExportDownloadUrl(id);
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
      <p className="py-6 text-center text-sm text-muted-foreground">{t('list.failed')}</p>
    ) : (
      <div className="flex justify-center py-8">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (exports.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{t('list.empty')}</p>;
  }

  const now = new Date();
  const columns = 'grid grid-cols-[minmax(0,1fr)_8.5rem_8rem] items-center gap-3';
  return (
    <div>
      <div className={cn(columns, 'pb-1.5 text-xs text-muted-foreground')}>
        <span>{t('list.range')}</span>
        <span>{t('list.status')}</span>
        <span />
      </div>
      {exports.map((e) => {
        const meta = [
          (e.format === 'ndjson' ? 'NDJSON' : 'CSV') + (e.layout === 'daily' ? ' · ZIP' : ''),
          e.status === 'ready' || e.status === 'expired'
            ? t('list.answers', { count: e.rowCount, answers: format.number(e.rowCount) })
            : null,
          e.status === 'ready' ? size(e.byteSize) : null,
          e.requestedBy,
          isOpenExport(e.status) ? format.relativeTime(new Date(e.createdAt), now) : null,
        ].filter(Boolean);
        const working = busy === e.id;
        const sub =
          e.status === 'running'
            ? t('list.progress', { done: e.daysDone, total: e.daysTotal })
            : e.status === 'queued'
              ? e.ahead > 0
                ? t('list.ahead', { count: e.ahead })
                : t('list.next')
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
                        `list.error.${e.error === 'plan' || e.error === 'subscription' ? e.error : 'other'}`,
                      )
                    : null;
        return (
          <div key={e.id} data-guide="export-row" className={cn(columns, 'border-t py-3')}>
            <div className="min-w-0">
              <div className="text-sm font-medium">{dayRange(e.dayFrom, e.dayTo)}</div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                {meta.join(' · ')}
              </div>
              {e.status === 'running' && (
                <div className="mt-2 h-1 max-w-64 rounded-full bg-muted">
                  <div
                    className="h-1 rounded-full bg-gold"
                    style={{
                      width: `${Math.round((e.daysDone / Math.max(1, e.daysTotal)) * 100)}%`,
                    }}
                  />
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
            <div className="text-end">
              {(e.status === 'ready' || e.status === 'running') && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={e.status !== 'ready' || working}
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
              {e.status === 'queued' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working}
                  onClick={() => void act(e.id, () => cancelAnswerExport(e.id))}
                >
                  {t('actions.cancel')}
                </Button>
              )}
              {(e.status === 'expired' || e.status === 'failed') && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={working}
                  onClick={() => void act(e.id, () => retryAnswerExport(e.id))}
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
