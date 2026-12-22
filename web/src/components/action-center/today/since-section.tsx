'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';
import { dayIn, nextDay } from '@/lib/time-zone';
import { signalTexts } from '@/lib/signals/display';
import type { Signal } from '@/lib/signals/map';
import type { TodayStanding } from '@/lib/action-center/focus';
import { ChevronDown } from 'lucide-react';
import {
  CHANGE_PERIODS,
  GROUP_TITLE_KINDS,
  asSentence,
  changeDirection,
  groupChanges,
  rivalNames,
  largestRivalMove,
  type ChangeDirection,
  type ChangeGroup,
  type ChangePeriod,
  type ChangeSeen,
  type PeriodStanding,
} from '@/lib/action-center/since';
import { writeChangesPeriod } from '@/lib/action-center/changes-period';
import { getTodayChanges, type TodayChanges } from '@/lib/actions/today-changes';
import { useBrandStore } from '@/stores/use-brand-store';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { InfoTip } from '@/components/settings/info-tip';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { actionHref } from '@/lib/action-center/queue';
import { TodaySection, changeTone, useScore } from './today-parts';
import { useTodayPart, type TodayLoad, type TodayVisit } from './use-today';

const SIGNALS_HREF = '/dashboard/action-center/signals';
const signalHref = (id: string) => `${SIGNALS_HREF}?signal=${id}`;

const PILL: Record<ChangeDirection, string> = {
  up: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  down: 'bg-orange-500/15 text-orange-800 dark:text-orange-300',
  rival: 'border text-muted-foreground',
};

/**
 * "Since yesterday", or "Since Friday" when the window starts before
 * yesterday; over 7 or 30 days, "Changes in the last 7 days".
 */
export function useSinceTitle() {
  const t = useTranslations('actionCenter.today.since');
  const format = useFormatter();
  return (since: string, zone: string, period: ChangePeriod = 'yesterday') => {
    if (period !== 'yesterday') return t('titlePeriod', { days: period === '7d' ? 7 : 30 });
    const today = dayIn(Date.now(), zone);
    const start = dayIn(since, zone);
    return nextDay(start) >= today
      ? t('title')
      : t('titleDay', {
          day: format.dateTime(new Date(since), { weekday: 'long', timeZone: zone }),
        });
  };
}

/**
 * Changes in the last 7 days on Action Center › Today (Plan v3, item 8):
 * the 3–5 biggest changes the nightly checks found over the period picked
 * (Yesterday · 7 days · 30 days; the brand's first week opens on Yesterday,
 * then 7 days; the pick is kept per brand in this browser), each marked Up,
 * Down or Rival, with how many of the period's runs it was seen in, a
 * Lasting change tag when it held across runs, its Why? (the signal) and
 * the action it added; over 7 or 30 days, the brand's average score and
 * rank move first. On a quiet Yesterday, that nothing big changed, with the
 * score from Where you stand's read. Signals whose section is off the
 * person's menu aren't listed. Read with Today's other parts from the
 * person's last visit (getTodayStart), again on a new pick, and stays away
 * when the read fails.
 */
