'use client';

import { Fragment, useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight, ImageDown, Loader2, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Link, useRouter } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { pct, scoreColor } from '@/components/audit/audit-report';
import { ScoreRangeMark } from '@/components/audit/score-range';
import { scoreRange } from '@/lib/audit/score-range';
import { signedValue, TONE_TEXT } from '../(brand-visibility)/insights/kpi-format';
import { WorkStatusBadge } from '@/components/prompts/work-status';
import type {
  AuditedPage,
  AuditedPageStatus,
  AuditPageWorkStatus,
  AuditRun,
  AuditTemplate,
} from '@/lib/actions/audits';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';

/**
 * The shown pages by template (SA-007's Group by template): the templates in
 * the server's order (biggest first) that have pages shown, then the pages
 * without one, as "other" (template null).
 */
export function groupPagesByTemplate(
  pages: AuditedPage[],
  templates: AuditTemplate[],
): { template: AuditTemplate | null; pages: AuditedPage[] }[] {
  const known = new Map(templates.map((t) => [t.template, t]));
  const byTemplate = new Map<string, AuditedPage[]>();
  const other: AuditedPage[] = [];
  for (const page of pages) {
    const key = page.template && known.has(page.template) ? page.template : null;
    if (key === null) other.push(page);
    else byTemplate.set(key, [...(byTemplate.get(key) ?? []), page]);
  }
  return [
    ...templates
      .filter((t) => byTemplate.has(t.template))
      .map((t) => ({ template: t, pages: byTemplate.get(t.template) ?? [] })),
    ...(other.length > 0 ? [{ template: null, pages: other }] : []),
  ];
}

/** A template group's header: "/blog/* · 12 of 38 pages audited · Fix once: … · applies to 38 pages". */
function TemplateHeader({ template }: { template: AuditTemplate | null }) {
  const t = useTranslations('audit.pages');
  if (!template) return <span className="font-medium">{t('otherPages')}</span>;
  return (
    <span>
      <span className="font-medium">{template.template}</span>
      <span className="text-muted-foreground">
        {' · '}
        {t('templateAudited', { audited: template.audited, pages: template.pages })}
        {template.sharedGaps.length > 0 && (
          <>
            {' · '}
            {t.rich('templateFix', {
              b: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
              gaps: template.sharedGaps.map((g) => g.label).join(', '),
              pages: template.pages,
            })}
          </>
        )}
      </span>
    </span>
  );
}

const STATUS_CLASS: Record<AuditedPageStatus, string> = {
  good: 'bg-green-600/10 text-green-700 dark:bg-green-500/15 dark:text-green-400',
  needs_work: 'bg-amber-500/10 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400',
  improving: 'bg-muted text-muted-foreground',
  running: 'bg-muted text-muted-foreground',
  failed: 'bg-destructive/10 text-destructive',
};

/** A page's label: its path on the brand's primary host, else host and path. */
export function pageLabel(page: Pick<AuditedPage, 'host' | 'path'>, primaryHost: string | null) {
  if (!page.host || page.host === primaryHost) return page.path;
  return page.path === '/' ? page.host : `${page.host}${page.path}`;
}

function StatusPill({ status }: { status: AuditedPageStatus }) {
  const t = useTranslations('audit.pages');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        STATUS_CLASS[status],
      )}
    >
      {status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
      {t(`statuses.${status}`)}
    </span>
  );
}

/**
 * The change since the page's first audit, beside its current score: green
 * up, red down, "0" unchanged. Once the page has two completed audits.
 */
function SinceFirst({ page }: { page: AuditedPage }) {
  const t = useTranslations('audit');
  const current = pct(page.score);
  const first = pct(page.firstScore);
  if (current === null || first === null || !page.firstAuditedAt || page.trend.length < 2) {
    return null;
  }
  const change = current - first;
  const date = formatDate(page.firstAuditedAt);
  return (
    <span
      title={t('pages.sinceFirstTip', { date })}
      className={cn(
        'ms-1.5 text-xs font-medium',
        TONE_TEXT[change > 0 ? 'good' : change < 0 ? 'bad' : 'neutral'],
      )}
    >
      {signedValue(change)}
      <span className="sr-only"> {t('pages.sinceFirst', { date })}</span>
    </span>
  );
}

/** The current score's range ("± 2") from the page's own latest audits, once it has enough. */
function PageScoreRange({ page }: { page: AuditedPage }) {
  const range = page.score === null ? null : scoreRange(page.trend);
  if (!range) return null;
  return <ScoreRangeMark range={range} className="ms-1 text-xs" />;
}

