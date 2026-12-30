'use client';

import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import { Loader2, Plus, RefreshCw, Sparkles, Tag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AddTopicLink, TopicFirstNotice } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { PromptRoomLine } from '@/components/prompts/prompt-room';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { InfoTip } from '@/components/settings/info-tip';
import { useUserRole } from '@/hooks/use-user-role';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { StageBadge } from '@/components/prompts/stage-badge';
import { FUNNEL_STAGES, type SuggestionStage } from '@/lib/funnel-stages';
import { getPromptCountByTopic, getTopics } from '@/lib/actions/topic';
import { importPrompts } from '@/lib/actions/prompt';
import { keepTopicPrompts, type PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import {
  SetupDailyLimitError,
  WritingRefusedError,
  generateTopicTotal,
} from '@/lib/ai-brand-setup';
import {
  SUGGESTION_COUNTS,
  topicTotalMax,
  type SuggestionCount,
} from '@/lib/prompts/suggestion-counts';
import { isNoTopics } from '@/lib/topics-required';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Topic } from '@/types';
import { brandLocation } from './_prompt-defaults';
import { SuggestionText } from './_suggestion-text';
import { CountBoxes } from './_find-count';
import { PromptRulesLine } from './_prompt-rules';
import { WritingLimitLine, useWritingLimit } from './_writing-limit';
import { perTopicRange, topicPromptItems, type TopicPromptItem } from './topic-prompts';

/**
 * Generate by topic, on Prompt Suggestions (moved from the brand's Manage
 * prompts page): pick some of the brand's topics, each with how many
 * prompts it tracks, and 25, 50, 100 or 250 prompts in all, up to what the
 * plan writes at a time; the API shares them among the topics (owner,
 * 2026-12-28). A topic may track hundreds of prompts, so the API reads them
 * and writes other angles, dropping a repeat (owner, 2026-12-11). They are listed for review at the top of the suggestions,
 * grouped by topic, each ticked and editable; Add selected saves the ticked
 * ones under their topic, Regenerate writes them again, Dismiss drops them.
 * Nothing is saved until Add selected; then the ones left unticked join the
 * suggestions instead of being lost (owner, 2026-12-14). For admins and
 * managers, as the API allows; a plan that isn't active opens the upgrade
 * dialog instead.
 *
 * A funnel stage is picked too (owner, 2026-12-11): Mixed, the start, a
 * third of each, or Learn, Compare or Choose alone. Each prompt written then
 * wears its stage on review.
 */

/** The most unticked prompts one keepTopicPrompts call takes (the API's KEPT_PROMPTS_MAX). */
const KEEP_BATCH = 200;

/** The stages as the picker lists them: Mixed, the start, then each alone. */
const MIXED_FIRST: readonly SuggestionStage[] = ['balanced', ...FUNNEL_STAGES];

interface Generated {
  /** Whose: another brand's never show on this one. */
  brandId: string;
  /** The topics picked, as Regenerate asks for them again. */
  topics: Topic[];
  /** The prompts asked for in all, as Regenerate asks again. */
  total: SuggestionCount;
  /** The funnel stage asked, as Regenerate asks again. */
  stage: SuggestionStage;
  items: TopicPromptItem[];
}

