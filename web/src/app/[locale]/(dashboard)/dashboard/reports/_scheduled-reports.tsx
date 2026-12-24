'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useAgentWords } from '@/components/chat/agents/agent-words';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ScheduledReport, ScheduledReportsRead } from '@/lib/reports/scheduled';
import { cn } from '@/lib/utils';

/** The ready-to-use agent the empty tab offers to set up. */
const WEEKLY_REPORT_PRESET = 'weekly-report';

/**
 * Reports › Scheduled (the owner's mockup, 2026-11-30): the brand's reports
 * made on a schedule, by Chat's agents and scheduled jobs (lib/reports/
 * scheduled.ts), each with when it runs in Agent Center's words ("Every Fri
 * 16:00"), Active or Paused, its next run, its last report and where it is
 * changed. Empty, it offers the Weekly Report agent to Admins and Managers,
 * who set agents up, and Agents to everyone else. `read` is null while it
 * loads. `now` is fixed in tests.
 */
export function ScheduledReports({
  read,
  onRetry,
  canManage,
  now: fixedNow,
}: {
  read: ScheduledReportsRead | null;
  onRetry: () => void;
  canManage: boolean;
  now?: Date;
}) {
  const t = useTranslations('reports.scheduled');
  const tAgents = useTranslations('chatAgents');
  const tc = useTranslations('common');
  const [now] = useState(() => fixedNow ?? new Date());
  const words = useAgentWords(now);

  if (read === null) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tc('loading')}
        </CardContent>
      </Card>
    );
  }

  if (!read.ok) {
    return (
      <Card>
        <CardContent
          data-slot="scheduled-reports-failed"
          className="py-8 text-center text-sm text-muted-foreground"
        >
          {t('loadFailed')}{' '}
          <button
            type="button"
            data-action="reports.retryScheduled"
            onClick={onRetry}
            className="underline underline-offset-2 hover:text-foreground"
          >
            {tc('retry')}
          </button>
        </CardContent>
      </Card>
    );
  }

  if (read.rows.length === 0) {
    return (
      <Card>
        <CardContent
          data-slot="scheduled-reports-empty"
          className="flex flex-col items-center gap-3 py-10 text-center"
        >
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
          <Link
            href={
              canManage
                ? `/dashboard/agents/new?preset=${WEEKLY_REPORT_PRESET}`
                : '/dashboard/agents'
            }
            data-action="reports.setUpScheduled"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            {canManage
              ? t('setUp', { name: tAgents(`presets.${WEEKLY_REPORT_PRESET}.name`) })
              : t('openAgents')}
          </Link>
        </CardContent>
      </Card>
    );
  }

  const schedule = (row: ScheduledReport) =>
    row.schedules
      .map((config) => words.trigger({ kind: 'schedule', config: config as never }))
      .join(' · ');
  const nextRun = (row: ScheduledReport) => {
    if (!row.active) return tAgents('status.paused');
    return row.nextRunAt ? words.when(row.nextRunAt, row.nextRunZone) : '—';
  };

  return (
    <Card className="py-0">
      <CardContent className="px-0">
        <Table aria-label={t('label')}>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-4">{t('columns.name')}</TableHead>
              <TableHead>{t('columns.schedule')}</TableHead>
              <TableHead>{t('columns.status')}</TableHead>
              <TableHead>{t('columns.nextRun')}</TableHead>
              <TableHead>{t('columns.lastReport')}</TableHead>
              <TableHead className="pe-4 text-end">
                <span className="sr-only">{t('columns.manage')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {read.rows.map((row) => (
              <TableRow key={row.key} data-slot="scheduled-report" data-source={row.source}>
                <TableCell className="ps-4">
                  <span className="block font-medium">{row.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`source.${row.source}`)}
                  </span>
                </TableCell>
                <TableCell data-slot="scheduled-report-when">{schedule(row)}</TableCell>
                <TableCell>
                  <Badge
                    data-slot="scheduled-report-status"
                    variant={row.active ? 'secondary' : 'outline'}
                    className={cn(!row.active && 'text-muted-foreground')}
                  >
                    {tAgents(row.active ? 'status.active' : 'status.paused')}
                  </Badge>
                </TableCell>
                <TableCell data-slot="scheduled-report-next" className="text-muted-foreground">
                  {nextRun(row)}
                </TableCell>
                <TableCell data-slot="scheduled-report-last" className="text-muted-foreground">
                  {!row.lastReport ? (
                    '—'
                  ) : row.lastReport.href ? (
                    <Link
                      href={row.lastReport.href}
                      data-action="reports.openLastScheduled"
                      className="text-foreground underline underline-offset-2"
                    >
                      {words.when(row.lastReport.at)}
                    </Link>
                  ) : (
                    words.when(row.lastReport.at)
                  )}
                </TableCell>
                <TableCell className="pe-4 text-end">
                  <Link
                    href={row.manageHref}
                    data-action="reports.manageScheduled"
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                  >
                    {t(row.source === 'agent' ? 'manageAgent' : 'manageJob')}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
