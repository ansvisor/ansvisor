'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { ArrowRight, ChevronUp, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { GoalCard, GoalEyebrow, goalMainButton } from '@/components/ui/goal-card';
import { useUserRole } from '@/hooks/use-user-role';
import type { CompetitorComparisonData, VisibilityRateTrendData } from '@/lib/actions/tracking';
import { hideCard, showCard } from '@/lib/actions/user-brand-state';
import { readUserBrandState } from '@/lib/visibility-reads';
import type { ContentUsage } from '@/lib/content-usage';
import { firstMoves, type FirstMove, type SincePeriod } from '@/lib/insights-first-moves';
import { contentLeft, type OpportunitySuggestion } from '@/lib/insights-opportunities';
import type { PromptComparison } from '@/lib/insights-same-prompts';
import type { PlatformChange, PlatformTableRow } from '@/lib/insights-summary';
import type { TopicCompetitors } from '@/lib/insights-topics';
import { trendLines } from '@/lib/insights-trend';
import { numberFormat } from '@/lib/number-format';
import { FIRST_MOVES_OPEN, isCardHidden } from '@/lib/user-brand-state';
import { cn } from '@/lib/utils';
import { SummaryLine } from './_summary-line';
import { useWriteTopicContent } from './_use-write-content';

/**
 * Whether "What to do first" is folded into one line on the brand for the
 * person, and Hide and Show to change it. It starts folded until they open it
 * (the owner, 12 Dec 2026), so what is kept is the opening: their own UI
 * state (user_brand_state.hidden, `first-moves-open`, see FIRST_MOVES_OPEN),
 * so it holds on every device. Read when the brand opens, with the page's
 * other reads. Until that answer, the last one known in this browser stands
 * (kept per brand in localStorage), and with none it is one line, so the
 * band never flashes open on the way to the page. A change shows at once
 * and goes back, with a toast, when it doesn't save.
 */
const rememberKey = (brandId: string) => `ansvisor:first-moves-open:${brandId}`;

/** Whether the band was open, as last known in this browser, or null. */
function remembered(brandId: string | undefined): boolean | null {
  if (!brandId || typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(rememberKey(brandId));
    return value === null ? null : value === '1';
  } catch {
    return null;
  }
}

function remember(brandId: string, open: boolean) {
  try {
    window.localStorage.setItem(rememberKey(brandId), open ? '1' : '0');
  } catch {
    // Private mode or storage full: the server's answer still comes.
  }
}

