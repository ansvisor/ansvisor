'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Info } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CardImage, CardImageRow, CardImageScope } from '@/components/card-image';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { readImpactReport, type ImpactRange, type ImpactReport } from '@/lib/actions/impact-report';
import { saveBlob } from '@/lib/download';
import { formatMoney, intlLocaleOf } from '@/lib/format';
import {
  CHECKPOINT_DAYS,
  baselineDays,
  OUTCOMES,
  impactCsv,
  localDay,
  outcomeCounts,
  reportsRevenue,
  type ImpactOutcome,
  type ImpactRow,
} from '@/lib/impact/report';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { InfoTip } from '@/components/settings/info-tip';
import { actionCode } from '@/lib/action-center/action-ref';
import { ACTION_CENTER_TODAY } from '@/lib/action-center/tabs';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { ARROW, CheckpointStrip } from './checkpoint-strip';
import { OUTCOME_PILL, PILL, outcomeLabel, signed, type ImpactWords } from './impact-parts';
import { TABLE_SURFACE } from '@/components/ui/table-surface';

/** A month the page shows: its year and month (0–11), in the browser's time. */
interface Month {
  year: number;
  month: number;
}

const monthStart = ({ year, month }: Month, shift = 0) => new Date(year, month + shift, 1);

/** The month for the read: its start and end and the month before's start, as instants and days. */
function rangeOf(month: Month): ImpactRange {
  const [start, end, before] = [monthStart(month), monthStart(month, 1), monthStart(month, -1)];
  return {
    from: start.toISOString(),
    to: end.toISOString(),
    previousFrom: before.toISOString(),
    days: { from: localDay(start), to: localDay(end), previousFrom: localDay(before) },
  };
}

// Dates in the interface language (`locale` is an Intl locale: intlLocaleOf).
/** "October 2026" (long), "October" (name) or "Oct" (short). */
const monthName = (
  month: Month,
  locale: string,
  shift = 0,
  style: 'long' | 'name' | 'short' = 'long',
) =>
  monthStart(month, shift).toLocaleDateString(locale, {
    month: style === 'short' ? 'short' : 'long',
    ...(style === 'long' ? { year: 'numeric' } : {}),
  });
const dayOf = (iso: string, locale: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
  });
const timeOf = (iso: string, locale: string) =>
  new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });

/**
 * Reports › "What Ansvisor did for you" (CHAT-22 feature 2 item 5, mockup
 * signature #f-impact): the month's shipped changes on the brand on screen,
 * each against untouched similar prompts. The headline counts only Medium
 * and High confidence verdicts; the table lists every change, with its
 * checkpoints (7, 14, 30, 90 days); a row opens its evidence. Export ▾
 * downloads the month as CSV. Every number is the measuring job's, read as
 * it kept it; nothing here says a change caused anything.
 */