export function SinceSection({
  read,
  visit,
  zone,
  standing,
  onSummary,
  onSignals,
}: {
  /** The changes' read, started with Today's others; null until the day is known. */
  read: Promise<TodayChanges | null> | null;
  visit: TodayVisit;
  zone: string;
  standing: TodayLoad<TodayStanding | null>;
  /** What the header's line says: the window's title and how many changes. */
  onSummary: (summary: { title: string; count: number } | null) => void;
  /** The changes listed, once read (null till then): Chat's side panel sees them. */
  onSignals?: (signals: Signal[] | null) => void;
}) {
  const t = useTranslations('actionCenter.today.since');
  const tToday = useTranslations('actionCenter.today');
  const titleOf = useSinceTitle();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const hidden = useHiddenMenuSections();
  // The period picked on this visit; null until a pick, then read again over it.
  const [picked, setPicked] = useState<{ period: ChangePeriod; version: number } | null>(null);
  const again = () =>
    getTodayChanges(brandId!, visit.seenAt ?? null, [...hidden], picked?.period ?? null);
  const load = useTodayPart(read, again, picked?.version ?? 0);
  const pick = (period: ChangePeriod) => {
    if (!brandId) return;
    writeChangesPeriod(brandId, period);
    setPicked((last) => ({ period, version: (last?.version ?? 0) + 1 }));
    track('today_since_period', { period });
  };

  const { settle } = visit;
  const settled = load.status === 'loading' ? null : load.status;
  const count = load.status === 'ready' ? load.data.total : null;
  const period = load.status === 'ready' ? load.data.period : null;
  // The period showing: the pick at once, so the picker answers before the read does.
  const showing = picked?.period ?? period;
  const title =
    load.status === 'ready' ? titleOf(load.data.since, zone, load.data.period) : t('title');
  useEffect(() => {
    if (settled) settle('since', count);
  }, [settled, count, settle]);
  useEffect(() => {
    onSummary(count === null ? null : { title, count });
  }, [count, title, onSummary]);
  const items = load.status === 'ready' ? load.data.items : null;
  useEffect(() => {
    onSignals?.(items);
  }, [items, onSignals]);

  if (load.status === 'failed') return null;
  const clicked = (signal: Signal | null, target: 'action' | 'signals' | 'why') =>
    track('today_since_clicked', {
      ...(signal ? { kind: signal.kind, direction: changeDirection(signal) } : {}),
      target,
    });
  const quiet = load.status === 'ready' && load.data.items.length === 0;
  const reading = picked !== null && period !== picked.period;

  return (
    <TodaySection
      part="since"
      title={
        <span className="inline-flex items-center gap-1.5">
          {count ? t('titleCount', { title, count }) : title}
          <InfoTip label={t('infoLabel')} text={t('info')} />
        </span>
      }
      aside={
        showing && (
          <PeriodPicker
            period={showing}
            onPick={pick}
            label={t('periods.label')}
            labels={{
              yesterday: t('periods.yesterday'),
              '7d': t('periods.7d'),
              '30d': t('periods.30d'),
            }}
          />
        )
      }
      link={
        quiet
          ? undefined
          : {
              href: SIGNALS_HREF,
              label: tToday('allSignals'),
              onClick: () => clicked(null, 'signals'),
            }
      }
    >
      {load.status === 'loading' ? (
        <SinceSkeleton />
      ) : (
        <div
          aria-busy={reading}
          className={cn('space-y-3 transition-opacity', reading && 'opacity-60')}
        >
          {load.data.standing && (
            <PeriodStandingLine standing={load.data.standing} period={load.data.period} />
          )}
          {quiet && load.data.period === 'yesterday' ? (
            <QuietDay
              standing={standing}
              small={load.data.small}
              onSignals={() => clicked(null, 'signals')}
            />
          ) : quiet ? (
            <p className="text-sm">{t('quietPeriod')}</p>
          ) : (
            <ul>
              {groupChanges(load.data.items).map((group) => (
                <ChangeRow
                  key={group.kind}
                  group={group}
                  seen={load.data.seen}
                  onAction={clicked}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </TodaySection>
  );
}

/** A link over its whole row (AC-06): the row is the link's box, the text stays as it reads. */
const ROW_LINK = 'underline underline-offset-2 after:absolute after:inset-0';

/**
 * One row of Since yesterday. A lone change reads as before, its "An action
 * was added" opening its action from anywhere on the row. Several changes of
 * one kind read as one line ("5 rivals are mentioned far more than you · 1
 * action"), with the action one link opens or, past one, each change's own
 * under Show all.
 */
function ChangeRow({
  group,
  seen,
  onAction,
}: {
  group: ChangeGroup;
  /** How often each change was seen, by signal id. */
  seen: Record<string, ChangeSeen>;
  onAction: (signal: Signal, target: 'action' | 'why') => void;
}) {
  const t = useTranslations('actionCenter.today.since');
  const tTexts = useTranslations('actionCenter.signalTexts');
  const [open, setOpen] = useState(false);
  const [lead] = group.signals;
  const direction = changeDirection(lead);
  const pill = (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-xs font-semibold',
        PILL[direction],
      )}
    >
      {t(`direction.${direction}`)}
    </span>
  );
  const actionLink = (signal: Signal, className: string) =>
    t.rich('actionAdded', {
      link: (chunks) => (
        <Link
          href={actionHref(signal.actionId!)}
          onClick={() => onAction(signal, 'action')}
          className={className}
        >
          {chunks}
        </Link>
      ),
    });

  const why = (signal: Signal) => (
    <Link
      href={signalHref(signal.id)}
      onClick={() => onAction(signal, 'why')}
      className="relative z-10 shrink-0 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
    >
      {t('why')}
    </Link>
  );

  if (group.signals.length === 1) {
    const line = signalTexts(lead, tTexts).title;
    return (
      <li
        data-signal-id={lead.id}
        className={cn(
          'relative flex gap-3 border-t py-3 text-sm leading-relaxed',
          lead.actionId && 'rounded-sm hover:bg-muted/40',
        )}
      >
        {pill}
        <span className="min-w-0 flex-1">
          {lead.actionId ? asSentence(line) : line}
          {lead.actionId && <> {actionLink(lead, ROW_LINK)}</>}
          <SeenLine seen={seen[lead.id]} />
        </span>
        {why(lead)}
      </li>
    );
  }

  const count = group.signals.length;
  // Two or more rivals by name ("Acme, Bravo and 1 more"); else the count, as before.
  const names = GROUP_TITLE_KINDS.includes(group.kind) ? rivalNames(group.signals) : null;
  const title = !GROUP_TITLE_KINDS.includes(group.kind)
    ? t('group.other', { title: signalTexts(lead, tTexts).title, more: count - 1 })
    : names && names.length >= 2
      ? t(`groupNamed.${group.kind}`, {
          names:
            names.length === 2
              ? t('names.two', { first: names[0], second: names[1] })
              : t('names.more', { first: names[0], second: names[1], more: names.length - 2 }),
        })
      : t(`group.${group.kind}`, { count });
  const single = group.actionIds.length === 1 ? group.signals.find((s) => s.actionId) : undefined;
  const listId = `since-group-${group.kind}`;
  const lasting = group.signals.some((signal) => seen[signal.id]?.lasting);
  return (
    <li data-signal-group={group.kind} className="border-t py-3 text-sm leading-relaxed">
      <div className={cn('relative flex gap-3', single && 'rounded-sm hover:bg-muted/40')}>
        {pill}
        <span className="min-w-0 flex-1">
          {title}
          {group.actionIds.length > 0 && (
            <>
              {' · '}
              {single ? (
                <Link
                  href={actionHref(single.actionId!)}
                  onClick={() => onAction(single, 'action')}
                  className={ROW_LINK}
                >
                  {t('groupActions', { count: 1 })}
                </Link>
              ) : (
                t('groupActions', { count: group.actionIds.length })
              )}
            </>
          )}
          {lasting && (
            <span className="mt-0.5 block">
              <LastingTag />
            </span>
          )}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
          className="relative z-10 inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {open ? t('hideGroup') : t('showGroup', { count })}
          <ChevronDown
            aria-hidden="true"
            className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
          />
        </button>
      </div>
      {open && (
        <ul id={listId} className="mt-2 space-y-1.5 border-s ps-3 text-muted-foreground">
          {group.signals.map((signal) => (
            <li key={signal.id} data-signal-id={signal.id}>
              {signal.actionId
                ? asSentence(signalTexts(signal, tTexts).title)
                : signalTexts(signal, tTexts).title}
              {signal.actionId && (
                <> {actionLink(signal, 'underline underline-offset-2 hover:text-foreground')}</>
              )}{' '}
              {why(signal)}
              <SeenLine seen={seen[signal.id]} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** "Seen in 5 of 5 runs", and Lasting change when it held; nothing without a run in the period. */
function SeenLine({ seen }: { seen: ChangeSeen | undefined }) {
  const t = useTranslations('actionCenter.today.since');
  if (!seen || seen.runs === 0) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{t('seen', { seen: seen.seen, runs: seen.runs })}</span>
      {seen.lasting && <LastingTag />}
    </span>
  );
}

/** A change seen across runs up to the latest: the ones tasks come from. */
function LastingTag() {
  const t = useTranslations('actionCenter.today.since');
  return (
    <span className="inline-flex h-5 items-center rounded-full bg-sky-500/10 px-2 text-xs font-medium text-sky-800 dark:bg-sky-400/15 dark:text-sky-300">
      {t('lasting')}
    </span>
  );
}

/** Yesterday · 7 days · 30 days, the one showing pressed, as a row of choices. */
function PeriodPicker({
  period,
  onPick,
  label,
  labels,
}: {
  period: ChangePeriod;
  onPick: (period: ChangePeriod) => void;
  label: string;
  labels: Record<ChangePeriod, string>;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex h-8 items-center gap-0.5 rounded-md border p-0.5 dark:bg-muted/40"
    >
      {CHANGE_PERIODS.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={period === key}
          data-action={`today.since.period.${key}`}
          onClick={() => period !== key && onPick(key)}
          className={cn(
            'flex h-full items-center rounded-[5px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
            period === key ? SEGMENT_ON : SEGMENT_OFF,
          )}
        >
          {labels[key]}
        </button>
      ))}
    </div>
  );
}

/** The period's average score against the one before, and the rank move as #6 → #3. */
function PeriodStandingLine({
  standing,
  period,
}: {
  standing: PeriodStanding;
  period: ChangePeriod;
}) {
  const t = useTranslations('actionCenter.today.since');
  const { score, change } = useScore();
  const moved = standing.rankBefore !== null && standing.rankBefore !== standing.rank;
  return (
    <p
      data-since-standing=""
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
    >
      <span>
        {t('average', { days: period === '7d' ? 7 : 30, score: score(standing.score) })}
        {standing.change !== null && (
          <>
            {' '}
            <span className={changeTone(standing.change)}>({change(standing.change)})</span>
          </>
        )}
      </span>
      <span aria-hidden="true">·</span>
      <span className="inline-flex items-center gap-1">
        {t('rank')}
        {moved && (
          <>
            <RankChip rank={standing.rankBefore!} />
            <span aria-hidden="true">→</span>
          </>
        )}
        <RankChip rank={standing.rank} now />
      </span>
    </p>
  );
}

function RankChip({ rank, now = false }: { rank: number; now?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-md border px-1.5 text-xs font-semibold tabular-nums',
        now ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      #{rank}
    </span>
  );
}

/** Since yesterday reading: three rows shaped as its changes, a pill and a line each. */
export function SinceSkeleton() {
  return (
    <ul aria-hidden="true" data-skeleton="since">
      {[0, 1, 2].map((row) => (
        <li key={row} className="flex items-center gap-3 border-t py-3">
          <Skeleton className="h-[22px] w-12 shrink-0 rounded-full" />
          <Skeleton className="h-[22px] flex-1" />
        </li>
      ))}
    </ul>
  );
}

/**
 * A quiet day: no big change, the score held (or moved a little), and no
 * competitor moved more than a point, from Where you stand's read; then
 * when the next update comes, and where the small moves are.
 */
function QuietDay({
  standing,
  small,
  onSignals,
}: {
  standing: TodayLoad<TodayStanding | null>;
  small: number;
  onSignals: () => void;
}) {
  const t = useTranslations('actionCenter.today.since.quiet');
  const { score, change } = useScore();
  const data = standing.status === 'ready' ? standing.data : null;
  const calm = data ? largestRivalMove(data.competitors) <= 1 : false;
  const line = !data
    ? t('none')
    : data.change === null || Math.abs(data.change) < 0.5
      ? t(calm ? 'heldCalm' : 'held', { score: score(data.score) })
      : t(calm ? 'movedCalm' : 'moved', { score: score(data.score), change: change(data.change) });
  return (
    <div className="space-y-1.5 text-sm">
      <p>{line}</p>
      <p className="text-muted-foreground">
        {t('next')}
        {small > 0 && (
          <>
            {' '}
            {t.rich('small', {
              link: (chunks) => (
                <Link
                  href={SIGNALS_HREF}
                  onClick={onSignals}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {chunks}
                </Link>
              ),
            })}
          </>
        )}
      </p>
    </div>
  );
}