export function useFirstMovesHidden(brandId: string | undefined): {
  hidden: boolean;
  hide: () => void;
  show: () => void;
} {
  const t = useTranslations('insights.firstMoves');
  const [kept, setKept] = useState<{ brandId: string; open: boolean } | null>(() => {
    const known = remembered(brandId);
    return brandId && known !== null ? { brandId, open: known } : null;
  });
  useEffect(() => {
    if (!brandId) return;
    let live = true;
    readUserBrandState(brandId)
      .then((state) => {
        if (live && state) {
          // The open key is kept as a hidden card's is (FIRST_MOVES_OPEN).
          const open = isCardHidden(state.hidden, FIRST_MOVES_OPEN);
          remember(brandId, open);
          setKept({ brandId, open });
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [brandId]);
  const open = kept?.brandId === brandId ? (kept?.open ?? false) : (remembered(brandId) ?? false);

  const change = async (next: boolean) => {
    if (!brandId) return;
    setKept({ brandId, open: next });
    remember(brandId, next);
    let saved = false;
    try {
      // The other way round from a hidden card: opening keeps the key, hiding drops it.
      const result = next
        ? await hideCard(brandId, FIRST_MOVES_OPEN, null)
        : await showCard(brandId, FIRST_MOVES_OPEN);
      saved = result.ok;
    } catch {
      saved = false;
    }
    if (!saved) {
      setKept((now) => (now?.brandId === brandId ? { brandId, open: !next } : now));
      remember(brandId, !next);
      toast.error(t(next ? 'showFailed' : 'hideFailed'));
    }
  };
  return { hidden: !open, hide: () => void change(false), show: () => void change(true) };
}

/**
 * "What to do first" at the top of the Overview, under the filters (the
 * owner's mockup, 1 Dec 2026): on the left your next goal, as Competitors
 * sets it, with a progress bar, and the summary line under it as "Since
 * yesterday"; on the right up to three moves, each a line of what, a line of
 * the measured why and one button: Build my plan (Chat's side panel with the
 * goal in its box, unsent), Create content (a content suggestion for the
 * topic) and Review & track (the item opened on Opportunities, below). All
 * from what the page already read. Without a goal or a move it is the
 * summary line alone; one column below 1100 px. It is the shared dark goal
 * card, as on Competitors and in the Playbook (the owner's mockup, 5 Dec 2026).
 *
 * It is the first part of the Highlights card (_highlights.tsx), so it has no
 * frame of its own. Hide (an icon at its top-end corner) folds the whole band, the goal too,
 * into the summary line as it was before the band, with Show suggestions at
 * its end to bring it back (the owner, 1 Dec 2026). It starts folded, until
 * the person opens it (the owner, 12 Dec 2026: more elegant).
 */
export function FirstMovesBand({
  brandId,
  period,
  rangeLabel,
  filtered = false,
  trend,
  competitors,
  comparison,
  platformChanges,
  answers,
  platforms,
  topics,
  opportunities,
  handled,
  onReview,
  hidden = false,
  onHide,
  onShow,
  stale = null,
  firstDays = false,
}: {
  brandId: string;
  period: SincePeriod;
  /**
   * The range the goal is set over, in words ("last 24 hours"): named on the
   * goal, as on Competitors, so a different goal there is never silent.
   */
  rangeLabel: string;
  /**
   * A topic, region or AI model filter is on: the goal is the filtered
   * board's (the leaderboard's below it), and it says so. Competitors has
   * no filters, so its goal is the unfiltered one.
   */
  filtered?: boolean;
  trend: VisibilityRateTrendData | null;
  competitors: CompetitorComparisonData | null;
  comparison: PromptComparison | null;
  platformChanges: PlatformChange[] | null;
  answers?: number;
  /** The By AI platform rows: only a platform with enough answers can be the lever. */
  platforms: PlatformTableRow[] | null;
  /** Topics vs competitors' data; its table shows only with the trend's points. */
  topics: TopicCompetitors[] | null;
  /** The Opportunities card's read; null until it is back. */
  opportunities: {
    suggestions: OpportunitySuggestion[];
    trackedTopicIds: string[] | null;
    contentUsage: ContentUsage | null;
  } | null;
  /** Suggestions tracked on Opportunities since the page loaded: no longer a move. */
  handled: ReadonlySet<string>;
  /** Review & track: Opportunities opens the item with this key. */
  onReview: (key: string) => void;
  /** Folded: how it starts, until the person opens it (useFirstMovesHidden). */
  hidden?: boolean;
  onHide?: () => void;
  onShow?: () => void;
  /**
   * The brand's figures are old (lib/brand-freshness): the day they are from
   * and whether tracking is paused. The band is then the summary line alone,
   * dated, with no change, no goal and no moves: nothing came in to move them.
   */
  stale?: { day: string | null; paused: boolean } | null;
  /**
   * The brand's first days (lib/insights-first-days): the summary line shows
   * no change and no mover, and says the trend comes from day 3.
   */
  firstDays?: boolean;
}) {
  const t = useTranslations('insights.firstMoves');
  const tGoal = useTranslations('competitors.goal');
  const tOpportunities = useTranslations('insights.opportunities');
  const tActions = useTranslations('readOnly.actions');
  const f = numberFormat(useLocale());
  const format = useFormatter();
  const panel = useChatPanel();
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  // Create content: the suggestion, then its draft written (_use-write-content.ts).
  const writeContent = useWriteTopicContent(brandId, { draft: true });
  const [writing, setWriting] = useState(false);
  const [contentSpent, setContentSpent] = useState(0);
  // Hide and Show hand the focus to each other, so the keyboard isn't lost.
  const hideButton = useRef<HTMLButtonElement>(null);
  const showButton = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    (hidden ? showButton : hideButton).current?.focus();
  }, [hidden]);

  const { goal, count, moves } = useMemo(() => {
    // Topics vs competitors' columns: you and the trend's competitors, as the table shows them.
    const columns =
      trend && trend.points.length > 0
        ? trendLines(trend.entities, trend.points, trend.pinned).map((line) => ({
            key: line.key,
            name: line.name,
          }))
        : null;
    return firstMoves({
      brands: competitors?.brands ?? null,
      providerRows: competitors?.providerRows ?? [],
      eligible: (name) => (platforms ?? []).some((p) => p.name === name && p.status === 'ok'),
      topicMap: columns && topics && topics.length > 0 ? { topics, columns } : null,
      opportunities: opportunities && {
        suggestions: opportunities.suggestions.filter((s) => !handled.has(s.id)),
        trackedTopicIds: opportunities.trackedTopicIds,
        topics,
        entities: trend?.entities ?? null,
      },
      canManage,
    });
  }, [trend, competitors, platforms, topics, opportunities, handled, canManage]);

  const summaryLine = (className?: string, full = false) => (
    <SummaryLine
      since={full ? undefined : t('since', { period })}
      full={full}
      className={className}
      trend={trend}
      competitors={competitors}
      comparison={comparison}
      platformChanges={platformChanges}
      answers={answers}
      firstDays={firstDays}
    />
  );

  // Figures that are old: the whole line, dated, on the dark card, and nothing to aim at.
  if (stale) {
    return (
      <GoalCard
        data-slot="first-moves-stale"
        className="rounded-none border-0 px-4 py-2.5 sm:px-4 sm:py-2.5"
      >
        <SummaryLine
          full
          trend={trend}
          competitors={competitors}
          comparison={comparison}
          platformChanges={platformChanges}
          answers={answers}
          stale={stale}
        />
      </GoalCard>
    );
  }

  // Nothing to aim at and nothing to do: the summary line, as a card of its own.
  if (!goal && moves.length === 0) {
    return summaryLine('px-4 py-2.5');
  }

  // Folded (how it starts): the summary line as it was before the band, and Show
  // suggestions, on the same dark goal card as the band, only narrower (the owner, 5 Dec 2026).
  if (hidden) {
    return (
      <GoalCard
        data-slot="first-moves-hidden"
        className="rounded-none border-0 px-4 py-2.5 sm:px-4 sm:py-2.5"
      >
        <SummaryLine
          full
          trend={trend}
          competitors={competitors}
          comparison={comparison}
          platformChanges={platformChanges}
          answers={answers}
          firstDays={firstDays}
          trailing={
            <Button
              ref={showButton}
              type="button"
              variant="link"
              size="sm"
              data-action="visibility.firstMovesShow"
              className="h-auto px-0 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                toggled.current = true;
                onShow?.();
              }}
            >
              {t('show')}
            </Button>
          }
        />
      </GoalCard>
    );
  }

  const eyebrow = (
    <GoalEyebrow>
      {tGoal(filtered ? 'eyebrowFiltered' : 'eyebrow', { period: rangeLabel })}
    </GoalEyebrow>
  );

  const goalBlock = (() => {
    if (!goal) return null;
    if (goal.kind === 'lowSample') {
      return (
        <div data-slot="first-moves-goal" data-goal="lowSample">
          {eyebrow}
          <p className="mt-1 text-sm text-muted-foreground">{tGoal('lowSample')}</p>
        </div>
      );
    }
    if (goal.kind === 'top') {
      return (
        <div data-slot="first-moves-goal" data-goal="top">
          {eyebrow}
          <h2 className="mt-1 text-xl font-bold tracking-tight">{tGoal('top')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('topLine', {
              count: f.number(count),
              competitor: goal.follower.name,
              gap: f.number(goal.gap, 1),
            })}
          </p>
        </div>
      );
    }
    const { you, rival } = goal;
    if (goal.kind === 'level') {
      return (
        <div data-slot="first-moves-goal" data-goal="level">
          {eyebrow}
          <h2 className="mt-1 text-xl font-bold tracking-tight">
            {tGoal('level', { competitor: rival.name, rank: f.number(you.rank) })}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {tGoal('levelLine', { score: f.number(you.score), rank: f.number(you.rank) })}
          </p>
        </div>
      );
    }
    return (
      <div data-slot="first-moves-goal" data-goal="pass">
        {eyebrow}
        <h2 className="mt-1 text-xl font-bold tracking-tight">
          {tGoal('pass', { competitor: rival.name, rank: f.number(rival.rank) })}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t.rich('passLine', {
            rank: f.number(you.rank),
            count: f.number(count),
            gap: f.number(goal.gap, 1),
            you: f.number(you.score),
            them: f.number(rival.score),
            b: (chunks) => <span className="font-semibold text-foreground">{chunks}</span>,
          })}
        </p>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={goal.progress}
          aria-label={tGoal('progressLabel', {
            percent: f.percent(goal.progress),
            competitor: rival.name,
          })}
          className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            data-slot="goal-progress"
            className="h-full rounded-full bg-green-600 dark:bg-green-400"
            style={{ width: `${goal.progress}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
          <span className="min-w-0 truncate">
            {tGoal('you', { rank: f.number(you.rank), score: f.number(you.score) })}
          </span>
          <span className="min-w-0 truncate text-end">
            {tGoal('them', {
              rank: f.number(rival.rank),
              competitor: rival.name,
              score: f.number(rival.score),
            })}
          </span>
        </div>
      </div>
    );
  })();

  /** Build my plan: the goal and its lever in Chat's box, unsent, as on Competitors. */
  const askForPlan = (move: Extract<FirstMove, { kind: 'platform' }>) => {
    if (!panel || !goal || (goal.kind !== 'pass' && goal.kind !== 'level')) return;
    const { you, rival } = goal;
    panel.fill(
      [
        tGoal('planIntro', {
          kind: goal.kind,
          competitor: rival.name,
          rank: move.rank,
          you: f.number(you.score),
          them: f.number(rival.score),
          gap: f.number(goal.kind === 'pass' ? goal.gap : 0, 1),
        }),
        tGoal('planPlatform', {
          platform: move.lever.platform,
          competitor: rival.name,
          you: f.percent(move.lever.you),
          them: f.percent(move.lever.them),
        }),
        tGoal('planAsk'),
      ].join(' '),
    );
    if (!panel.open) panel.toggle();
  };

  // Create content: one of the month's content suggestions, while any are left.
  const left = contentLeft(opportunities?.contentUsage?.opportunities, contentSpent);
  const periodEnd = opportunities?.contentUsage?.periodEnd;
  const contentFull =
    left !== null && left <= 0
      ? periodEnd
        ? tOpportunities('contentLimitResets', {
            date: format.dateTime(new Date(periodEnd), {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            }),
          })
        : tOpportunities('contentLimit')
      : null;
  const createContent = guard(
    async (move: Extract<FirstMove, { kind: 'topic' }>) => {
      setWriting(true);
      try {
        const written = await writeContent({
          topicId: move.topicId,
          idea: null,
          description: move.topic,
        });
        if (written) setContentSpent((n) => n + 1);
      } finally {
        setWriting(false);
      }
    },
    // As Write this asks: the suggestion is written as a page.
    { action: tActions('createContent') },
  );

  /** A move's what, its measured why and its one button; the first one's button leads. */
  const parts = (
    move: FirstMove,
    first: boolean,
  ): { title: string; why: ReactNode; action: ReactNode } => {
    const variant = first ? 'default' : 'outline';
    // The first move's button is the card's one that shines.
    const buttonClass = cn('gap-1.5', first && goalMainButton);
    if (move.kind === 'platform') {
      const { lever, stronger } = move;
      return {
        title: t('platformTitle', { platform: lever.platform }),
        why: stronger
          ? t('platformWhy', {
              platform: lever.platform,
              you: f.percent(lever.you),
              bestPlatform: stronger.platform,
              best: f.percent(stronger.you),
              rank: f.number(move.rank),
            })
          : t('platformWhyRival', {
              platform: lever.platform,
              competitor: move.rival.name,
              them: f.percent(lever.them),
              you: f.percent(lever.you),
              rank: f.number(move.rank),
            }),
        action: panel?.available && (
          <Button
            type="button"
            size="sm"
            variant={variant}
            data-action="visibility.firstMovesPlan"
            title={tGoal('planTip')}
            className={buttonClass}
            onClick={() => askForPlan(move)}
          >
            {t('buildPlan')}
            <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
          </Button>
        ),
      };
    }
    if (move.kind === 'topic') {
      const hint =
        left === null
          ? t('createContentHint')
          : `${t('createContentHint')} ${tOpportunities('suggestHintQuota')}`;
      return {
        title: t('topicTitle', { topic: move.topic }),
        why: t('topicWhy', {
          you: f.number(move.you, 1),
          leader: move.leader,
          them: f.number(move.them, 1),
        }),
        // The hint sits on a wrapper: a disabled button shows no tooltip.
        action: (
          <span title={contentFull ?? hint}>
            <Button
              type="button"
              size="sm"
              variant={variant}
              data-action="visibility.firstMovesContent"
              className={buttonClass}
              disabled={contentFull !== null || writing}
              onClick={() => void createContent(move)}
            >
              {writing && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {t('createContent')}
            </Button>
          </span>
        ),
      };
    }
    const { item } = move;
    const standing =
      item.standing.kind === 'competitor'
        ? item.standing.name
          ? tOpportunities('competitorLeads', { name: item.standing.name })
          : tOpportunities('leaderScore', { score: f.number(item.standing.score, 1) })
        : item.standing.kind === 'you'
          ? tOpportunities('youLead')
          : null;
    // No search volume here: guessed for a new brand, it can read absurdly
    // high (owner, 12 Dec 2026). Opportunities still shows it.
    const why = (
      item.kind === 'topic'
        ? [t('untracked', { count: item.suggestionIds.length }), standing]
        : [tOpportunities('notTracked')]
    ).filter(Boolean);
    return {
      title:
        item.kind === 'topic'
          ? t('trackTopicTitle', { topic: item.title })
          : t('trackPromptTitle', { prompt: item.title }),
      why: why.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          {part}
        </Fragment>
      )),
      action: (
        <span
          title={
            item.kind === 'topic'
              ? tOpportunities('reviewTrackHint', {
                  count: item.suggestionIds.length,
                  topic: item.title,
                })
              : tOpportunities('trackHint')
          }
        >
          <Button
            type="button"
            size="sm"
            variant={variant}
            data-action="visibility.firstMovesTrack"
            className={buttonClass}
            onClick={() => onReview(item.key)}
          >
            {tOpportunities('reviewTrack')}
          </Button>
        </span>
      ),
    };
  };

  return (
    <GoalCard
      aria-label={t('label')}
      data-slot="first-moves"
      className={cn(
        // Holds its own fold button (absolute) in its corner, off the section's eye.
        'relative grid rounded-none border-0 p-0 sm:p-0',
        moves.length > 0 && 'min-[1100px]:grid-cols-[minmax(0,22.5rem)_minmax(0,1fr)]',
      )}
    >
      {onHide && (
        <div className="absolute end-1.5 top-1.5">
          <HeaderIconAction label={t('hide')}>
            <Button
              ref={hideButton}
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('hide')}
              data-action="visibility.firstMovesHide"
              className="text-muted-foreground"
              onClick={() => {
                toggled.current = true;
                onHide();
              }}
            >
              <ChevronUp className="h-4 w-4" aria-hidden />
            </Button>
          </HeaderIconAction>
        </div>
      )}
      <div
        className={cn(
          'min-w-0 px-4 py-4 sm:px-5',
          onHide && 'pe-10 sm:pe-10',
          onHide && moves.length > 0 && 'min-[1100px]:pe-5',
        )}
      >
        {goalBlock}
        {summaryLine(goalBlock ? 'mt-3.5 border-t pt-3' : undefined)}
      </div>
      {moves.length > 0 && (
        <div
          data-slot="first-moves-list"
          className={cn(
            'min-w-0 border-t px-4 py-3 sm:px-5 min-[1100px]:border-t-0 min-[1100px]:border-s',
            // One move sits in the middle of its column, not at the top with
            // the goal's height empty under it (owner, 12 Dec 2026).
            moves.length === 1 &&
              'min-[1100px]:flex min-[1100px]:flex-col min-[1100px]:justify-center',
          )}
        >
          <div
            className={cn(
              'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5',
              onHide && 'min-[1100px]:pe-6',
            )}
          >
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t('title')}
            </h2>
            <p className="text-xs text-muted-foreground">{t('source', { period })}</p>
          </div>
          <ol className="mt-1 divide-y">
            {moves.map((move, i) => {
              const { title, why, action } = parts(move, i === 0);
              return (
                <li
                  key={move.kind}
                  data-slot="first-move"
                  data-move={move.kind}
                  className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-2.5 sm:grid-cols-[1.75rem_minmax(0,1fr)_auto]"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold tabular-nums',
                      i === 0
                        ? 'border-green-600/50 text-green-700 dark:border-green-400/50 dark:text-green-400'
                        : 'border-foreground/25 text-muted-foreground',
                    )}
                  >
                    {f.number(i + 1)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold" title={title}>
                      {title}
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{why}</p>
                  </div>
                  {action && <div className="col-start-2 sm:col-start-auto">{action}</div>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </GoalCard>
  );
}
