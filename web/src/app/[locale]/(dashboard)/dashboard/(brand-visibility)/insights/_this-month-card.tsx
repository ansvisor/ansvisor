'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTip } from '@/components/settings/info-tip';
import { ReadError } from '@/components/brand-visibility/read-error';
import { HideCardButton } from './_hide-card-button';
import { ActionIcon } from '@/components/action-center/action-table';
import { actionTexts } from '@/lib/action-center/display';
import { platformLabel } from '@/config/platform-labels';
import { getPlatformColor } from '@/lib/platform-colors';
import { getThisMonthWork, type ThisMonthWorkResult } from '@/lib/actions/insights-this-month';
import {
  monthSoFar,
  ringArcs,
  savedTimeParts,
  type FeedResult,
  type ThisMonthFeedItem,
  type ThisMonthWork,
} from '@/lib/insights-this-month';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';

const ACTION_CENTER_HREF = '/dashboard/action-center';
const RING = 132;
const RING_STROKE = 12;
const RING_RADIUS = (RING - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** The card's height while it reads, so nothing below it moves when it arrives. */
const CARD_MIN_HEIGHT = 'min-h-[420px]';

function Ring({ work }: { work: ThisMonthWork }) {
  const t = useTranslations('insights.thisMonth');
  const arcs = ringArcs(work.byAgents, work.withYou, RING_CIRCUMFERENCE);
  const center = RING / 2;
  return (
    <div className="relative h-[132px] w-[132px] shrink-0">
      <svg
        width={RING}
        height={RING}
        viewBox={`0 0 ${RING} ${RING}`}
        className="-rotate-90"
        aria-hidden
      >
        <circle
          cx={center}
          cy={center}
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_STROKE}
          className="stroke-muted"
        />
        {arcs.agents > 0 && (
          <circle
            data-arc="agents"
            cx={center}
            cy={center}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${arcs.agents} ${RING_CIRCUMFERENCE}`}
            className="stroke-emerald-600 dark:stroke-emerald-400"
          />
        )}
        {arcs.you > 0 && (
          <circle
            data-arc="you"
            cx={center}
            cy={center}
            r={RING_RADIUS}
            fill="none"
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${arcs.you} ${RING_CIRCUMFERENCE}`}
            strokeDashoffset={arcs.youOffset}
            className="stroke-amber-500 dark:stroke-amber-400"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl leading-none font-semibold tabular-nums">{work.completed}</span>
        <span className="mt-1 text-xs text-muted-foreground">
          {t('completed', { count: work.completed })}
        </span>
      </div>
    </div>
  );
}

function MovedUpBars({ platforms }: { platforms: { platform: string; count: number }[] }) {
  const t = useTranslations('insights.thisMonth');
  const max = Math.max(1, ...platforms.map((p) => p.count));
  if (platforms.length === 0) return <div className="mt-2 h-[22px]" aria-hidden />;
  return (
    <div className="mt-2 flex h-[22px] items-end gap-[3px]">
      {platforms.map((p) => {
        const label = t('movedUpBar', { platform: platformLabel(p.platform), count: p.count });
        return (
          <span
            key={p.platform}
            title={label}
            aria-label={label}
            role="img"
            className="flex-1 rounded-[2px] bg-emerald-600/85 dark:bg-emerald-400/85"
            style={{ height: `${Math.max(15, (p.count / max) * 100)}%` }}
          />
        );
      })}
    </div>
  );
}

function ResultTag({ result }: { result: FeedResult }) {
  const t = useTranslations('insights.thisMonth');
  const chip = 'rounded-md px-2 py-0.5 text-xs tabular-nums';
  const now = cn(
    chip,
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-400',
  );
  if (result.kind === 'measuring') {
    return <span className={cn(chip, 'bg-muted text-muted-foreground')}>{t('measuring')}</span>;
  }
  const before =
    result.kind === 'rank' ? `#${result.before}` : result.before > 0 ? String(result.before) : '—';
  const after =
    result.kind === 'rank' ? `#${result.after}` : t('citations', { count: result.after });
  return (
    <span
      className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold"
      aria-label={
        result.kind === 'rank'
          ? t('rankLabel', { before: result.before, after: result.after })
          : t('citationsLabel', { before: result.before, after: result.after })
      }
    >
      <span className={cn(chip, 'bg-muted text-muted-foreground')}>{before}</span>
      <span aria-hidden>→</span>
      <span className={now}>{after}</span>
    </span>
  );
}

function FeedRow({ item, now }: { item: ThisMonthFeedItem; now: Date }) {
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTypes = useTranslations('actionCenter.actionCategories');
  const format = useFormatter();
  const texts = actionTexts(
    { kind: item.kind, payload: item.payload } as Parameters<typeof actionTexts>[0],
    tTexts,
  );
  const platform = item.result?.kind === 'rank' ? item.result.platform : null;
  return (
    <li className="grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-3">
      <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-muted">
        <ActionIcon
          kind={item.kind}
          category={item.category}
          className="h-4 w-4 text-muted-foreground"
        />
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm">{texts.title}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
          <span>{tTypes(item.category)}</span>
          <span aria-hidden>·</span>
          <span>{format.relativeTime(new Date(item.completedAt), now)}</span>
          {platform && (
            <>
              <span aria-hidden>·</span>
              <span
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ background: getPlatformColor(platform) }}
                aria-hidden
              />
              <span className="truncate">{platformLabel(platform)}</span>
            </>
          )}
        </p>
      </div>
      {item.result ? <ResultTag result={item.result} /> : <span />}
    </li>
  );
}