export function ImpactReportView() {
  const t = useTranslations('reports.impact');
  const tReports = useTranslations('reports');
  const locale = intlLocaleOf(useLocale());
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brands = useBrandStore((s) => s.brands);
  const brandName = brands.find((b) => b.id === brandId)?.name ?? null;
  const [month, setMonth] = useState<Month>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [filter, setFilter] = useState<'all' | ImpactOutcome>('all');
  const [opened, setOpened] = useState<ImpactRow | null>(null);
  const [attempt, setAttempt] = useState(0);
  // What the read for a brand, month and attempt answered: another one loads until it does.
  const readKey = `${brandId}|${month.year}-${month.month}|${attempt}`;
  const [answer, setAnswer] = useState<{ key: string; report: ImpactReport | null } | null>(null);
  const state: { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; report: ImpactReport } =
    answer?.key !== readKey
      ? { kind: 'loading' }
      : answer.report
        ? { kind: 'ready', report: answer.report }
        : { kind: 'failed' };

  const now = new Date();
  const atCurrent = month.year === now.getFullYear() && month.month === now.getMonth();

  useEffect(() => {
    if (!brandId) return;
    let current = true;
    const key = `${brandId}|${month.year}-${month.month}|${attempt}`;
    readImpactReport(brandId, rangeOf(month))
      .then((result) => {
        if (current) setAnswer({ key, report: result.ok ? result.report : null });
      })
      .catch(() => {
        if (current) setAnswer({ key, report: null });
      });
    return () => {
      current = false;
    };
  }, [brandId, month, attempt]);

  const report = state.kind === 'ready' ? state.report : null;
  const counts = useMemo(() => (report ? outcomeCounts(report.rows) : null), [report]);
  const rows = useMemo(
    () => (report?.rows ?? []).filter((row) => filter === 'all' || row.outcome === filter),
    [report, filter],
  );

  const tOutcome = (outcome: ImpactOutcome) => t(`outcome.${outcome}`);
  const exportCsv = useCallback(() => {
    if (!report) return;
    const csv = impactCsv(report.rows, {
      headers: [
        t('csv.change'),
        t('csv.shipped'),
        t('csv.source'),
        t('csv.action'),
        t('csv.prompts'),
        t('csv.metric'),
        t('csv.before'),
        t('csv.after'),
        t('csv.controlBefore'),
        t('csv.controlAfter'),
        t('csv.lift'),
        t('csv.checkpoint'),
        t('csv.outcome'),
        t('csv.confidence'),
      ],
      outcome: (outcome) => t(`outcome.${outcome}`),
      confidence: (confidence) => t(`confidence.${confidence}`),
      source: (source) => t(`source.${source}`),
    });
    const name = `ansvisor-impact-${month.year}-${String(month.month + 1).padStart(2, '0')}.csv`;
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), name);
    noteExport(brandId, 'reports', 'csv', report.rows.length);
    toast(t('exported', { name }));
  }, [brandId, report, month, t]);

  if (!brandId) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('noBrand')}</p>;
  }

  return (
    <CardImageScope range={monthName(month, locale)}>
      <div className="space-y-5">
        {/* The usual header (UX audit RP-15): Back to Reports, then the AI usage
          meter and Ask Chat beside the page's own controls. */}
        <HeaderWithAiUsage>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <Link
                href="/dashboard/reports"
                data-action="impact.backToReports"
                className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                {tReports('backToReports')}
              </Link>
              <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
              <p className="text-muted-foreground">
                {brandName ? t('subtitle', { brand: brandName }) : t('subtitleNoBrand')}
              </p>
              {report && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('generated', {
                    date: dayOf(report.generatedAt, locale),
                    time: timeOf(report.generatedAt, locale),
                  })}
                  {report.dataAsOf &&
                    ` · ${t('dataAsOf', { date: dayOf(report.dataAsOf, locale), time: timeOf(report.dataAsOf, locale) })}`}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-action="impact.changeMonth"
                  aria-label={t('previousMonth')}
                  onClick={() => setMonth((m) => normalize(m, -1))}
                >
                  <ChevronLeft aria-hidden />
                </Button>
                <span data-slot="month" className="min-w-[120px] px-1 text-center text-sm">
                  {monthName(month, locale)}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-action="impact.changeMonth"
                  aria-label={t('nextMonth')}
                  disabled={atCurrent}
                  onClick={() => setMonth((m) => normalize(m, 1))}
                >
                  <ChevronRight aria-hidden />
                </Button>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  data-action="impact.export"
                  disabled={!report || report.rows.length === 0}
                  className={buttonVariants({ variant: 'outline' })}
                >
                  {t('export')} ▾
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem data-action="impact.exportCsv" onClick={exportCsv}>
                    <Download aria-hidden />
                    {t('exportCsv')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
        </HeaderWithAiUsage>

        {state.kind === 'loading' && (
          <div className="space-y-3" data-slot="impact-loading">
            <div className="grid gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
            <Skeleton className="h-48" />
          </div>
        )}

        {state.kind === 'failed' && (
          <div className="flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
            <span>{t('loadFailed')}</span>
            <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              {t('retry')}
            </Button>
          </div>
        )}

        {report && !report.everShipped && (
          // Nothing has shipped on the brand yet: a short note, not a page of zeros.
          <div
            data-slot="impact-first-ship"
            className="rounded-lg border bg-card px-4 py-6 text-center text-sm text-muted-foreground"
          >
            <p className="font-medium text-foreground">{t('firstShip.title')}</p>
            <p className="mt-1">{t('firstShip.body')}</p>
          </div>
        )}

        {report && report.everShipped && counts && (
          <>
            <Kpis report={report} month={month} />
            {report.capped && (
              <p data-slot="impact-capped" className="text-xs text-muted-foreground">
                {t('capped', { count: report.rows.length, month: monthName(month, locale) })}
              </p>
            )}
            <HowWeMeasure />
            <div data-card="box" className="space-y-5">
              <div className="flex items-start justify-between gap-2">
                <div role="group" aria-label={t('filterLabel')} className="flex flex-wrap gap-1.5">
                  {(['all', ...OUTCOMES] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      data-action="impact.filterOutcome"
                      data-outcome={key}
                      aria-pressed={filter === key}
                      onClick={() => setFilter(key)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        filter === key
                          ? 'border-foreground bg-foreground text-background'
                          : 'hover:bg-muted',
                      )}
                    >
                      {key === 'all' ? t('filters.all') : tOutcome(key)}
                      <span className="tabular-nums opacity-70">{counts[key]}</span>
                    </button>
                  ))}
                </div>
                {rows.length > 0 && <CardImage card="impact-actions" title={t('kpi.shipped')} />}
              </div>
              <ImpactTable
                rows={rows}
                empty={
                  report.rows.length === 0 ? (
                    // Nothing shipped yet: say what starts it, and where (RP-15).
                    <>
                      <span className="block">
                        {t('empty', { month: monthName(month, locale) })}
                      </span>
                      <span className="mt-1 block">
                        {t('emptyNext')}{' '}
                        <Link
                          href={ACTION_CENTER_TODAY}
                          data-action="impact.openFocus"
                          className="text-foreground underline underline-offset-2"
                        >
                          {t('emptyNextLink')}
                        </Link>
                      </span>
                    </>
                  ) : (
                    t('emptyFilter', { month: monthName(month, locale) })
                  )
                }
                onOpen={setOpened}
              />
            </div>
          </>
        )}

        <Sheet open={!!opened} onOpenChange={(open) => !open && setOpened(null)}>
          <SheetContent side="right" className="w-full sm:max-w-[440px]">
            {opened && <Evidence row={opened} />}
          </SheetContent>
        </Sheet>
      </div>
    </CardImageScope>
  );
}

