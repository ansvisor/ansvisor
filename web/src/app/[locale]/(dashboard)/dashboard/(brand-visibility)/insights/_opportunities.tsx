'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { ArrowRight, ChevronDown, Loader2, MessageCircle, Tag } from 'lucide-react';
import { toast } from 'sonner';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { formatRegionDisplay } from '@/lib/region';
import { ADD_ONS_HREF } from '@/lib/billing/add-on-links';
import { getLocationQuota, type LocationQuota } from '@/lib/actions/prompt';
import { trackSuggestions, type TrackSuggestionsResult } from '@/lib/actions/prompt-suggestions';
import { sendTopicOpportunityToActionCenter } from '@/lib/actions/topic';
import type { ContentUsage } from '@/lib/content-usage';
import {
  contentLeft,
  inBatches,
  LOCATIONS_PER_SUGGESTION,
  locationRoom,
  opportunities,
  preselected,
  secondaryBlock,
  topicStandings,
  type Opportunity,
  type OpportunitySuggestion,
} from '@/lib/insights-opportunities';
import type { TopicCompetitors } from '@/lib/insights-topics';
import { guessedVolumeEstimate } from '@/lib/volume-estimate';
import { EstimateRange } from '@/components/prompts/volume-estimate';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { NO_TOPICS } from '@/lib/topics-required';
import { actionCodeNo } from '@/lib/action-center/action-ref';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useWriteTopicContent } from './_use-write-content';

/** Items shown, as in the mockup; "See all" opens the rest. */
const VISIBLE_ITEMS = 4;

const SUGGESTIONS_HREF = '/dashboard/prompts/suggestions';
/** Where Track takes the user: the table, with what they added on top as New. */
const TRACKED_HREF = '/dashboard/prompts/tracked';

/**
 * Opportunities (VIS-011), as in the v2 mockup: what to track next, from the
 * stored prompt suggestions. A topic item opens inline for review: its
 * suggested prompts, ticked, and what tracking them uses of the plan's prompt
 * locations (one each, at the brand's location); a prompt item tracks the
 * one. Past the room left, prompts wait for a spot, as everywhere else.
 * Beside Track, a topic item sends a Growth action to the Action Center, and
 * a prompt item has content written for its topic (the Content quota).
 * The Overview's first moves can ask for an item (`openRequest`): it comes
 * into view, and a topic opens for review as its own button opens it.
 */
