'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { CardImage } from '@/components/card-image';
import { ReadError } from '@/components/brand-visibility/read-error';
import { TodayRunStrip } from '@/components/first-run/today-run-strip';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { platformLabel } from '@/config/platform-labels';
import {
  dataHealthArgs,
  type DataHealth,
  type DataHealthFilters,
  type DataHealthRun,
  type RepeatGap,
  type RepeatGaps,
} from '@/lib/data-health';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { getDataHealth, getRepeatGaps } from '@/lib/visibility-reads';
import { useRunProgress } from '@/hooks/use-run-progress';
import { useBrandStore } from '@/stores/use-brand-store';

/** "Nov 10", read as the UTC day it is. */
function dayLabel(day: string, locale: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "Nov 28, 09:14", in the reader's own time zone. */
function timeLabel(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Rows each list shows before "Show all". */
const GAPS_SHOWN = 5;

/**
 * One list under the table: a prompt per row, with its platform and how
 * many days it stayed empty, the explanation behind an (i).
 */
function GapList({
  title,
  infoLabel,
  info,
  listLabel,
  rows,
  detail,
  tone,
  testId,
}: {
  title: string;
  infoLabel: string;
  info: string;
  listLabel: string;
  rows: RepeatGap[];
  detail: (row: RepeatGap) => string;
  /** Repeated gaps are flagged; days with no answer shown are a result. */
  tone: 'warn' | 'muted';
  testId: string;
}) {
  const t = useTranslations('insights.dataHealth.gaps');
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const shown = all ? rows : rows.slice(0, GAPS_SHOWN);
  return (
    <div className="space-y-1.5 border-t pt-3" data-testid={testId}>
      <div className="flex items-center gap-1.5">
        <p className="text-xs font-medium">{title}</p>
        <InfoTip label={infoLabel} text={info} />
      </div>
      <ul className="divide-y" aria-label={listLabel}>
        {shown.map((row) => (
          <li
            key={`${row.promptId}|${row.platform}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 text-sm"
          >
            <span className="min-w-[12rem] flex-1 truncate" title={row.promptText}>
              {row.promptText}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {platformLabel(row.platform)} ·{' '}
              <span
                className={cn(
                  'font-medium tabular-nums',
                  tone === 'warn' ? 'text-amber-700 dark:text-amber-300' : 'text-foreground',
                )}
              >
                {detail(row)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {rows.length > GAPS_SHOWN && (
        <Button variant="ghost" size="xs" onClick={() => setAll(!all)}>
          {t(all ? 'showLess' : 'showAll')}
        </Button>
      )}
    </div>
  );
}

/**
 * Data health (00568), under "By AI platform": per platform, the answers
 * the tracked prompts should have brought in over the page's window, region,
 * topic and funnel stage, how many came in, how many are missing and the last answer.
 * It shows buyers the data is complete, and says a day with no answer is a
 * day not tracked, never a day the brand wasn't named. Its own read, so a
 * failed one shows Retry here and never hides the page. On the 24-hour view
 * it counts the page's last finished run (`run`) and the prompts tracked
 * after it, and waits for it.
 */
export function DataHealthCard({
  brandId,
  filters,
  run,
  className,
  read = getDataHealth,
  readGaps = getRepeatGaps,
}: {
  brandId: string;
  filters: DataHealthFilters;
  /** The page's last finished run; undefined until the page has read it. */
  run?: DataHealthRun | null;
  className?: string;
  /** The read; tests pass their own. */
  read?: typeof getDataHealth;
  /** The repeat-gap read (00693); tests pass their own. */
  readGaps?: typeof getRepeatGaps;
}) {
  const t = useTranslations('insights.dataHealth');
  const tg = useTranslations('insights.dataHealth.gaps');
  // A paused brand expects no answers: its empty window says so (the band above says why).
  const brandPaused = useBrandStore(
    (s) => s.brands.find((b) => b.id === brandId)?.isActive === false,
  );
  const locale = useLocale();
  const f = numberFormat(locale);
  // What came back, for the read it answers. A new window is a new read: the
  // last window's rows stay, dimmed and under their own range, until its
  // answer is in. Emptied and filled again, the card moved the page under it.
  const [result, setResult] = useState<{
    key: string;
    brandId: string;
    /** The range it was read for, as the card writes it. */
    range: string;
    countsRun: boolean;
    data: DataHealth | null;
    failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The run that goes on, above the table: its answers count in it once it ends.
  const { progress: running } = useRunProgress(brandId, {
    enabled: !brandPaused,
    onEnd: () => setAttempt((n) => n + 1),
  });
  const { datePreset, dateFrom, dateTo, region, topic, stage } = filters;
  // The 24-hour view counts the last run: no read until the page knows it.
  const waiting = datePreset === '24h' && run === undefined;
  const runFrom = run?.runDays?.dayFrom;
  const runTo = run?.runDays?.dayTo;
  const lastRunAt = run?.lastRunAt ?? null;
  const answersUntil = run?.answersUntil ?? null;
  const args = useMemo(
    () =>
      dataHealthArgs({ datePreset, dateFrom, dateTo, region, topic, stage }, new Date(), {
        runDays: runFrom && runTo ? { dayFrom: runFrom, dayTo: runTo } : null,
        lastRunAt,
        answersUntil,
      }),
    [datePreset, dateFrom, dateTo, region, topic, stage, runFrom, runTo, lastRunAt, answersUntil],
  );
  const key = `${brandId}|${JSON.stringify(args)}|${attempt}`;
  const range =
    datePreset === 'custom' && dateFrom && dateTo
      ? t('range.custom', { from: dayLabel(dateFrom, locale), to: dayLabel(dateTo, locale) })
      : t(`range.${datePreset === 'custom' ? 'all' : datePreset}`);
  // The 24-hour view counts a finished run, so what it missed is missing today too.
  const countsRun = args.completeTo !== undefined;

  useEffect(() => {
    if (waiting) return;
    let live = true;
    read(brandId, args).then(
      (data) => live && setResult({ key, brandId, range, countsRun, data, failed: false }),
      () => live && setResult({ key, brandId, range, countsRun, data: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [brandId, args, read, key, waiting, range, countsRun]);

  // The prompts a platform keeps leaving empty (00693): the last 7 days
  // whatever the window, under the page's region, topic and stage. A read
  // that fails leaves the lists out; the table above still shows.
  const [gaps, setGaps] = useState<{ key: string; data: RepeatGaps } | null>(null);
  const gapArgs = useMemo(
    () => ({
      ...(region ? { region } : {}),
      ...(topic ? { topicId: topic } : {}),
      ...(stage ? { stage } : {}),
    }),
    [region, topic, stage],
  );
  const gapKey = `${brandId}|${JSON.stringify(gapArgs)}|${attempt}`;
  useEffect(() => {
    if (brandPaused) return;
    let live = true;
    readGaps(brandId, gapArgs).then(
      (data) => live && setGaps({ key: gapKey, data }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [brandId, gapArgs, readGaps, gapKey, brandPaused]);
  const gapData = !brandPaused && gaps?.key === gapKey ? gaps.data : null;

  const current =
    result && (result.key === key || (result.brandId === brandId && !result.failed))
      ? result
      : null;
  const pending = current !== null && current.key !== key;
  const data = current?.data ?? null;

  if (current?.failed) {
    return (
      <ReadError
        compact
        className={className}
        title={t('loadFailed')}
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }

  // What the expected answers come from: "233 prompts in 237 prompt
  // locations" when some prompt runs in more than one place.
  const scope =
    data && data.prompts > 0
      ? data.promptLocations > data.prompts
        ? t('scopeLocations', { prompts: data.prompts, locations: data.promptLocations })
        : t('scopePrompts', { prompts: data.prompts })
      : null;

  return (
    <Card
      className={cn(className, pending && 'opacity-60')}
      aria-busy={pending || undefined}
      data-testid="data-health-card"
    >
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
          {data && !pending && data.rows.length > 0 && <CardImage card="data-health" />}
        </div>
        {data && data.percent !== null && (
          <p className="text-xs text-muted-foreground">
            {t('summary', {
              range: [current?.range, scope].filter(Boolean).join(' · '),
              percent: f.percent(data.percent),
            })}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {running && <TodayRunStrip progress={running} />}
        {!data ? (
          <div className="space-y-2" aria-busy="true" aria-label={t('loading')}>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : data.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(brandPaused ? 'emptyPaused' : 'empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm" aria-label={t('tableLabel')}>
              <thead>
                <tr className="border-b text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pe-3 text-start font-medium">{t('platform')}</th>
                  <th className="w-24 px-2 py-2 text-end font-medium">{t('expected')}</th>
                  <th className="w-24 px-2 py-2 text-end font-medium">{t('received')}</th>
                  <th className="w-24 whitespace-nowrap px-2 py-2 text-end font-medium">
                    {t('caughtUp')}
                  </th>
                  <th className="w-20 px-2 py-2 text-end font-medium">{t('missing')}</th>
                  <th className="w-36 py-2 ps-2 text-end font-medium">{t('lastAnswer')}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.platform} className="border-b last:border-b-0">
                    <td className="py-2.5 pe-3 font-medium">{platformLabel(row.platform)}</td>
                    <td className="px-2 py-2.5 text-end tabular-nums">{f.number(row.expected)}</td>
                    <td className="px-2 py-2.5 text-end tabular-nums">
                      {f.number(row.received)}
                      {row.percent !== null && (
                        <span className="ms-1 text-[11px] text-muted-foreground">
                          ({f.percent(row.percent)})
                        </span>
                      )}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-2.5 text-end tabular-nums',
                        row.caughtUp > 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-muted-foreground',
                      )}
                    >
                      {f.number(row.caughtUp)}
                    </td>
                    <td
                      className={cn(
                        'px-2 py-2.5 text-end font-medium tabular-nums',
                        row.missing > 0
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-muted-foreground',
                      )}
                    >
                      {f.number(row.missing)}
                    </td>
                    <td className="py-2.5 ps-2 text-end text-xs text-muted-foreground tabular-nums">
                      {row.lastAnswerAt ? timeLabel(row.lastAnswerAt, locale) : t('none')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.rows.length > 0 && data.caughtUp > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="caught-up-note">
            {t('caughtUpNote', { count: data.caughtUp })}
          </p>
        )}
        {data && gapData && (
          <>
            <GapList
              testId="repeat-gaps"
              title={tg('title')}
              infoLabel={tg('infoLabel')}
              info={tg('info')}
              listLabel={tg('listLabel')}
              rows={gapData.gaps}
              tone="warn"
              detail={(row) =>
                `${tg('days', { count: row.emptyDays })} · ${tg(`reason.${row.reason ?? 'no_answer'}`)}`
              }
            />
            <GapList
              testId="no-overview-days"
              title={tg('noOverviewTitle')}
              infoLabel={tg('noOverviewInfoLabel')}
              info={tg('noOverviewInfo')}
              listLabel={tg('noOverviewListLabel')}
              rows={gapData.noOverview}
              tone="muted"
              detail={(row) => tg('noOverviewDays', { count: row.noOverviewDays })}
            />
          </>
        )}
        <div className="space-y-1 rounded-lg border border-dashed px-2.5 py-2 text-xs text-muted-foreground">
          <p>{t('footnote')}</p>
          <p>{t((current?.countsRun ?? countsRun) ? 'runNote' : 'pausedNote')}</p>
        </div>
      </CardContent>
    </Card>
  );
}