/**
 * How the page measures (UX audit RP-15): what "shipped" means, the baseline,
 * checkpoints, control, minimum change and cost, and that a result is a
 * correlation. In a popover rather than a row of chips the reader has to decode.
 */
function HowWeMeasure() {
  const t = useTranslations('reports.impact');
  const items = [
    t('method.shippedDefinition'),
    `${t('method.baseline')}. ${t('method.baselineHelp')}`,
    `${t('method.checkpoints')}. ${t('method.checkpointsTip')}`,
    `${t('method.control')}. ${t('method.controlHelp')}`,
    t('method.minChange'),
    t('method.noCost'),
    `${t('method.correlation')}. ${t('method.correlationHelp')}`,
  ];
  return (
    <Popover>
      <PopoverTrigger
        data-action="impact.howWeMeasure"
        className="inline-flex items-center gap-1.5 rounded-md text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Info className="size-4" aria-hidden />
        {t('method.howWeMeasure')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80" data-slot="impact-method">
        <PopoverTitle>{t('method.howWeMeasure')}</PopoverTitle>
        <ul className="mt-2 list-disc space-y-1.5 ps-4 text-[13px] text-muted-foreground">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** The month before or after. */
function normalize(month: Month, shift: number): Month {
  const at = monthStart(month, shift);
  return { year: at.getFullYear(), month: at.getMonth() };
}

/**
 * The headline (item 5): changes shipped, Improved X of Y (Medium and High
 * only), AI traffic, and, when Google Analytics reports purchases, the AI
 * revenue those pages brought (growth plan item 11). When a change with
 * proven lift had AI orders or won deals on its page (00620, the owner's
 * ledger mockup, section 4), the revenue card says so in a sentence, and
 * takes a row of its own to say it: the lift is proven, the revenue only
 * shown beside the 30 days before.
 */
function Kpis({ report, month }: { report: ImpactReport; month: Month }) {
  const t = useTranslations('reports.impact');
  const tCurrency = useTranslations('traffic.currency');
  const locale = intlLocaleOf(useLocale());
  const { summary, traffic } = report;
  const revenue = traffic && reportsRevenue(traffic) ? traffic : null;
  const proofRevenue = report.proofRevenue ?? null;
  const card = 'rounded-xl border bg-card p-3.5';
  const label = 'text-xs text-muted-foreground';
  const value = 'mt-1 block text-2xl font-semibold tabular-nums';
  const sub = 'mt-0.5 block text-xs text-muted-foreground';
  const change =
    traffic && traffic.previous > 0
      ? Math.round(((traffic.current - traffic.previous) / traffic.previous) * 100)
      : null;
  return (
    <div data-slot="impact-kpis">
      <CardImageRow
        card="impact-figures"
        className={cn(
          'grid gap-3',
          revenue && !proofRevenue ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3',
        )}
      >
        <div className={card}>
          <small className={label}>{t('kpi.shipped')}</small>
          <b className={value}>{summary.shipped}</b>
          {summary.previous !== null && (
            <em className={cn(sub, 'not-italic')}>
              {t('kpi.shippedBefore', {
                month: monthName(month, locale, -1, 'short'),
                count: summary.previous,
              })}
            </em>
          )}
        </div>
        <div className={card}>
          <small className={label}>{t('kpi.improved')}</small>
          <b className={value}>
            {t('kpi.improvedValue', { improved: summary.improved, judged: summary.judged })}
          </b>
          <em className={cn(sub, 'not-italic')}>
            {typeof summary.averageEffect === 'number'
              ? t('kpi.improvedSubAverage', {
                  value: summary.averageEffect,
                  pending: summary.pending,
                })
              : t('kpi.improvedSub', { pending: summary.pending })}
          </em>
        </div>
        {/* Not connected: a link to do it, which says nothing in a picture. */}
        <div className={card} data-card-image={traffic ? undefined : 'skip'}>
          <small className={label}>{t('kpi.traffic')}</small>
          {traffic ? (
            <>
              <b className={value}>
                {change === null
                  ? traffic.current > 0
                    ? t('kpi.trafficNew')
                    : '–'
                  : `${signed(change)}%`}
              </b>
              <em className={cn(sub, 'not-italic')}>
                {t('kpi.trafficSub', { month: monthName(month, locale, -1, 'name') })}
              </em>
            </>
          ) : (
            <span className={cn(sub, 'mt-2')}>
              {t('kpi.trafficConnect')}{' '}
              <Link
                href="/dashboard/settings/integrations"
                data-action="integrations.connect"
                className="text-foreground underline underline-offset-2"
              >
                {t('kpi.trafficConnectLink')}
              </Link>
            </span>
          )}
        </div>
        {(revenue || proofRevenue) && (
          <div className={cn(card, proofRevenue && 'sm:col-span-3')} data-slot="impact-revenue">
            <small className={cn(label, 'flex items-center gap-1')}>
              {t('kpi.revenue')}
              <InfoTip
                label={t('kpi.revenueAbout')}
                text={[
                  ...(revenue ? [t('kpi.revenueTip')] : []),
                  ...(proofRevenue ? [t('kpi.revenueProofTip')] : []),
                ]}
              />
            </small>
            {revenue && (
              <>
                <b className={value}>
                  {formatMoneyIn(revenue.revenue.current, revenue.currency, 0, locale)}
                </b>
                <em className={cn(sub, 'not-italic')}>
                  {t('kpi.revenueSub', {
                    purchases: revenue.purchases.current,
                    month: monthName(month, locale, -1, 'short'),
                    before: formatMoneyIn(revenue.revenue.previous, revenue.currency, 0, locale),
                  })}
                  {!revenue.currency && ` · ${tCurrency('short')}`}
                </em>
              </>
            )}
            {proofRevenue && (
              <p data-slot="impact-revenue-proof" className="mt-1.5 text-sm">
                {t.rich('kpi.revenueProof', {
                  page: proofRevenue.page,
                  kind: proofRevenue.kind,
                  amount: formatMoney(
                    proofRevenue.amount.amount,
                    proofRevenue.amount.currency,
                    locale,
                  ),
                  before: formatMoney(proofRevenue.before, proofRevenue.amount.currency, locale),
                  days: proofRevenue.days,
                  b: (chunks) => <b className="font-semibold">{chunks}</b>,
                })}
              </p>
            )}
          </div>
        )}
      </CardImageRow>
    </div>
  );
}

/** The month's changes, a row each: what, before → after, control, lift, checkpoints, outcome, confidence. */
function ImpactTable({
  rows,
  empty,
  onOpen,
}: {
  rows: readonly ImpactRow[];
  empty: ReactNode;
  onOpen: (row: ImpactRow) => void;
}) {
  const t = useTranslations('reports.impact');
  const head = 'px-3 py-2 text-start text-xs font-medium text-muted-foreground';
  return (
    <div className={cn('overflow-x-auto rounded-xl border', TABLE_SURFACE)}>
      <table className="w-full min-w-[880px] text-sm">
        <thead className="border-b bg-muted/30">
          <tr>
            <th className={head}>{t('columns.action')}</th>
            <th className={head}>{t('columns.beforeAfter')}</th>
            <th className={head}>{t('columns.control')}</th>
            <th className={head}>{t('columns.lift')}</th>
            <th className={head}>
              <span className="sr-only">{t('columns.checkpoints')}</span>
              <span aria-hidden className="grid grid-cols-[repeat(4,38px)] gap-1 text-center">
                <span>{t('checkpoint.d7')}</span>
                <span>{t('checkpoint.d14')}</span>
                <span>{t('checkpoint.d30')}</span>
                <span>{t('checkpoint.d90')}</span>
              </span>
            </th>
            <th className={head}>{t('columns.outcome')}</th>
            <th className={head}>{t('columns.confidence')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-3 py-6 text-center text-sm text-muted-foreground">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => <ImpactTableRow key={row.key} row={row} onOpen={onOpen} />)
          )}
        </tbody>
      </table>
    </div>
  );
}

function ImpactTableRow({ row, onOpen }: { row: ImpactRow; onOpen: (row: ImpactRow) => void }) {
  const t = useTranslations('reports.impact');
  const locale = intlLocaleOf(useLocale());
  const percent = (value: number | null) => (value === null ? '–' : t('percent', { value }));
  const measured = row.before !== null && row.after !== null;
  return (
    <tr data-row={row.key} data-outcome={row.outcome} className="align-top">
      <td className="px-3 py-2.5">
        <button
          type="button"
          data-action="impact.openEvidence"
          onClick={() => onOpen(row)}
          className="text-start font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {row.title}
        </button>
        <span className="block text-xs text-muted-foreground">{sourceLine(row, t)}</span>
        <span className="block text-xs text-muted-foreground">
          {t('shipped', { date: dayOf(row.shippedAt, locale) })} ·{' '}
          {t('prompts', { count: row.targetPrompts })}
        </span>
      </td>
      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
        {measured ? `${percent(row.before)} → ${percent(row.after)}` : '–'}
      </td>
      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
        {row.controlBefore !== null && row.controlAfter !== null
          ? `${percent(row.controlBefore)} → ${percent(row.controlAfter)}`
          : '–'}
      </td>
      <td
        className={cn(
          'px-3 py-2.5 tabular-nums whitespace-nowrap',
          row.effect !== null && row.effect > 0 && 'text-green-700 dark:text-green-400',
          row.effect !== null && row.effect < 0 && 'text-red-700 dark:text-red-400',
        )}
      >
        {row.effect !== null ? (
          t('lift', { value: signed(row.effect) })
        ) : row.direction ? (
          <span title={t(`direction.${row.direction}`)}>
            <span aria-hidden>{ARROW[row.direction]}</span>
            <span className="sr-only">{t(`direction.${row.direction}`)}</span>
          </span>
        ) : (
          '–'
        )}
      </td>
      <td className="px-3 py-2.5">
        <CheckpointStrip marks={row.checkpoints} />
      </td>
      <td className="px-3 py-2.5">
        <span className={cn(PILL, OUTCOME_PILL[row.outcome])}>{outcomeLabel(row, t)}</span>
      </td>
      <td className="px-3 py-2.5 text-xs">
        {row.confidence ? t(`confidence.${row.confidence}`) : '–'}
      </td>
    </tr>
  );
}

type T = ImpactWords;

/** "AC-1241 · Action Center · published to your CMS by you" */
function sourceLine(row: ImpactRow, t: T): string {
  const by =
    row.by.who === 'you'
      ? t('by.you')
      : row.by.who === 'automation'
        ? t('by.automation')
        : row.by.name
          ? t('by.teammate', { name: row.by.name })
          : t('by.teammateUnnamed');
  return [
    row.actionNo !== null ? actionCode({ ...row, actionNo: row.actionNo }) : null,
    t(`source.${row.source}`),
    `${t(`kind.${row.kind}`)} ${by}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Day 7's direction, its only reading (an early signal, no points). */
/** A row's evidence (item 5's row detail): its windows, numbers, outcome, other changes and checkpoints. */
function Evidence({ row }: { row: ImpactRow }) {
  const t = useTranslations('reports.impact');
  const locale = intlLocaleOf(useLocale());
  const percent = (value: number | null) => (value === null ? '–' : t('percent', { value }));
  const baseline = row.window
    ? { from: row.window.preStart, to: row.window.preEnd }
    : baselineDays(row.shippedAt);
  const items: [string, string][] = [
    [
      t('drawer.baseline'),
      t('drawer.baselineValue', {
        from: dayOf(baseline.from, locale),
        to: dayOf(baseline.to, locale),
      }),
    ],
    [t('drawer.targets'), t('drawer.targetsValue', { count: row.targetPrompts })],
    ...(row.pages.length
      ? ([[t('drawer.pages'), row.pages.join(', ')]] as [string, string][])
      : []),
    ...(row.outcome === 'not_measurable'
      ? ([
          [
            t('drawer.why'),
            t(
              `reasons.${REASONS.has(row.notMeasurableReason ?? '') ? row.notMeasurableReason : 'other'}`,
            ),
          ],
        ] as [string, string][])
      : ([
          [t('drawer.before'), percent(row.before)],
          [t('drawer.latest'), percent(row.after)],
          [
            t('drawer.controlValue'),
            row.controlBefore !== null && row.controlAfter !== null
              ? `${percent(row.controlBefore)} → ${percent(row.controlAfter)}`
              : '–',
          ],
          [
            t('drawer.lift'),
            row.effect !== null
              ? t('lift', { value: signed(row.effect) })
              : row.direction
                ? t(`direction.${row.direction}`)
                : '–',
          ],
        ] as [string, string][])),
    [
      t('drawer.outcome'),
      row.confidence
        ? t('drawer.outcomeWithConfidence', {
            outcome: outcomeLabel(row, t),
            confidence: t(`confidence.${row.confidence}`),
          })
        : outcomeLabel(row, t),
    ],
    [
      t('drawer.sameWindow'),
      row.concurrent.length
        ? row.concurrent
            .map((c) => t('drawer.sameWindowRow', { title: c.title, count: c.sharedTargets }))
            .join('; ')
        : t('drawer.sameWindowNone'),
    ],
    [t('drawer.who'), sourceLine(row, t)],
  ];
  return (
    <div data-card="" className="flex h-full flex-col overflow-y-auto" data-slot="impact-evidence">
      <SheetHeader className="pe-12">
        <div className="flex items-start justify-between gap-2" data-card-image="skip">
          <SheetTitle>{row.title}</SheetTitle>
          <CardImage
            card="impact-evidence"
            title={row.title}
            range={t('shipped', { date: dayOf(row.shippedAt, locale) })}
          />
        </div>
        <p className="text-xs text-muted-foreground" data-card-image="skip">
          {t('shipped', { date: dayOf(row.shippedAt, locale) })}
        </p>
      </SheetHeader>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 text-sm">
        {items.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="m-0 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mx-4 mt-5 mb-2 text-xs font-medium text-muted-foreground">
        {t('drawer.checkpoints')}
      </h3>
      <ol className="mx-4 mb-4 list-none divide-y rounded-lg border p-0 text-sm">
        {row.checkpoints.map((mark) => (
          <li
            key={mark.checkpoint}
            className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2"
          >
            <span className="text-muted-foreground">
              {t('drawer.day', { day: CHECKPOINT_DAYS[mark.checkpoint] })}
            </span>
            <span>{t(`drawer.checkpointRow.${mark.checkpoint}`)}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {mark.state === 'due'
                ? t('drawer.dueOn', { date: dayOf(mark.dueOn, locale) })
                : mark.state === 'none'
                  ? '–'
                  : [
                      t(`outcome.${mark.outcome}`),
                      mark.effect !== null
                        ? t('lift', { value: signed(mark.effect) })
                        : mark.checkpoint === 'd7' && mark.direction
                          ? t(`direction.${mark.direction}`)
                          : null,
                      mark.lasting ? t(`lasting.${mark.lasting}`) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const REASONS = new Set([
  'too_few_runs',
  'too_few_controls',
  'too_few_prompts',
  'targets_removed',
  'engine_not_on_plan',
  'overlapping_change',
  'no_targets',
  'plan_inactive',
  'taken_down',
]);
