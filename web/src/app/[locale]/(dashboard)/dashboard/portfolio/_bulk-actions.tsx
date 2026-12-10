'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, CircleSlash, FileText, Loader2, Pause, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { pausePortfolioBrand, reportPortfolioBrand } from '@/lib/actions/portfolio';
import {
  BULK_AT_ONCE,
  runFewAtATime,
  type PortfolioBrand,
  type PortfolioBulkAction,
  type PortfolioBulkResult,
} from '@/lib/portfolio';
import {
  REPORT_TEMPLATE_CARDS,
  REPORT_TEMPLATES,
  type ReportTemplateId,
} from '@/lib/reports/templates';
import { cn } from '@/lib/utils';

/** A brand's line while a bulk action runs: waiting, working, or its result. */
type Status = 'waiting' | 'working' | PortfolioBulkResult;

const FAILED: PortfolioBulkResult = { outcome: 'failed', reason: 'error' };

/**
 * Portfolio's bulk bar (growth plan item 20), for an Admin or a Manager with
 * brands ticked: how many, Pause tracking, Generate report and Clear. Each
 * action asks first in a window that names the count, then runs the brands
 * a few at a time (BULK_AT_ONCE) and shows each one's result there: done,
 * skipped or failed. A failure never stops the rest. `onFinished` hands the
 * results back so the table can show them.
 */
