'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Unplug } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/navigation';
import { CardImage } from '@/components/card-image';
import { ReadError } from '@/components/brand-visibility/read-error';
import { usePlanContext } from '@/components/providers/plan-provider';
import { CHOOSE_PLAN_HREF } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Skeleton } from '@/components/ui/skeleton';
import { PLANS } from '@/config/plans';
import { useUserRole } from '@/hooks/use-user-role';
import { hideCard, showCard } from '@/lib/actions/user-brand-state';
import { botName } from '@/lib/ai-bot-names';
import {
  FIRST_TIMES_CARD_DAYS,
  FIRST_TIME_KINDS,
  citedPage,
  daysAfterStart,
  firstTimeState,
  firstTimesShape,
  furthestFirstTime,
  lastReachedAt,
  leavesAt,
  nextFirstTime,
  reachedCount,
  shownShape,
  type FirstTime,
  type FirstTimeKind,
  type FirstTimeState,
  type FirstTimes,
  type FirstTimesRead,
  type FirstTimesShape,
} from '@/lib/first-times';
import { brandDayNumber } from '@/lib/insights-value-cards';
import { FIRST_TIMES_CLOSED, FIRST_TIMES_OPEN } from '@/lib/user-brand-state';
import { cn } from '@/lib/utils';
import { getFirstTimes } from '@/lib/visibility-reads';
import { FirstTimeSheet, firstTimePlatform, useFirstTimeDay } from './_first-time-sheet';
import { HideCardButton } from './_hide-card-button';
import { TrafficSetupDialog } from './_traffic-setup-dialog';

const BOTS_HREF = '/dashboard/traffic?tab=bots';
const AUDIT_HREF = '/dashboard/audit';
const PROMPTS_HREF = '/dashboard/prompts/tracked';
const COMPETITORS_HREF = '/dashboard/competitors';
const CITATIONS_HREF = '/dashboard/citations';
const CONTENT_HREF = '/dashboard/content';

/** The first times' read, as the page holds it. */
export interface FirstTimesState {
  read: FirstTimesRead | null;
  failed: boolean;
  reload: () => void;
}

/**
 * The brand's first times, read when Overview opens, beside the page's own
 * reads, and again once a run that was bringing answers in ends (`running`).
 * The demo brand has none.
 */
export function useFirstTimes(
  brandId: string,
  isDemo: boolean | undefined,
  running: boolean,
  readTimes: typeof getFirstTimes = getFirstTimes,
): FirstTimesState {
  const [state, setState] = useState<{
    brandId: string;
    read: FirstTimesRead | null;
    failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!brandId || isDemo) return;
    let live = true;
    readTimes(brandId)
      .then((read) => live && setState({ brandId, read, failed: false }))
      .catch(() => {
        // What was read before stays: a date never changes.
        if (!live) return;
        setState((last) =>
          last?.brandId === brandId && last.read ? last : { brandId, read: null, failed: true },
        );
      });
    return () => {
      live = false;
    };
  }, [brandId, isDemo, running, attempt, readTimes]);
  const reload = useCallback(() => {
    setState((last) => (last?.read ? last : null));
    setAttempt((n) => n + 1);
  }, []);
  const own = state?.brandId === brandId ? state : null;
  return { read: own?.read ?? null, failed: own?.failed ?? false, reload };
}

const rememberKey = (brandId: string) => `ansvisor:first-times:${brandId}`;

/** How the first times last showed on the brand in this browser, or null. */
function remembered(brandId: string): FirstTimesShape | null {
  try {
    const value = window.localStorage.getItem(rememberKey(brandId));
    return value === 'card' || value === 'line' || value === 'none' ? value : null;
  } catch {
    return null;
  }
}

function remember(brandId: string, shape: FirstTimesShape) {
  try {
    window.localStorage.setItem(rememberKey(brandId), shape);
  } catch {
    // Private mode or storage full: the next visit keeps no room for it.
  }
}

/**
 * A brand's first times in AI on Visibility › Overview (#3849): the first AI
 * bot, mention, citation and visit since it was added, each with its day,
 * how long after tracking began, and its proof; one not reached yet says the
 * next useful thing, and a source that isn't connected says so. The whole
 * card for a brand's first 30 days, one line after while something is
 * missing, nothing a week after all four are reached (lib/first-times.ts);
 * Hide folds it to the line and Show opens it, for the person on the brand.
 *
 * While it reads, the room it took last time is kept. Where none was, as on
 * an older brand's first visit, an answer that comes after the page is shown
 * waits for the next visit instead of pushing the page down.
 */