/**
 * "Ansvisor this month for you" (Plan v3 item 4) on Visibility › Overview:
 * the month's completed actions in a ring (by agents on their own, or with
 * you), the time they saved (estimated, its method behind the (i)), the
 * prompts whose position rose, the last three with their measured result,
 * and the open actions waiting. Its own read; the space is held while it
 * reads, and a failed read says so in place with Retry.
 */
export function ThisMonthCard({
  brandId,
  className,
  read = getThisMonthWork,
  now: nowProp,
  onHide,
}: {
  brandId: string;
  className?: string;
  read?: typeof getThisMonthWork;
  /** Hides the card for the person on the brand (the Overview's value cards). */
  onHide?: () => void;
  /** For tests: the moment the month is read up to. */
  now?: Date;
}) {
  const t = useTranslations('insights.thisMonth');
  const locale = useLocale();
  const f = numberFormat(locale);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; value: ThisMonthWorkResult } | null>(null);
  // The moment is fixed per brand and attempt, so a re-render doesn't read again.
  const now = useMemo(() => nowProp ?? new Date(), [nowProp, brandId, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = `${brandId}|${attempt}`;

  useEffect(() => {
    let live = true;
    read(brandId, monthSoFar(now))
      .then((value) => live && setResult({ key, value }))
      .catch(() => live && setResult({ key, value: { ok: false } }));
    return () => {
      live = false;
    };
  }, [brandId, key, now, read]);

  const shown = result?.key === key ? result.value : null;
  if (shown && !shown.ok) {
    return (
      <ReadError
        compact
        title={t('readError')}
        onRetry={() => setAttempt((n) => n + 1)}
        className={cn(CARD_MIN_HEIGHT, className)}
      />
    );
  }
  const work = shown?.ok ? shown.work : null;
  const month = new Intl.DateTimeFormat(locale, { month: 'long' }).format(now);
  const saved = work?.savedMinutes != null ? savedTimeParts(work.savedMinutes) : null;

  return (
    <Card className={cn(CARD_MIN_HEIGHT, className)} data-testid="this-month-card">
      <CardHeader className="pb-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('title')}
            </CardTitle>
            <InfoTip label={t('infoLabel')} text={t('info')} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
              {month}
            </span>
            {onHide && <HideCardButton label={t('hide')} onHide={onHide} />}
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {!work ? (
          <div className="mt-4 space-y-4" aria-busy="true" aria-label={t('loading')}>
            <div className="flex items-center gap-5">
              <Skeleton className="h-[132px] w-[132px] shrink-0 rounded-full" />
              <div className="grid flex-1 grid-cols-2 gap-2.5">
                <Skeleton className="h-[88px] rounded-xl" />
                <Skeleton className="h-[88px] rounded-xl" />
              </div>
            </div>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <>
            <div className="my-4 flex flex-wrap items-center gap-5">
              <Ring work={work} />
              <div className="min-w-[220px] flex-1">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-muted/60 px-3.5 py-3">
                    <p className="text-2xl font-semibold tabular-nums">
                      {saved ? t('saved', { unit: saved.unit, value: saved.value }) : '—'}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('savedLabel')}{' '}
                      <InfoTip
                        label={t('savedInfoLabel')}
                        text={t('savedInfo')}
                        className="ms-0.5"
                      />
                    </p>
                  </div>
                  <div className="rounded-xl bg-muted/60 px-3.5 py-3">
                    <p className="text-2xl font-semibold tabular-nums">
                      {work.movedUp ? f.number(work.movedUp.count) : '—'}
                      {work.movedUp && work.movedUp.count > 0 && (
                        <span
                          className="ms-1 text-sm text-emerald-600 dark:text-emerald-400"
                          aria-hidden
                        >
                          ▲
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('movedUp', { count: work.movedUp?.count ?? 0 })}{' '}
                      <InfoTip
                        label={t('movedUpInfoLabel')}
                        text={t('movedUpInfo')}
                        className="ms-0.5"
                      />
                    </p>
                    <MovedUpBars platforms={work.movedUp?.platforms ?? []} />
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400"
                      aria-hidden
                    />
                    {t('byAgents', { count: work.byAgents })}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400"
                      aria-hidden
                    />
                    {t('withYou', { count: work.withYou })}
                  </span>
                </div>
              </div>
            </div>
            <div className="mb-4 border-t pt-3.5">
              {work.recent.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">{t('empty')}</p>
              ) : (
                <ul className="flex flex-col gap-2.5" aria-label={t('feedLabel')}>
                  {work.recent.map((item) => (
                    <FeedRow key={item.id} item={item} now={now} />
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-auto flex items-center justify-between gap-3 border-t pt-3.5 text-sm text-muted-foreground">
              <span>{t('open', { count: work.open })}</span>
              <Link
                href={ACTION_CENTER_HREF}
                className="flex shrink-0 items-center gap-1 font-medium text-foreground hover:underline"
              >
                {t('actionCenter')}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
