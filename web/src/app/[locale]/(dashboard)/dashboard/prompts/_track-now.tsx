'use client';

import { useCallback, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useFailureToast } from '@/hooks/use-failure-toast';
import { trackPromptsNow } from '@/lib/track-now';
import { FIRST_PROMPTS, isNewBrand } from '@/lib/onboarding/first-prompts';
import { loadTrackingJob, saveTrackingJob } from '@/lib/tracking-job-store';

/**
 * Track now on Tracked Prompts (the brand's Manage prompts page called it
 * Analyze Prompts): the active prompts with no answers yet, said in the
 * table's status line, and a tracking run for them, or for the selected
 * ones, without leaving the page. The run is saved as the brand's tracking
 * job, so Visibility follows it; the line links there.
 */

/** Where a run's progress and its answers show: Visibility, which follows the saved job. */
export const TRACK_NOW_ANSWERS_HREF = '/dashboard/insights';

/**
 * How long after Track now its prompts still without answers say "Arriving
 * now" and the table reads them again. A run's answers take a minute or two,
 * longer at busy times; one still without any after this is said as before.
 */
export const TRACK_NOW_ARRIVING_MS = 30 * 60 * 1000;

/**
 * How long after Track now the table keeps being read whatever is still
 * arriving: a prompt's first answer takes it off `arriving`, and its other
 * platforms' answers land in the next minute or two.
 */
export const TRACK_NOW_SETTLE_MS = 5 * 60 * 1000;