export function GenerateByTopic({
  brandId,
  open,
  onOpenChange,
  roomLeft = null,
  onAdded,
  onKept,
  onAddTopic,
  onNoTopics,
}: {
  brandId: string;
  /** The topic picker. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The plan's prompt locations left, read by the suggestions card: Add
   * selected says what it uses of them first. null on an unlimited plan or
   * an unread quota, and the line is left out.
   */
  roomLeft?: number | null;
  /** Prompts were added: the page reads its prompts and usage again. */
  onAdded?: () => void;
  /** The ones left unticked were kept as suggestions: the card lists them. */
  onKept?: (suggestions: PromptSuggestion[]) => void;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic?: () => void;
  /** The save came back `no_topics` (the topics were removed meanwhile): the card asks for one. */
  onNoTopics: () => void;
}) {
  const t = useTranslations('prompts.suggestions.byTopic');
  const tCount = useTranslations('prompts.suggestions.count');
  const tStage = useTranslations('prompts.suggestions.stage');
  const tFunnel = useTranslations('insights.funnel');
  const tActions = useTranslations('readOnly.actions');
  const serverError = useServerErrorText();
  const { guard } = useUpgradeGate();
  const { canManage } = useUserRole();
  const writing = useWritingLimit();
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId) ?? null);
  // The platforms are asked before anything is tracked (owner, 2026-12-23).
  const { askPlatforms } = usePlatformConfirm();
  const showWaiting = useWaitingForSpotToast();
  const headingId = useId();
  const countLabelId = useId();
  const stageLabelId = useId();

  // The brand's topics, read each time the picker opens; null while reading.
  const [topics, setTopics] = useState<Topic[] | null>(null);
  // How many prompts each topic tracks, by its id, as each is read.
  const [tracked, setTracked] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const max = topicTotalMax(usePlanContext());
  // The smallest to start: more is a choice.
  const [total, setTotal] = useState<SuggestionCount>(SUGGESTION_COUNTS[0]);
  // The funnel stage to write for: Mixed, a third of each, to start.
  const [stage, setStage] = useState<SuggestionStage>('balanced');
  const [generating, setGenerating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [results, setGenerated] = useState<Generated | null>(null);
  const generated = results?.brandId === brandId ? results : null;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTopics(null);
    setTracked({});
    getTopics(brandId)
      .then((list) => {
        if (cancelled) return;
        setTopics(list);
        // Every topic starts picked, as on the brand's page.
        setPicked(new Set(list.map((topic) => topic.id)));
        // Each topic's size, shown as it comes; one that can't be read shows
        // none, and never fails the topics read above.
        for (const topic of list) {
          Promise.resolve()
            .then(() => getPromptCountByTopic(brandId, topic.id))
            .then((count) => {
              if (!cancelled) setTracked((prev) => ({ ...prev, [topic.id]: count }));
            })
            .catch(() => {});
        }
      })
      .catch(() => {
        if (cancelled) return;
        setTopics([]);
        toast.error(t('topicsFailed'));
      });
    return () => {
      cancelled = true;
    };
  }, [open, brandId, t]);

  if (!canManage) return null;

  /**
   * Ask for `count` prompts over the topics, at `forStage`: the API leaves
   * out any repeating a prompt the brand tracks. The list replaces any
   * before it.
   */
  const generate = async (
    forTopics: Topic[],
    count: SuggestionCount,
    forStage: SuggestionStage,
  ) => {
    if (!brand || forTopics.length === 0 || generating) return false;
    setGenerating(true);
    try {
      const groups = await generateTopicTotal(brandId, {
        topicIds: forTopics.map((topic) => topic.id),
        total: count,
        stage: forStage,
      });
      const items = topicPromptItems(forTopics, groups);
      if (items.length === 0) {
        // Every one written repeated a tracked prompt.
        toast.error(t('allTracked'));
        return false;
      }
      writing.refresh();
      setGenerated({ brandId, topics: forTopics, total: count, stage: forStage, items });
      toast.success(t('generated', { count: items.length }));
      return true;
    } catch (err) {
      if (err instanceof WritingRefusedError && writing.refused(err.code)) return false;
      toast.error(err instanceof SetupDailyLimitError ? t('dailyLimit') : t('failed'));
      return false;
    } finally {
      setGenerating(false);
    }
  };

  const pickedTopics = (topics ?? []).filter((topic) => picked.has(topic.id));
  const each = perTopicRange(total, picked.size);

  const submitPicker = async () => {
    if (await generate(pickedTopics, total, stage)) onOpenChange(false);
  };

  // A stage's name as the picker and the count line say it.
  const stageName = (value: SuggestionStage) =>
    value === 'balanced'
      ? tStage('balanced')
      : tFunnel('stageLabel', {
          name: tFunnel(`stage.${value}.name`),
          code: tFunnel(`stage.${value}.code`),
        });
  const stageHint = (value: SuggestionStage) =>
    value === 'balanced' ? tStage('balancedHint') : tFunnel(`stage.${value}.hint`);
  const pickedLine = [
    t('pickedCount', { topics: picked.size, prompts: picked.size > 0 ? total : 0 }),
    ...(each.min > 0
      ? [
          each.min === each.max
            ? t('eachTopic', { count: each.min })
            : t('eachTopicRange', { min: each.min, max: each.max }),
        ]
      : []),
  ].join(' · ');

  const selected = generated?.items.filter((item) => item.on) ?? [];

  /**
   * Keep the ones left unticked as suggestions, under the topic each was
   * written for and with its stage. Nothing is said when they can't be
   * kept: they were added to nothing, as before.
   */
  const keepUnticked = async (items: TopicPromptItem[]) => {
    const kept: PromptSuggestion[] = [];
    for (let i = 0; i < items.length; i += KEEP_BATCH) {
      const result = await keepTopicPrompts(
        brandId,
        items.slice(i, i + KEEP_BATCH).map((item) => ({
          text: item.text,
          topicId: item.topicId,
          topic: item.topic,
          ...(item.stage ? { stage: item.stage } : {}),
        })),
      );
      if (!result.ok) break;
      kept.push(...result.suggestions);
    }
    if (kept.length === 0) return;
    onKept?.(kept);
    toast.info(t('kept', { count: kept.length }));
  };

  /**
   * Save the ticked prompts in one call, the way Add prompt's list does: each
   * under the topic it was written for, by its id (a topic renamed since
   * keeps them; its name only without one), on the platforms picked in the
   * dialog (every one the plan includes to start) and the brand's location. Past the plan's limit the rest wait for
   * a spot; a prompt the brand already tracks is left out.
   */
  const addSelected = async () => {
    if (!brand || selected.length === 0 || adding) return;
    const engines = await askPlatforms(selected.length);
    if (!engines) return;
    setAdding(true);
    try {
      const region = brandLocation(brand.region, brand.state);
      const result = await importPrompts(
        brandId,
        selected.map((item, idx) => ({
          idx,
          text: item.text,
          topic: item.topic,
          ...(item.topicId ? { topicId: item.topicId } : {}),
          platforms: engines.platforms,
          models: engines.models,
          regions: [region],
          // The stage it was written for, kept on the prompt (00610).
          ...(item.stage ? { funnelStage: item.stage } : {}),
        })),
        'topic',
      );
      if ('error' in result) {
        if (isNoTopics(result)) onNoTopics();
        else toast.error(serverError(result, result.error));
        return;
      }
      const added = result.importedIdx.length;
      if (added === 0) {
        toast.error(t('noneAdded'));
        return;
      }
      const waiting = result.waitingIdx?.length ?? 0;
      const skipped = selected.length - added;
      const unticked = generated?.items.filter((item) => !item.on) ?? [];
      setGenerated(null);
      onAdded?.();
      if (!showWaiting('generate_topics', added - waiting, waiting)) {
        toast.success(
          skipped > 0 ? t('addedSkipped', { count: added, skipped }) : t('added', { count: added }),
          { description: result.analysisStarted ? t('trackingNow') : t('trackingNext') },
        );
      }
      if (unticked.length > 0) await keepUnticked(unticked);
    } catch {
      toast.error(t('addFailed'));
    } finally {
      setAdding(false);
    }
  };

  const setItem = (key: string, patch: Partial<TopicPromptItem>) =>
    setGenerated((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
          }
        : prev,
    );

  const groups = generated
    ? generated.topics
        .map((topic) => ({
          topic,
          items: generated.items.filter((item) => item.topicId === topic.id),
        }))
        .filter((group) => group.items.length > 0)
    : [];

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !generating && onOpenChange(next)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>

          {topics === null ? (
            <div className="flex items-center justify-center py-6">
              <Loader2
                className="h-5 w-5 animate-spin text-muted-foreground"
                aria-label={t('loading')}
              />
            </div>
          ) : topics.length === 0 ? (
            <div className="space-y-3">
              <TopicFirstNotice />
              <AddTopicLink onAddTopic={onAddTopic} onClick={() => onOpenChange(false)} />
            </div>
          ) : (
            <fieldset className="space-y-2" disabled={generating}>
              <div className="flex items-center justify-between gap-2">
                <legend className="text-xs font-medium text-muted-foreground">{t('topics')}</legend>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() =>
                    setPicked(
                      picked.size === topics.length
                        ? new Set()
                        : new Set(topics.map((topic) => topic.id)),
                    )
                  }
                >
                  {picked.size === topics.length ? t('pickNone') : t('pickAll')}
                </Button>
              </div>
              <ul className="max-h-64 space-y-1 overflow-y-auto rounded-md border p-2">
                {topics.map((topic) => {
                  const id = `generate-topic-${topic.id}`;
                  return (
                    <li key={topic.id}>
                      <label
                        htmlFor={id}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md p-2 text-sm hover:bg-muted/50"
                      >
                        <Checkbox
                          id={id}
                          checked={picked.has(topic.id)}
                          onCheckedChange={(checked) =>
                            setPicked((prev) => {
                              const next = new Set(prev);
                              if (checked === true) next.add(topic.id);
                              else next.delete(topic.id);
                              return next;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1 break-words">{topic.name}</span>
                        {tracked[topic.id] !== undefined && (
                          <span
                            data-topic-size
                            className="shrink-0 text-xs tabular-nums text-muted-foreground"
                          >
                            {t('tracked', { count: tracked[topic.id] })}
                          </span>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
              <div className="space-y-1.5 pt-1 text-xs" data-slot="topic-prompts-stage">
                <p id={stageLabelId} className="font-medium text-muted-foreground">
                  {t('stage')}
                </p>
                <div
                  role="group"
                  aria-labelledby={stageLabelId}
                  className="inline-flex flex-wrap gap-0.5 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
                >
                  {MIXED_FIRST.map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={stage === value}
                      title={stageHint(value)}
                      onClick={() => setStage(value)}
                      className={cn(
                        'h-6 rounded-md px-2.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        stage === value ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                      )}
                    >
                      {stageName(value)}
                    </button>
                  ))}
                </div>
                <p className="text-muted-foreground">{stageHint(stage)}</p>
              </div>
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                  <span id={countLabelId}>{tCount('label')}</span>
                  <InfoTip label={tCount('aboutLabel')} text={tCount('about', { max })} />
                </div>
                <CountBoxes
                  labelledBy={countLabelId}
                  slot="topic-prompts-count"
                  counts={SUGGESTION_COUNTS}
                  count={total}
                  max={max}
                  onCount={setTotal}
                />
              </div>
              <div className="space-y-0.5" aria-live="polite">
                <p className="text-xs text-muted-foreground">
                  {t('pickedWithStage', { picked: pickedLine, stage: stageName(stage) })}
                </p>
                {/* More topics than prompts: some get none. */}
                {picked.size > total && (
                  <p className="text-xs text-muted-foreground">{t('fewestFirst')}</p>
                )}
                {/* What adding them all would use of the plan's prompt locations, as on review. */}
                <PromptRoomLine
                  count={picked.size > 0 ? total : 0}
                  left={roomLeft}
                  className="block"
                />
              </div>
              <WritingLimitLine asked={picked.size > 0 ? total : 0} read />
              {brand && <PromptRulesLine brandId={brand.id} />}
            </fieldset>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={generating} onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            {topics !== null && topics.length > 0 && (
              <Button
                className="gap-2"
                disabled={generating || pickedTopics.length === 0 || !brand}
                onClick={() => void submitPicker()}
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating
                  ? t('generating')
                  : t('generateCount', { count: picked.size > 0 ? total : 0 })}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {generated && groups.length > 0 && (
        <section
          aria-labelledby={headingId}
          data-topic-prompts
          className="mb-4 space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3 sm:p-4"
        >
          <div className="space-y-0.5">
            <h3 id={headingId} className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-primary" />
              {t('reviewTitle', { topics: groups.map((group) => group.topic.name).join(', ') })}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t('reviewDescription', { count: generated.total })}
            </p>
            {/* Balanced: how the prompts written fell over the stages. */}
            {generated.stage === 'balanced' && (
              <p className="flex flex-wrap items-center gap-1.5 pt-1 text-xs" data-stage-mix>
                <span className="text-muted-foreground">
                  {t('stageMix', { count: generated.items.length })}
                </span>
                {FUNNEL_STAGES.map((value) => (
                  <StageBadge
                    key={value}
                    stage={value}
                    count={generated.items.filter((item) => item.stage === value).length}
                  />
                ))}
              </p>
            )}
          </div>

          {groups.map((group) => (
            <div key={group.topic.id} className="space-y-1.5">
              <h4 className="flex items-center gap-1.5">
                <Badge variant="outline" className="gap-1 bg-card text-xs font-normal">
                  <Tag className="h-3 w-3" />
                  {group.topic.name}
                </Badge>
              </h4>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li
                    key={item.key}
                    className="flex items-start gap-2.5 rounded-md border bg-card p-2.5"
                  >
                    <Checkbox
                      className="mt-0.5"
                      checked={item.on}
                      onCheckedChange={(checked) => setItem(item.key, { on: checked === true })}
                      aria-label={t('include', { text: item.text })}
                    />
                    <SuggestionText
                      className={item.on ? undefined : 'opacity-60'}
                      text={item.text}
                      edited={item.text !== item.original}
                      onChange={(text) => setItem(item.key, { text })}
                    />
                    {item.stage && <StageBadge stage={item.stage} short className="ms-auto" />}
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              className="gap-2"
              disabled={adding || generating || selected.length === 0}
              onClick={guard(() => void addSelected(), { action: tActions('addPrompts') })}
            >
              {adding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {adding ? t('adding') : t('addSelected', { count: selected.length })}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={adding || generating}
              onClick={guard(
                () => void generate(generated.topics, generated.total, generated.stage),
                {
                  action: tActions('generatePrompts'),
                },
              )}
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {generating ? t('generating') : t('regenerate')}
            </Button>
            <Button size="sm" variant="ghost" disabled={adding} onClick={() => setGenerated(null)}>
              {t('dismiss')}
            </Button>
            {/* Each prompt is tracked at the brand's location: one prompt location. */}
            <PromptRoomLine count={selected.length} left={roomLeft} />
          </div>
        </section>
      )}
    </>
  );
}