export function FirstTimesCard({
  brandId,
  brandName,
  createdAt,
  state,
  arriving = false,
}: {
  brandId: string;
  brandName: string;
  createdAt: string | null | undefined;
  state: FirstTimesState;
  /** The brand's first answers are on their way. */
  arriving?: boolean;
}) {
  const t = useTranslations('insights.firstTimes');
  const [now] = useState(() => Date.now());
  const [expected] = useState<FirstTimesShape>(() => {
    const day = brandDayNumber(createdAt, now);
    return remembered(brandId) ?? (day !== null && day <= FIRST_TIMES_CARD_DAYS ? 'card' : 'none');
  });
  const [late] = useState(() => state.read === null && expected === 'none');
  const [choice, setChoice] = useState<Pick<FirstTimesRead, 'closed' | 'open'> | null>(null);

  const { read, failed, reload } = state;
  const times = read?.times ?? null;
  const shape = times ? firstTimesShape(times, now) : 'none';
  const shown = read ? shownShape(shape, choice ?? read) : null;
  useEffect(() => {
    if (shown) remember(brandId, shown);
  }, [brandId, shown]);

  if (late) return null;
  if (!read) {
    if (expected === 'none') return null;
    if (failed) return <ReadError compact title={t('loadFailed')} onRetry={reload} />;
    return expected === 'line' ? (
      <Skeleton className="h-[46px] w-full rounded-xl" />
    ) : (
      <CardSkeleton />
    );
  }
  if (!times || shown === 'none') return null;

  // A young brand's card is folded (or not); an older one's line opened (or not).
  const change = async (toCard: boolean) => {
    const before = choice;
    const folds = shape === 'card';
    setChoice(folds ? { closed: !toCard, open: false } : { closed: false, open: toCard });
    const key = folds ? FIRST_TIMES_CLOSED : FIRST_TIMES_OPEN;
    const keep = folds ? !toCard : toCard;
    const saved = await (keep ? hideCard(brandId, key, null) : showCard(brandId, key)).catch(
      () => ({ ok: false }),
    );
    if (!saved.ok) {
      setChoice(before);
      toast.error(t('saveFailed'));
    }
  };

  return shown === 'line' ? (
    <Line times={times} onShow={() => void change(true)} />
  ) : (
    <Card
      brandId={brandId}
      brandName={brandName}
      times={times}
      now={now}
      arriving={arriving}
      onHide={() => void change(false)}
      onConnected={reload}
    />
  );
}

/** Whether the plan has the AI bot report (AI Traffic › AI bots). */
function useBotsInPlan(): boolean {
  const { planId } = usePlanContext();
  return (PLANS[planId] ?? PLANS.starter).limits.maxBotEventsPerMonth !== 0;
}

function Line({ times, onShow }: { times: FirstTimes; onShow: () => void }) {
  const t = useTranslations('insights.firstTimes');
  const next = nextFirstTime(times, useBotsInPlan());
  return (
    <section
      aria-label={t('label')}
      data-first-times="line"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-2 text-sm"
    >
      <p className="min-w-0 flex-[1_1_14rem]">
        <span className="font-medium">
          {t('line', { reached: reachedCount(times), total: FIRST_TIME_KINDS.length })}
        </span>
        {next && (
          <span className="text-muted-foreground">
            {' '}
            · {t('next', { step: t(`steps.${next}`) })}
          </span>
        )}
      </p>
      <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onShow}>
        {t('show')}
      </Button>
    </section>
  );
}

const FRAME = '@container rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10';
const GRID =
  'mt-5 grid gap-5 @lg:grid-cols-2 @lg:gap-x-6 @lg:gap-y-6 @4xl:grid-cols-4 @4xl:gap-x-5';

function CardSkeleton() {
  return (
    <div className={FRAME} data-first-times="loading">
      <div className="flex items-start gap-3.5">
        <Skeleton className="size-[46px] rounded-full" />
        <div className="flex-1 space-y-2 pt-1">
          <Skeleton className="h-4 w-48 max-w-full" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
      </div>
      <div className={GRID}>
        {FIRST_TIME_KINDS.map((kind) => (
          <Skeleton key={kind} className="h-[150px] w-full @4xl:h-[190px]" />
        ))}
      </div>
    </div>
  );
}