interface Asked {
  brandId: string;
  ids: Set<string>;
  /** When the last of them was asked for. */
  at: number;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * A new brand's prompts just added: the server asks AI its first ones within
 * a minute (server/src/lib/first-picks.js), so until TRACK_NOW_ARRIVING_MS
 * their answers are on the way, not waiting for the daily run. None once the
 * brand is no longer new or tracks more than its first prompts.
 */
export function askedAtOnce(
  prompts: readonly { id: string; createdAt: string; isActive: boolean }[],
  brandCreatedAt: string | undefined,
  now: number,
): ReadonlySet<string> {
  const active = prompts.filter((p) => p.isActive);
  if (!isNewBrand(brandCreatedAt, now) || active.length > FIRST_PROMPTS) return NONE;
  return new Set(
    active.filter((p) => now - Date.parse(p.createdAt) < TRACK_NOW_ARRIVING_MS).map((p) => p.id),
  );
}

/** A Track now run saved in this browser within the last half hour, as Asked. */
function restoredAsk(): Asked | null {
  const job = typeof window === 'undefined' ? null : loadTrackingJob();
  if (!job?.promptIds?.length || Date.now() - job.startedAt > TRACK_NOW_ARRIVING_MS) return null;
  return { brandId: job.brandId, ids: new Set(job.promptIds), at: job.startedAt };
}

/**
 * The prompts with no answers yet, and Track now for some of them.
 *
 * `ids`: the brand's active prompts with no answers yet, as the table's own
 * read gives them (getPromptsPageData, for admins and managers), read again
 * with it after the prompts change; null when unread, or for those who
 * can't track. `activeIds`: the brand's active prompts on the page; a
 * prompt without answers counts only while it is one of them. `now`: the
 * page's clock, for how long asked prompts are said to be arriving.
 */
export function useTrackNow({
  brandId,
  ids: withoutAnswers,
  activeIds,
  atOnce = NONE,
  now,
}: {
  brandId: string | null;
  ids: readonly string[] | null;
  activeIds: ReadonlySet<string>;
  /** Added just now and asked by the server itself (askedAtOnce). */
  atOnce?: ReadonlySet<string>;
  now: number;
}) {
  const t = useTranslations('prompts.trackNow');
  const failureToast = useFailureToast();
  // Asked for in this visit, or by a run saved here in the last half hour:
  // left out of the count, as the brand's page did.
  const [asked, setAsked] = useState<Asked | null>(restoredAsk);
  const [starting, setStarting] = useState(false);
  // The run started from here, for the status line.
  const [started, setStarted] = useState<{ brandId: string; count: number } | null>(() => {
    const restored = restoredAsk();
    return restored ? { brandId: restored.brandId, count: restored.ids.size } : null;
  });

  const ids = useMemo(() => {
    // Unread, the line says nothing: a failed read isn't "no answers".
    if (!brandId || !withoutAnswers) return [];
    const done = asked?.brandId === brandId ? asked.ids : null;
    return withoutAnswers.filter((id) => activeIds.has(id) && !done?.has(id) && !atOnce.has(id));
  }, [brandId, withoutAnswers, asked, activeIds, atOnce]);
  const noAnswers = useMemo(() => new Set(ids), [ids]);
  // Asked for and still without answers, for a while: their rows say
  // "Arriving now", and the table is read again until they're in.
  const arriving = useMemo(() => {
    if (!brandId || !withoutAnswers) return NONE;
    const here =
      asked?.brandId === brandId && now - asked.at <= TRACK_NOW_ARRIVING_MS ? asked.ids : NONE;
    return new Set(
      withoutAnswers.filter((id) => activeIds.has(id) && (here.has(id) || atOnce.has(id))),
    );
  }, [brandId, withoutAnswers, asked, activeIds, atOnce, now]);
  const settling = asked?.brandId === brandId && now - asked.at < TRACK_NOW_SETTLE_MS;
  // Every prompt asked for here, answered or not, for as long as they are
  // said to be arriving: the platforms' bar counts their answers in.
  const askedIds = useMemo(() => {
    if (!brandId || asked?.brandId !== brandId || now - asked.at > TRACK_NOW_ARRIVING_MS)
      return NONE;
    return new Set([...asked.ids].filter((id) => activeIds.has(id)));
  }, [brandId, asked, activeIds, now]);

  const start = useCallback(
    async (promptIds: string[], { resumed = false }: { resumed?: boolean } = {}) => {
      if (!brandId || promptIds.length === 0) return;
      if (starting) {
        // A run is starting already: resumed prompts still get tonight's run.
        if (resumed) toast.success(t('resumedLater', { count: promptIds.length }));
        return;
      }
      setStarting(true);
      try {
        const result = resumed
          ? await trackPromptsNow(brandId, promptIds, { resumed })
          : await trackPromptsNow(brandId, promptIds);
        if (!result.ok) {
          // The day's limit for tracking now (Enterprise), in the person's language.
          const why = result.code === 'daily_ceiling' ? t('ceiling') : result.message;
          // The plan isn't active: the upgrade dialog, as the guarded buttons do.
          if (result.status === 402) failureToast('subscription');
          // Resumed all the same: the daily run tracks them (the plan's
          // on-demand runs for today are used, or the wait between runs).
          else if (resumed)
            toast.success(
              t('resumedLater', { count: promptIds.length }),
              why ? { description: why } : undefined,
            );
          else toast.error(t('failed'), why ? { description: why } : undefined);
          return;
        }
        // Started, or answered meanwhile: either way, these have nothing left to start.
        // Those left for the daily run aren't arriving: they stay in the count.
        const later = new Set(result.jobId === null ? [] : result.later);
        const sent = promptIds.filter((id) => !later.has(id));
        const at = Date.now();
        setAsked((prev) => ({
          brandId,
          ids: new Set([...(prev?.brandId === brandId ? prev.ids : []), ...sent]),
          at,
        }));
        if (result.jobId === null) {
          if (resumed) toast.success(t('resumedAnswered', { count: promptIds.length }));
          else toast.info(t('alreadyAnswered'));
          return;
        }
        saveTrackingJob({ jobId: result.jobId, brandId, startedAt: at, promptIds: sent });
        setStarted({ brandId, count: result.count });
        toast.success(t(resumed ? 'resumedTracking' : 'startedToast', { count: result.count }), {
          description: later.size > 0 ? t('laterBody', { count: later.size }) : t('startedBody'),
        });
      } finally {
        setStarting(false);
      }
    },
    [brandId, starting, failureToast, t],
  );

  return {
    /** The active prompts with no answers yet, those asked for here aside. */
    noAnswers,
    /** The active prompts, and those with an answer. */
    activeCount: activeIds.size,
    answeredCount: activeIds.size - (withoutAnswers ?? []).filter((id) => activeIds.has(id)).length,
    /** Asked for here and still without answers, for TRACK_NOW_ARRIVING_MS. */
    arriving,
    /** Asked for here in the last TRACK_NOW_SETTLE_MS: its later answers still land. */
    settling,
    /** Every active prompt asked for here, answered or not, for TRACK_NOW_ARRIVING_MS. */
    askedIds,
    starting,
    /** How many the run started from here tracks, on this brand; null before one. */
    startedCount: started && started.brandId === brandId ? started.count : null,
    /** Track these now; `resumed` for prompts just resumed (their toast says so). */
    start,
  };
}

/**
 * "● 7 of 10 prompts answered · Track now" in the table's status line,
 * then "● Tracking 3 prompts now · See answers" once a run starts. Track now
 * is left out for those who can't track (the line isn't shown to them).
 */
export function TrackNowLine({
  count,
  answered,
  active,
  starting,
  startedCount,
  onTrack,
}: {
  /** Active prompts with no answers yet. */
  count: number;
  /** Active prompts with an answer, of `active`. */
  answered: number;
  active: number;
  starting: boolean;
  /** The run started from here, if any. */
  startedCount: number | null;
  onTrack: () => void;
}) {
  const t = useTranslations('prompts.trackNow');
  const format = useFormatter();
  if (count === 0 && startedCount === null && !starting) return null;
  const linkClass =
    'rounded-sm font-medium text-foreground underline underline-offset-2 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';
  return (
    <>
      {startedCount !== null && (
        <p
          data-track-now="started"
          role="status"
          className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
        >
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          <span>{t('started', { count: startedCount })}</span>
          <span aria-hidden>·</span>
          <Link href={TRACK_NOW_ANSWERS_HREF} className={linkClass}>
            {t('seeAnswers')}
          </Link>
        </p>
      )}
      {(count > 0 || starting) && (
        <p
          data-track-now="waiting"
          className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
          title={t('hint', { count })}
        >
          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
          {starting ? (
            <span role="status" className="inline-flex items-center gap-1">
              <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
              {t('starting')}
            </span>
          ) : (
            <>
              <span>{t('answered', { answered: format.number(answered), active })}</span>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={onTrack}
                aria-label={t('trackLabel', { count })}
                className={linkClass}
              >
                {t('track')}
              </button>
            </>
          )}
        </p>
      )}
    </>
  );
}

/**
 * In the same place while the day's run goes on: "Daily tracking is running
 * · 982 of 1,250 prompts answered". No Track now: the run asks them all.
 */
export function DailyRunLine({ answered, prompts }: { answered: number; prompts: number }) {
  const t = useTranslations('prompts.today');
  const format = useFormatter();
  return (
    <p
      data-track-now="daily"
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums"
    >
      <Loader2 aria-hidden className="h-3 w-3 shrink-0 animate-spin" />
      {t('line', { answered: format.number(answered), total: format.number(prompts) })}
    </p>
  );
}