/** An earlier audit of the page; Delete only with `onDelete` (admins and managers, 2026-11-03). */
function HistoryRun({ run, onDelete }: { run: AuditRun; onDelete?: (id: string) => void }) {
  const t = useTranslations('audit');
  // A read-only workspace (plan not active): the upgrade dialog instead of the confirm.
  const { isLocked, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  return (
    <li className="flex items-center gap-3 px-3 py-1.5 text-sm">
      <span className="w-48 shrink-0 text-muted-foreground">{formatDateTime(run.createdAt)}</span>
      <span
        className={cn(
          'w-20 shrink-0 font-semibold tabular-nums',
          run.status === 'completed' ? scoreColor(run.totalScore) : 'text-muted-foreground',
        )}
      >
        {run.status === 'completed' ? (pct(run.totalScore) ?? '—') : t(`status.${run.status}`)}
      </span>
      <Link href={`/dashboard/audit/${run.id}`} className="text-primary hover:underline">
        {t('pages.viewReport')}
      </Link>
      {onDelete && (
        <Dialog
          onOpenChange={(open, details) => {
            if (!open || !isLocked) return;
            details.cancel();
            openUpgrade(tActions('deleteAudits'));
          }}
        >
          <DialogTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="ms-auto h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                aria-label={t('deleteAudit')}
              />
            }
          >
            <Trash2 className="h-3.5 w-3.5" />
          </DialogTrigger>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>{t('deleteAudit')}</DialogTitle>
              <DialogDescription>{t('deleteConfirm')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
              <DialogClose
                render={<Button variant="destructive" onClick={() => onDelete(run.id)} />}
              >
                {t('deleteAudit')}
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </li>
  );
}

/**
 * The audited pages, one row per page: the row opens its latest report and
 * the arrow lists its earlier audits underneath. Pages not being audited can
 * be selected for the bulk bar (`toolbar`, shown above the rows). Each page
 * has the team's work status, which admins and managers set on the row.
 */
export function AuditPagesTable({
  pages,
  total,
  primaryHost,
  loading = false,
  pager,
  onDeleteRun,
  onWorkStatus,
  selected,
  onSelect,
  headerAction,
  toolbar,
  showTitle = true,
  templates = null,
}: {
  pages: AuditedPage[];
  total: number;
  primaryHost: string | null;
  /** The page's rows are still being read. */
  loading?: boolean;
  /** Under the rows: the list's pages and its rows per page. */
  pager?: ReactNode;
  /** Deleting an earlier audit: admins and managers only, else none. */
  onDeleteRun?: (id: string) => void;
  /** Setting a page's work status: admins and managers only, else it is shown read-only. */
  onWorkStatus?: (page: AuditedPage, status: AuditPageWorkStatus | null) => void;
  /** Keys of the selected pages. */
  selected: Set<string>;
  onSelect: (keys: string[], on: boolean) => void;
  /** Beside the title, e.g. Export. */
  headerAction?: ReactNode;
  toolbar?: ReactNode;
  /** Off inside the Pages tab, whose trigger already names the list: how many rows of all are shown. */
  showTitle?: boolean;
  /** Given while Group by template is on (SA-007): rows grouped under their template. */
  templates?: AuditTemplate[] | null;
}) {
  const t = useTranslations('audit');
  const router = useRouter();
  const idPrefix = useId();
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  // A page being audited can't be re-audited until its run ends.
  const selectable = pages.filter((p) => p.status !== 'running').map((p) => p.key);
  const ticked = selectable.filter((key) => selected.has(key)).length;

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0">
        {showTitle ? (
          <>
            <CardTitle className="text-base">{t('pages.title')}</CardTitle>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
              {formatNumber(total)}
            </span>
          </>
        ) : (
          <span
            data-slot="audit-pages-shown"
            aria-live="polite"
            className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums"
          >
            {pages.length < total
              ? t('pages.shownOf', { shown: pages.length, total })
              : t('pages.count', { count: total })}
            {loading && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
          </span>
        )}
        <div className="ms-auto flex items-center gap-2">
          {headerAction}
          {pages.length > 0 && (
            // Each page's latest audit: no dates.
            <CardImage
              card="audited-pages"
              title={t('pages.title')}
              range=""
              icon={headerAction ? ImageDown : undefined}
            />
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {toolbar && <div data-card-image="skip">{toolbar}</div>}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8 pe-0">
                <Checkbox
                  aria-label={t('pages.selectAll')}
                  data-guide="audit-ticks"
                  disabled={selectable.length === 0}
                  checked={
                    ticked === 0 ? false : ticked === selectable.length ? true : 'indeterminate'
                  }
                  onCheckedChange={(on) => onSelect(selectable, on === true)}
                />
              </TableHead>
              <TableHead className="w-9">
                <span className="sr-only">{t('pages.historyColumn')}</span>
              </TableHead>
              {/* The page column takes the room left, and long URLs truncate in it. */}
              <TableHead className="w-full">{t('pages.page')}</TableHead>
              <TableHead>{t('pages.firstScore')}</TableHead>
              <TableHead>{t('pages.currentScore')}</TableHead>
              <TableHead className="text-end">{t('pages.issues')}</TableHead>
              <TableHead>{t('pages.status')}</TableHead>
              <TableHead>{t('pages.work')}</TableHead>
              <TableHead>{t('pages.lastAudit')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(templates
              ? groupPagesByTemplate(pages, templates)
              : [{ template: undefined, pages }]
            ).map((group) => (
              <Fragment
                key={group.template === undefined ? 'all' : (group.template?.template ?? 'other')}
              >
                {group.template !== undefined && (
                  <TableRow className="bg-muted/40 hover:bg-muted/40" data-guide="audit-template">
                    <TableCell colSpan={9} className="py-2 text-xs whitespace-normal">
                      <TemplateHeader template={group.template} />
                    </TableCell>
                  </TableRow>
                )}
                {group.pages.map((page) => {
                  const i = pages.indexOf(page);
                  const label = pageLabel(page, primaryHost);
                  const historyId = `${idPrefix}-history-${i}`;
                  const expanded = open.has(page.key);
                  return (
                    <Fragment key={page.key}>
                      <TableRow
                        className="cursor-pointer"
                        data-state={selected.has(page.key) ? 'selected' : undefined}
                        onClick={() => router.push(`/dashboard/audit/${page.auditId}`)}
                      >
                        <TableCell className="w-8 pe-0">
                          <Checkbox
                            aria-label={t('pages.select', { page: label })}
                            disabled={page.status === 'running'}
                            checked={selected.has(page.key)}
                            onClick={(e) => e.stopPropagation()}
                            onCheckedChange={(on) => onSelect([page.key], on === true)}
                          />
                        </TableCell>
                        <TableCell className="w-9 pe-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-expanded={expanded}
                            aria-controls={historyId}
                            aria-label={t(expanded ? 'pages.hideHistory' : 'pages.showHistory', {
                              page: label,
                            })}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(page.key);
                            }}
                          >
                            <ChevronRight
                              className={cn(
                                'h-4 w-4 transition-transform',
                                expanded && 'rotate-90',
                              )}
                            />
                          </Button>
                        </TableCell>
                        <TableCell className="max-w-0">
                          <Link
                            href={`/dashboard/audit/${page.auditId}`}
                            data-guide="audit-result"
                            onClick={(e) => e.stopPropagation()}
                            title={page.url}
                            className="block truncate font-medium hover:underline"
                          >
                            {label}
                          </Link>
                        </TableCell>
                        <TableCell
                          className="tabular-nums text-muted-foreground"
                          title={
                            page.firstAuditedAt
                              ? t('pages.firstAuditedOn', { date: formatDate(page.firstAuditedAt) })
                              : undefined
                          }
                        >
                          {pct(page.firstScore) ?? '—'}
                        </TableCell>
                        <TableCell
                          className={cn('font-semibold tabular-nums', scoreColor(page.score))}
                        >
                          {pct(page.score) ?? '—'}
                          <PageScoreRange page={page} />
                          <SinceFirst page={page} />
                        </TableCell>
                        <TableCell className="text-end tabular-nums">
                          {page.issues === null ? '—' : formatNumber(page.issues)}
                        </TableCell>
                        <TableCell>
                          <StatusPill status={page.status} />
                        </TableCell>
                        <TableCell data-slot="page-work-status">
                          {/* Its picker's clicks (its menu's too) don't open the report. */}
                          <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
                            <WorkStatusBadge
                              status={page.workStatus ?? null}
                              onChange={
                                onWorkStatus ? (status) => onWorkStatus(page, status) : undefined
                              }
                            />
                          </span>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {formatDate(page.lastAuditedAt)}
                          {page.lastAuditSource === 'auto' && (
                            <Badge
                              variant="outline"
                              className="ms-1.5 text-[10px]"
                              title={t('pages.autoTitle')}
                            >
                              {t('pages.auto')}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                      {expanded && (
                        <TableRow id={historyId} className="hover:bg-transparent">
                          <TableCell colSpan={2} />
                          <TableCell colSpan={7} className="pt-0 whitespace-normal">
                            <ul className="divide-y rounded-md border" data-guide="audit-history">
                              {page.runs.map((run) => (
                                <HistoryRun key={run.id} run={run} onDelete={onDeleteRun} />
                              ))}
                            </ul>
                            {page.runCount > page.runs.length && (
                              <p className="mt-1.5 text-xs text-muted-foreground">
                                {t('pages.moreRuns', { count: page.runCount - page.runs.length })}
                              </p>
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </Fragment>
            ))}
          </TableBody>
        </Table>
        {pager}
      </CardContent>
    </Card>
  );
}