export function PortfolioBulkBar({
  brands,
  onClear,
  onFinished,
}: {
  /** The ticked brands the table shows, in its order. */
  brands: PortfolioBrand[];
  onClear: () => void;
  onFinished: (action: PortfolioBulkAction, results: Map<string, PortfolioBulkResult>) => void;
}) {
  const t = useTranslations('brands.portfolio.bulk');
  const tReports = useTranslations('reports');
  const { guard } = useUpgradeGate();
  const [action, setAction] = useState<PortfolioBulkAction | null>(null);
  const [template, setTemplate] = useState<ReportTemplateId>(REPORT_TEMPLATE_CARDS[0]);
  // The brands the open window acts on, kept as they were when it opened.
  const [targets, setTargets] = useState<PortfolioBrand[]>([]);
  const [statuses, setStatuses] = useState<Map<string, Status> | null>(null);
  const running = statuses !== null && [...statuses.values()].some((s) => typeof s === 'string');
  const finished = statuses !== null && !running;

  const open = (next: PortfolioBulkAction) => {
    setTargets(brands);
    setStatuses(null);
    setAction(next);
  };
  const close = () => {
    if (running) return;
    setAction(null);
    if (finished) onClear();
    setStatuses(null);
  };

  const confirm = async () => {
    if (!action || statuses) return;
    const chosen = template;
    setStatuses(new Map(targets.map((brand) => [brand.id, 'waiting'])));
    const settle = (brandId: string, status: Status) =>
      setStatuses((current) => new Map(current).set(brandId, status));
    const results = new Map<string, PortfolioBulkResult>();
    await runFewAtATime(
      targets,
      BULK_AT_ONCE[action],
      (brand) => {
        settle(brand.id, 'working');
        return action === 'pause'
          ? pausePortfolioBrand(brand.id)
          : reportPortfolioBrand(brand.id, chosen);
      },
      FAILED,
      (brand, result) => {
        results.set(brand.id, result);
        settle(brand.id, result);
      },
    );
    onFinished(action, results);
  };

  const count = targets.length;
  const alreadyPaused = targets.filter((brand) => !brand.isActive).length;
  const cards = REPORT_TEMPLATE_CARDS.flatMap((id) =>
    REPORT_TEMPLATES.filter((tpl) => tpl.id === id),
  );
  const tally = (outcome: PortfolioBulkResult['outcome']) =>
    statuses
      ? [...statuses.values()].filter((s) => typeof s !== 'string' && s.outcome === outcome).length
      : 0;
  const settled = statuses ? [...statuses.values()].filter((s) => typeof s !== 'string').length : 0;
  const templateName = tReports(`templates.${template}.name`);

  return (
    <>
      <div
        role="toolbar"
        aria-label={t('toolbar')}
        data-testid="portfolio-bulk-bar"
        className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2"
      >
        <span className="text-xs font-medium">{t('selected', { count: brands.length })}</span>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            data-action="portfolio.bulk.pause"
            onClick={guard(() => open('pause'))}
          >
            <Pause className="h-3 w-3" />
            {t('pause')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            data-action="portfolio.bulk.report"
            onClick={guard(() => open('report'))}
          >
            <FileText className="h-3 w-3" />
            {t('report')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            onClick={onClear}
            aria-label={t('clear')}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Dialog open={action !== null} onOpenChange={(next) => !next && close()}>
        <DialogContent className="sm:max-w-md" showCloseButton={!running}>
          <DialogHeader>
            <DialogTitle>
              {action === 'pause'
                ? t('pauseTitle', { count })
                : t('reportTitle', { template: templateName, count })}
            </DialogTitle>
            <DialogDescription>
              {action === 'pause'
                ? t('pauseDescription')
                : t('reportDescription', {
                    period: tReports(
                      `presets.${cards.find((tpl) => tpl.id === template)?.defaultPreset ?? '30d'}`,
                    ),
                  })}
            </DialogDescription>
          </DialogHeader>

          {action === 'pause' && alreadyPaused > 0 && !statuses && (
            <p
              data-testid="portfolio-bulk-skips"
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
            >
              {t('pauseSkips', { count: alreadyPaused })}
            </p>
          )}

          {action === 'report' && !statuses && (
            <div role="radiogroup" aria-label={t('template')} className="grid gap-2">
              {cards.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  role="radio"
                  aria-checked={template === tpl.id}
                  data-template={tpl.id}
                  onClick={() => setTemplate(tpl.id)}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-start transition-colors',
                    template === tpl.id
                      ? 'border-foreground bg-muted/60'
                      : 'hover:border-foreground/25',
                  )}
                >
                  <span className="text-sm font-medium">
                    {tReports(`templates.${tpl.id}.name`)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {tReports(`presets.${tpl.defaultPreset}`)}
                  </span>
                </button>
              ))}
            </div>
          )}

          <ul
            aria-label={t('brands')}
            data-testid="portfolio-bulk-brands"
            className="max-h-56 divide-y overflow-y-auto rounded-md border"
          >
            {targets.map((brand) => (
              <li
                key={brand.id}
                data-brand={brand.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span className="min-w-0 truncate">{brand.name}</span>
                {statuses ? (
                  <StatusText action={action} status={statuses.get(brand.id) ?? 'waiting'} />
                ) : (
                  action === 'pause' &&
                  !brand.isActive && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t('status.alreadyPaused')}
                    </span>
                  )
                )}
              </li>
            ))}
          </ul>

          {finished && (
            <p data-testid="portfolio-bulk-summary" className="text-xs text-muted-foreground">
              {t('summary', {
                done: tally('done'),
                skipped: tally('skipped'),
                failed: tally('failed'),
              })}
            </p>
          )}

          <DialogFooter>
            {statuses ? (
              <Button
                type="button"
                variant="outline"
                data-action="portfolio.bulk.close"
                disabled={running}
                onClick={close}
              >
                {running && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {running ? t('working', { done: settled, count }) : t('close')}
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={close}>
                  {t('cancel')}
                </Button>
                <Button
                  type="button"
                  data-action="portfolio.bulk.confirm"
                  disabled={action === 'pause' && alreadyPaused === count}
                  onClick={() => void confirm()}
                >
                  {action === 'pause'
                    ? t('pauseConfirm', { count: count - alreadyPaused })
                    : t('reportConfirm', { count })}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One brand's line: an icon and words, never colour alone. */
function StatusText({ action, status }: { action: PortfolioBulkAction | null; status: Status }) {
  const t = useTranslations('brands.portfolio.bulk.status');
  if (status === 'waiting') {
    return <span className="shrink-0 text-xs text-muted-foreground">{t('waiting')}</span>;
  }
  if (status === 'working') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        {t('working')}
      </span>
    );
  }
  const { outcome } = status;
  const Icon = outcome === 'done' ? Check : outcome === 'skipped' ? CircleSlash : X;
  return (
    <span
      data-outcome={outcome}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 text-xs font-medium',
        outcome === 'done'
          ? 'text-green-700 dark:text-green-400'
          : outcome === 'skipped'
            ? 'text-muted-foreground'
            : 'text-red-600 dark:text-red-400',
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {outcome === 'done'
        ? t(action === 'pause' ? 'paused' : 'reported')
        : outcome === 'skipped'
          ? t('skipped')
          : t(status.reason === 'notAllowed' ? 'notAllowed' : 'failed')}
    </span>
  );
}