const RING = 46;
const RING_STROKE = 5;
const RING_RADIUS = (RING - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function Ring({ reached, total, label }: { reached: number; total: number; label: string }) {
  const all = reached === total;
  const circle = {
    cx: RING / 2,
    cy: RING / 2,
    r: RING_RADIUS,
    fill: 'none',
    strokeWidth: RING_STROKE,
  };
  return (
    <div className="relative size-[46px] shrink-0">
      <svg viewBox={`0 0 ${RING} ${RING}`} className="size-full -rotate-90" aria-hidden>
        <circle {...circle} className="stroke-muted" />
        {reached > 0 && (
          <circle
            {...circle}
            strokeLinecap={all ? 'butt' : 'round'}
            strokeDasharray={`${(reached / total) * RING_LENGTH} ${RING_LENGTH}`}
            className={
              all
                ? 'stroke-emerald-500 dark:stroke-emerald-400'
                : 'stroke-amber-500 dark:stroke-amber-400'
            }
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums">
        {label}
      </span>
    </div>
  );
}

function Card({
  brandId,
  brandName,
  times,
  now,
  arriving,
  onHide,
  onConnected,
}: {
  brandId: string;
  brandName: string;
  times: FirstTimes;
  now: number;
  arriving: boolean;
  onHide: () => void;
  onConnected: () => void;
}) {
  const t = useTranslations('insights.firstTimes');
  const day = useFirstTimeDay();
  const botsInPlan = useBotsInPlan();
  const [opened, setOpened] = useState<FirstTimeKind | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const total = FIRST_TIME_KINDS.length;
  const reached = reachedCount(times);
  const last = lastReachedAt(times);
  const leaves = leavesAt(times);
  const next = nextFirstTime(times, botsInPlan);
  const began =
    brandDayNumber(times.since, now) === 1
      ? t('beganToday')
      : t('began', { date: day(times.since) });
  const title = t(`titles.${furthestFirstTime(times) ?? 'none'}`);
  const progress = last
    ? t('allReached', { days: daysAfterStart(last, times.since) })
    : reached > 0
      ? t('reached', { reached, total })
      : null;

  return (
    <section aria-label={t('label')} data-first-times="card" data-card="box" className={FRAME}>
      <div className="flex items-start gap-3.5">
        <Ring reached={reached} total={total} label={t('ring', { reached, total })} />
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm font-semibold" data-card-image="skip">
            {title} <InfoTip label={t('aboutLabel')} text={t('about')} />
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[progress, began].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {/* Its days are its own, whatever the page's range. */}
          {reached > 0 && <CardImage card="first-times-in-ai" title={title} range="" />}
          <HideCardButton label={t('hide')} onHide={onHide} />
        </div>
      </div>
      <ol className={GRID}>
        {FIRST_TIME_KINDS.map((kind, i) => (
          <Step
            key={kind}
            index={i}
            kind={kind}
            state={firstTimeState(kind, times, botsInPlan)}
            time={times.first[kind] ?? null}
            since={times.since}
            next={next === kind}
            arriving={arriving}
            onOpen={() => setOpened(kind)}
            onSetup={() => setSetupOpen(true)}
          />
        ))}
      </ol>
      {leaves && (
        <p className="mt-4 border-t pt-3 text-xs text-muted-foreground" data-card-image="skip">
          {t('leaves', { date: day(leaves) })}
        </p>
      )}
      <FirstTimeSheet
        kind={opened}
        time={opened ? (times.first[opened] ?? null) : null}
        brandName={brandName}
        onClose={() => setOpened(null)}
      />
      <TrafficSetupDialog
        brandId={brandId}
        open={setupOpen}
        onOpenChange={setSetupOpen}
        onConnected={onConnected}
      />
    </section>
  );
}

/** What a step not reached says and offers: its message, and where its button goes. */
function nextThing(
  kind: FirstTimeKind,
  state: Exclude<FirstTimeState, 'done'>,
  arriving: boolean,
): { line: string; href: string | null; needs?: 'manage' | 'admin' } {
  switch (kind) {
    case 'bot':
      if (state === 'locked') return { line: 'botLocked', href: CHOOSE_PLAN_HREF, needs: 'admin' };
      if (state === 'off') return { line: 'botOff', href: BOTS_HREF, needs: 'manage' };
      return { line: 'botWait', href: AUDIT_HREF };
    case 'mention':
      return arriving
        ? { line: 'mentionArriving', href: PROMPTS_HREF }
        : { line: 'mentionWait', href: COMPETITORS_HREF };
    case 'citation':
      return arriving
        ? { line: 'citationArriving', href: AUDIT_HREF }
        : { line: 'citationWait', href: CITATIONS_HREF };
    case 'visit':
      // Set up in place: the three ways to see AI visits.
      return state === 'off'
        ? { line: 'visitOff', href: null, needs: 'manage' }
        : { line: 'visitWait', href: CONTENT_HREF };
  }
}

function Step({
  index,
  kind,
  state,
  time,
  since,
  next,
  arriving,
  onOpen,
  onSetup,
}: {
  index: number;
  kind: FirstTimeKind;
  state: FirstTimeState;
  time: FirstTime | null;
  since: string;
  next: boolean;
  arriving: boolean;
  onOpen: () => void;
  onSetup: () => void;
}) {
  const t = useTranslations('insights.firstTimes');
  const day = useFirstTimeDay();
  const { canManage, canAdmin } = useUserRole();
  const name = t(`steps.${kind}`);
  const isLast = index === FIRST_TIME_KINDS.length - 1;

  let when: ReactNode;
  let line: ReactNode;
  let action: ReactNode = null;
  if (time) {
    when = (
      <>
        <p className="text-lg leading-tight font-semibold tabular-nums">{day(time.at)}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {t('after', { days: daysAfterStart(time.at, since) })}
        </p>
      </>
    );
    line = <Fact kind={kind} time={time} />;
    action = (
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t('openLabel', { step: name })}
        onClick={onOpen}
      >
        {t('open')}
      </Button>
    );
  } else if (state !== 'done') {
    const thing = nextThing(kind, state, arriving);
    const allowed =
      thing.needs === 'manage' ? canManage : thing.needs === 'admin' ? canAdmin : true;
    const label = t(`todo.${thing.line}.action` as 'todo.botOff.action');
    const variant = next ? 'default' : 'outline';
    const waitsForAnswers = arriving && (kind === 'mention' || kind === 'citation');
    when = (
      <p
        className={cn(
          'inline-flex rounded-full px-2 py-0.5 text-xs',
          state === 'off'
            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
            : 'bg-muted text-muted-foreground',
        )}
      >
        {t(
          state === 'off'
            ? 'chips.off'
            : state === 'locked'
              ? 'chips.locked'
              : waitsForAnswers
                ? 'chips.arriving'
                : 'chips.wait',
        )}
      </p>
    );
    line = t(`todo.${thing.line}.line` as 'todo.botOff.line');
    if (allowed) {
      action = thing.href ? (
        <Link href={thing.href} className={buttonVariants({ variant, size: 'sm' })}>
          {label}
        </Link>
      ) : (
        <Button type="button" variant={variant} size="sm" onClick={onSetup}>
          {label}
        </Button>
      );
    }
  }

  return (
    <li
      data-step={kind}
      data-state={state}
      className="relative flex min-w-0 gap-3 @4xl:flex-col @4xl:gap-2.5"
    >
      {/* The rail to the next step: down on one column, across on four. */}
      {!isLast && (
        <>
          <span
            aria-hidden
            className="absolute start-[13.5px] top-7 -bottom-5 w-px bg-border @lg:hidden"
          />
          <span
            aria-hidden
            className="absolute start-7 -end-5 top-[13.5px] hidden h-px bg-border @4xl:block"
          />
        </>
      )}
      <span
        aria-hidden
        className={cn(
          'relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full',
          state === 'done'
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
            : state === 'off'
              ? 'bg-muted text-muted-foreground'
              : 'border-2 border-dashed border-muted-foreground/40 bg-card text-xs font-semibold text-muted-foreground tabular-nums',
        )}
      >
        {state === 'done' ? (
          <Check className="size-4" />
        ) : state === 'off' ? (
          <Unplug className="size-3.5" />
        ) : (
          index + 1
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <div>
          <p className="text-sm font-medium">{name}</p>
          <div className="mt-1">{when}</div>
        </div>
        <p className="text-[13px] leading-5 break-words text-muted-foreground">{line}</p>
        {action && (
          <div className="mt-auto pt-1" data-card-image="skip">
            {action}
          </div>
        )}
      </div>
    </li>
  );
}

/** A reached step's one line: what happened, with the page or prompt it happened on. */
function Fact({ kind, time }: { kind: FirstTimeKind; time: FirstTime }) {
  const t = useTranslations('insights.firstTimes.facts');
  const { proof } = time;
  const page = kind === 'citation' ? citedPage(proof.url) : proof.page;
  const about = kind === 'mention' ? proof.prompt : page;
  const values = {
    who: kind === 'bot' ? botName(proof.bot ?? '') : (firstTimePlatform(kind, time) ?? 'AI'),
    about: about ?? '',
    b: (chunks: ReactNode) => (
      <b className="font-medium text-foreground" dir={kind === 'mention' ? 'auto' : 'ltr'}>
        {chunks}
      </b>
    ),
  };
  return t.rich(about ? kind : (`${kind}Plain` as const), values);
}