export function Opportunities({
  brandId,
  suggestions,
  trackedTopicIds,
  topics,
  entities,
  contentUsage,
  onTracked,
  onHandled,
  openRequest,
  firstListPending = false,
  className,
}: {
  brandId: string;
  suggestions: OpportunitySuggestion[];
  trackedTopicIds: string[] | null;
  /** The heat map's data, for who leads each topic; null where it isn't loaded. */
  topics: TopicCompetitors[] | null;
  /** The trend's brands, for the names of the competitors leading topics. */
  entities: { key: string; name: string; isOwnBrand: boolean }[] | null;
  /** The month's content quota (CONTENT-001); null when it couldn't be read. */
  contentUsage: ContentUsage | null;
  onTracked: (count: number) => void;
  /** Suggestions tracked, or found handled elsewhere: they leave the list (and the first moves). */
  onHandled?: (ids: string[]) => void;
  /** An item asked for by its key; a new `n` asks again. */
  openRequest?: { key: string; n: number } | null;
  /** The brand never had a list: the server is writing its first (InsightsOpportunities). */
  firstListPending?: boolean;
  className?: string;
}) {
  const t = useTranslations('insights.opportunities');
  // A read-only workspace (plan not active): Track, Send action and Suggest
  // content open the upgrade dialog instead.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // Tracking adds prompts and suggesting content costs AI: admins and
  // managers do both; anyone else reads the list and sends a topic's action.
  const { canManage } = useUserRole();
  const tManagers = useTranslations('managersOnly');
  const serverError = useServerErrorText();
  const format = useFormatter();
  const f = numberFormat(useLocale());
  const router = useRouter();
  const writeContent = useWriteTopicContent(brandId);
  const [trackedIds, setTrackedIds] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  // Send action and Suggest content run on their own: writing content takes a while.
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
  const [contentSpent, setContentSpent] = useState(0);
  // A brand with no topic yet: Track asks for one first.
  const topicFirst = useTopicFirstDialog();
  // A full plan doesn't stop Track; the prompts wait for a spot.
  const showWaiting = useWaitingForSpotToast();
  const tCommon = useTranslations('common');
  const locale = useLocale();
  // The organization's prompt locations: undefined while loading, null when unread.
  const [quota, setQuota] = useState<LocationQuota | null | undefined>(undefined);
  const [quotaVersion, setQuotaVersion] = useState(0);
  // The topic open for review, and the suggestions ticked in it.
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const panelPrefix = useId();

  useEffect(() => {
    let cancelled = false;
    getLocationQuota(brandId)
      .then((q) => !cancelled && setQuota(q))
      .catch(() => !cancelled && setQuota(null));
    return () => {
      cancelled = true;
    };
  }, [brandId, quotaVersion]);
  const room = locationRoom(quota);
  const byId = useMemo(() => new Map(suggestions.map((s) => [s.id, s])), [suggestions]);

  const result = useMemo(() => {
    const names = Object.fromEntries(
      (entities ?? []).filter((e) => !e.isOwnBrand).map((e) => [e.key, e.name]),
    );
    return opportunities(
      suggestions.filter((s) => !trackedIds.has(s.id)),
      topicStandings(topics, names, trackedTopicIds && new Set(trackedTopicIds)),
    );
  }, [suggestions, trackedIds, topics, entities, trackedTopicIds]);
  const left = contentLeft(contentUsage?.opportunities, contentSpent);
  const contentFullHint = contentUsage?.periodEnd
    ? t('contentLimitResets', {
        date: format.dateTime(new Date(contentUsage.periodEnd), {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        }),
      })
    : t('contentLimit');

  const run = async (key: string, work: () => Promise<void>) => {
    setWorking((prev) => new Set(prev).add(key));
    try {
      await work();
    } finally {
      setWorking((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const sendAction = (item: Opportunity) =>
    run(item.key, async () => {
      try {
        // No topic id: its topic isn't saved yet, and sending makes it.
        const result = await sendTopicOpportunityToActionCenter(
          brandId,
          item.topicId,
          item.suggestionIds,
        );
        if ('error' in result) {
          // The suggestions can be older than the server's: refreshed or handled since.
          if (result.code === 'stale') toast.error(t('sendStale'));
          else {
            toast.error(t('sendFailed'), {
              description: serverError(result, result.error, result.status),
            });
          }
          return;
        }
        toast.success(
          result.created
            ? t('sent', { no: actionCodeNo(result) })
            : t('alreadySent', { no: actionCodeNo(result) }),
          {
            action: {
              label: t('openAction'),
              onClick: () =>
                router.push(`/dashboard/action-center/actions?action=${result.actionId}`),
            },
          },
        );
      } catch (err) {
        toast.error(serverError(err, t('sendFailed')));
      }
    });

  const suggestContent = (item: Opportunity) =>
    run(item.key, async () => {
      // "+ New" for the prompt's topic, steered by the prompt (CONTENT-003).
      const written = await writeContent({
        topicId: item.topicId,
        idea: item.title,
        description: item.title,
      });
      if (written) setContentSpent((n) => n + 1);
    });

  /** Why an item's second button is off, as its hint, or null when it can be used. */
  const secondaryBlocked = (item: Opportunity): string | null => {
    const block = secondaryBlock(item, left);
    if (block === 'trackFirst') return t('suggestTrackFirst');
    return block === 'contentLimit' ? contentFullHint : null;
  };
  // Only a plan with a monthly limit has a quota to mention.
  const suggestHint =
    left === null ? t('suggestHint') : `${t('suggestHint')} ${t('suggestHintQuota')}`;

  const review = (item: Opportunity) => {
    if (reviewing === item.key) {
      setReviewing(null);
      return;
    }
    setReviewing(item.key);
    setPicked(new Set(preselected(item.suggestionIds, room?.left ?? null)));
  };

  const togglePick = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  // An item the first moves asked for: into view and, a topic, open for
  // review as its own button opens it. Each request once, after the room
  // is read (it decides what starts ticked); one made before the card was
  // shown (another brand's, another range's) isn't this card's to answer.
  const answered = useRef(openRequest?.n ?? 0);
  useEffect(() => {
    if (!openRequest || openRequest.n === answered.current || quota === undefined) return;
    answered.current = openRequest.n;
    if (result.status !== 'ready') return;
    const index = result.items
      .slice(0, VISIBLE_ITEMS)
      .findIndex((item) => item.key === openRequest.key);
    if (index < 0) return;
    document
      .getElementById(`${panelPrefix}-item-${index}`)
      ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    const item = result.items[index];
    if (item.kind === 'topic' && canManage && reviewing !== item.key) {
      guard(() => review(item), { action: tActions('trackPrompts') })();
    }
  });

  /** Tracks `ids` of the item: a topic's ticked suggestions, or a prompt's one. */
  const track = async (item: Opportunity, ids: string[] = item.suggestionIds) => {
    // The page stays where it is (no new tab): the toast says what was added
    // and opens Tracked Prompts when asked.
    setBusy(item.key);
    try {
      // trackSuggestions takes 25 at a time: a bigger topic goes in batches,
      // combined into one result, stopping at the first batch that fails.
      const done: string[] = [];
      const waitingIds: string[] = [];
      const skippedIds: string[] = [];
      let error: string | undefined;
      let code: TrackSuggestionsResult['code'];
      for (const batch of inBatches(ids)) {
        const r = await trackSuggestions(batch);
        done.push(...r.trackedIds);
        waitingIds.push(...(r.waitingIds ?? []));
        skippedIds.push(...r.skippedIds);
        if (r.error) {
          ({ error, code } = r);
          break;
        }
      }
      // Skipped ones were accepted or dismissed elsewhere: they leave the list too.
      if (done.length + skippedIds.length > 0) {
        setTrackedIds((prev) => new Set([...prev, ...done, ...skippedIds]));
        onHandled?.([...done, ...skippedIds]);
      }
      if (done.length > 0) {
        setReviewing(null);
        // The room changed: read it again.
        setQuotaVersion((v) => v + 1);
        // Waiting prompts take no room on the plan.
        onTracked(done.length - waitingIds.length);
      }
      const open = { label: t('openPrompts'), onClick: () => router.push(TRACKED_HREF) };
      if (!error && done.length === 0) {
        toast.info(t('alreadyHandled'));
      } else if (!error && waitingIds.length > 0) {
        showWaiting('track_n', done.length - waitingIds.length, waitingIds.length);
      } else if (!error && item.kind === 'topic') {
        // Tracking takes the topic off the card; Send action stays one click away.
        toast.success(t('tracked', { count: done.length }), {
          duration: 10_000,
          action: {
            label: t('sendAction'),
            onClick: () => sendAction({ ...item, suggestionIds: done }),
          },
          cancel: open,
        });
      } else if (!error) {
        toast.success(t('tracked', { count: done.length }), { action: open });
      } else if (code === 'plan_limit' && done.length > 0) {
        toast.warning(t('trackedPartly', { tracked: done.length, total: ids.length }), {
          action: open,
        });
      } else if (code === 'plan_limit') {
        toast.error(t('planFull'));
      } else if (code === NO_TOPICS) {
        topicFirst.show();
      } else {
        toast.error(t('trackFailed'), { description: serverError({ code, error }, error) });
      }
    } catch (err) {
      toast.error(serverError(err, t('trackFailed')));
    } finally {
      setBusy(null);
    }
  };

  /** The parts of a row's line under its title, between dots. */
  const dotted = (parts: React.ReactNode[]) =>
    parts.filter(Boolean).flatMap((part, i) => (i === 0 ? [part] : ['\u00a0·\u00a0', part]));

  const meta = (item: Opportunity): React.ReactNode[] => {
    // The suggestions' volume is an AI's guess: a grey range with its note (PROMPT-013).
    const volume =
      item.volume === null ? null : (
        <EstimateRange
          key="volume"
          estimate={guessedVolumeEstimate(item.volume, null)}
          kind={item.kind === 'topic' ? 'total' : 'prompt'}
          perMonth
        />
      );
    if (item.kind === 'prompt')
      return dotted([
        volume,
        t('notTracked'),
        t('usesLocations', { count: LOCATIONS_PER_SUGGESTION }),
      ]);
    const s = item.standing;
    const standing =
      s.kind === 'competitor'
        ? s.name
          ? t('competitorLeads', { name: s.name })
          : t('leaderScore', { score: f.number(s.score, 1) })
        : s.kind === 'you'
          ? t('youLead')
          : s.kind === 'notTracked'
            ? t('notTracked')
            : null;
    return dotted([t('prompts', { count: item.suggestionIds.length }), volume, standing]);
  };

  /** A topic's suggested prompts to tick, what they use of the plan, and Track N. */
  const reviewPanel = (item: Opportunity, id: string) => {
    const ids = item.suggestionIds.filter((sid) => picked.has(sid));
    const cost = ids.length * LOCATIONS_PER_SUGGESTION;
    const fitsAll = !room || item.suggestionIds.length * LOCATIONS_PER_SUGGESTION <= room.left;
    const uses = [
      room && cost <= room.left
        ? t('usesOfLeft', { count: cost, left: room.left })
        : t('uses', { count: cost }),
      quota?.region && t('inLocation', { location: formatRegionDisplay(quota.region, locale) }),
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <div id={id} className="mt-2 rounded-md border bg-muted/30 p-2.5">
        <ul
          className="max-h-56 space-y-1.5 overflow-y-auto"
          aria-label={t('reviewLabel', { topic: item.title })}
        >
          {item.suggestionIds.map((sid) => {
            const s = byId.get(sid);
            if (!s) return null;
            const boxId = `${id}-${sid}`;
            return (
              <li key={sid} className="flex items-center gap-2 text-xs">
                <Checkbox
                  id={boxId}
                  checked={picked.has(sid)}
                  onCheckedChange={(on) => togglePick(sid, on === true)}
                />
                <label
                  htmlFor={boxId}
                  className="min-w-0 flex-1 cursor-pointer truncate"
                  title={s.text}
                >
                  {s.text}
                </label>
                {s.estVolume !== null && (
                  <span className="shrink-0 text-muted-foreground">
                    <EstimateRange
                      estimate={guessedVolumeEstimate(s.estVolume, null)}
                      kind="prompt"
                      perMonth
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            <span className="block">{uses}</span>
            {!fitsAll && room && (
              <span className="block text-amber-700 dark:text-amber-400">
                {t('roomFor', { count: Math.floor(room.left / LOCATIONS_PER_SUGGESTION) })}{' '}
                <Link href={ADD_ONS_HREF} className="font-medium underline underline-offset-2">
                  {t('addSlots')}
                </Link>
              </span>
            )}
          </p>
          <span className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => setReviewing(null)}
            >
              {tCommon('cancel')}
            </Button>
            <Button
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              disabled={ids.length === 0 || busy !== null}
              onClick={guard(() => track(item, ids), { action: tActions('trackPrompts') })}
            >
              {/* Prompts are added one at a time, so a big topic takes a moment. */}
              {busy === item.key && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {t('trackSelected', { count: ids.length })}
            </Button>
          </span>
        </div>
      </div>
    );
  };

  return (
    <Card className={className}>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium">{t('title')}</CardTitle>
          {result.status === 'ready' && (
            <Link
              href={SUGGESTIONS_HREF}
              className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('seeAll')}
            </Link>
          )}
        </div>
        {/* What a Track costs, before it runs: the plan's prompt locations, org-wide. */}
        {result.status === 'ready' && room && (
          <p className="text-xs text-muted-foreground">
            {t('room', { used: room.used, max: room.max, left: room.left })}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {result.status === 'ready' ? (
          <>
            <ul className="divide-y" aria-label={t('listLabel')}>
              {result.items.slice(0, VISIBLE_ITEMS).map((item, index) => {
                const isTopic = item.kind === 'topic';
                const Icon = isTopic ? Tag : MessageCircle;
                const count = item.suggestionIds.length;
                const blocked = secondaryBlocked(item);
                // A topic opens for review first; a lone prompt tracks straight away.
                const reviewable = isTopic && canManage;
                const open = reviewable && reviewing === item.key;
                const panelId = `${panelPrefix}-panel-${index}`;
                const onReview = guard(() => review(item), { action: tActions('trackPrompts') });
                // The room decides what starts ticked: wait for it to be read.
                const roomLoading = quota === undefined;
                return (
                  <li
                    key={item.key}
                    id={`${panelPrefix}-item-${index}`}
                    className="py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                        <span className="sr-only">
                          {isTopic ? t('topicKind') : t('promptKind')}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        {reviewable ? (
                          <button
                            type="button"
                            className="flex max-w-full items-center gap-1 text-start text-[13px] font-medium hover:underline"
                            aria-expanded={open}
                            aria-controls={panelId}
                            title={item.title}
                            disabled={roomLoading}
                            onClick={onReview}
                          >
                            <span className="truncate">{item.title}</span>
                            <ChevronDown
                              className={cn(
                                'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform',
                                open && 'rotate-180',
                              )}
                              aria-hidden
                            />
                          </button>
                        ) : (
                          <span
                            className="block truncate text-[13px] font-medium"
                            title={item.title}
                          >
                            {item.title}
                          </span>
                        )}
                        {/* Text truncates, the range doesn't: its focus ring and button stay whole. */}
                        <span className="flex min-w-0 items-baseline text-xs text-muted-foreground">
                          {meta(item).map((part, i) =>
                            typeof part === 'string' ? (
                              <span key={i} className="truncate">
                                {part}
                              </span>
                            ) : (
                              <span key={i} className="shrink-0">
                                {part}
                              </span>
                            ),
                          )}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {/* The hints sit on wrappers: a disabled button shows no tooltip. */}
                        {canManage && (
                          <span
                            title={
                              isTopic
                                ? t('reviewTrackHint', { count, topic: item.title })
                                : t('trackHint')
                            }
                          >
                            {isTopic ? (
                              <Button
                                size="sm"
                                variant={open ? 'secondary' : 'default'}
                                className="h-7 gap-1.5 px-2.5 text-xs"
                                aria-expanded={open}
                                aria-controls={panelId}
                                disabled={roomLoading}
                                onClick={onReview}
                              >
                                {roomLoading && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                )}
                                {t('reviewTrack')}
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                className="h-7 gap-1.5 px-2.5 text-xs"
                                disabled={busy !== null}
                                onClick={guard(() => track(item), {
                                  action: tActions('trackPrompts'),
                                })}
                              >
                                {busy === item.key && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                )}
                                {t('track')}
                              </Button>
                            )}
                          </span>
                        )}
                        {(isTopic || canManage) && (
                          <span
                            title={
                              blocked ??
                              (isTopic ? t('sendActionHint', { topic: item.title }) : suggestHint)
                            }
                          >
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1.5 px-2.5 text-xs"
                              disabled={blocked !== null || working.has(item.key)}
                              onClick={guard(
                                () => (isTopic ? sendAction(item) : suggestContent(item)),
                                {
                                  action: tActions(isTopic ? 'sendAction' : 'suggestContent'),
                                },
                              )}
                            >
                              {working.has(item.key) && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              )}
                              {isTopic ? t('sendAction') : t('suggestContent')}
                            </Button>
                          </span>
                        )}
                      </span>
                    </div>
                    {open && reviewPanel(item, panelId)}
                  </li>
                );
              })}
            </ul>
            {!canManage && (
              <p className="pt-2.5 text-xs text-muted-foreground">
                {result.items.slice(0, VISIBLE_ITEMS).some((item) => item.kind !== 'topic')
                  ? tManagers('trackOrSuggestContent')
                  : tManagers('addPrompts')}
              </p>
            )}
          </>
        ) : result.status === 'empty' && firstListPending && !isLocked ? (
          // Written by the server once the first answers are in; the page
          // reads the card again until they show. Read-only workspaces and the
          // demo brand start nothing, so they keep the plain empty state.
          <div
            className="flex flex-col items-center justify-center gap-2 py-6 text-center"
            role="status"
          >
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">{t('firstListTitle')}</p>
            <p className="max-w-sm text-xs text-muted-foreground">{t('firstListBody')}</p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
            <p className="max-w-xs text-xs text-muted-foreground">
              {/* Tracking the last item empties the list: that's done, not "nothing fits". */}
              {result.status === 'noneRelevant' && trackedIds.size > 0
                ? t('allTracked')
                : t(result.status)}
            </p>
            <Link
              href={SUGGESTIONS_HREF}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('openSuggestions')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
        )}
        {topicFirst.dialog}
      </CardContent>
    </Card>
  );
}
