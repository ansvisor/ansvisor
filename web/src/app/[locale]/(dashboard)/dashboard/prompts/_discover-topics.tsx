'use client';

import { usePlatformConfirm } from '@/components/prompts/platform-confirm';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  BarChart3,
  Check,
  Loader2,
  Search,
  SearchCheck,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { LABEL_ICON, LABEL_TONE, type LabelTone } from '@/lib/label-tones';
import { cn } from '@/lib/utils';
import { byIdeaStrength } from '@/lib/topic-ideas';
import {
  dismissTopicSuggestion,
  refreshTopicSuggestions,
  type TopicSuggestion,
} from '@/lib/actions/topic-suggestions';
import { getTopicSuggestions } from '@/lib/prompt-tab-reads';
import {
  addIdeaWithPrompts,
  writeIdeaPrompts,
  type IdeaPrompt,
} from '@/lib/actions/discover-topics';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { PromptRoomLine, usePromptRoom } from '@/components/prompts/prompt-room';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { Badge } from '@/components/ui/badge';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import type { TopicPromptCount } from '@/lib/ai-brand-setup';
import { TOPIC_PROMPT_COUNTS } from './topic-prompts';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { peekRead, readKey, rememberRead } from '@/lib/read-cache';

/**
 * New topics on Prompts › Suggestions (owner, 27 Dec 2026; the "Discover new
 * growth areas" card above the prompt list before that): the brand's topic
 * ideas, the measured ones (its catalog) first, in the Prompt Suggestions
 * card's second view. "Get prompt ideas" opens the idea in place with five
 * prompts, all ticked; "Add topic and N prompts" adds the topic and those
 * prompts together, and Cancel saves nothing.
 */

export interface TopicIdeas {
  ideas: TopicSuggestion[];
  /** The ideas are for this person: they may add topics, on a plan with ideas. */
  allowed: boolean;
  /** The ideas were read (or refreshed) at least once. */
  loaded: boolean;
  refreshing: boolean;
  /** Find New Topics: ten fresh ideas. */
  refresh: () => Promise<void>;
  remove: (id: string) => void;
  restore: (idea: TopicSuggestion) => void;
}

/**
 * The brand's open topic ideas, read only for a person they are for
 * (`allowed`).
 */
export function useTopicIdeas(brandId: string, allowed: boolean): TopicIdeas {
  const t = useTranslations('prompts.discover');
  const [state, setState] = useState<{ brandId: string; ideas: TopicSuggestion[] } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fresh = state?.brandId === brandId;
  // Opening the page again: the last ideas show while they're read anew.
  const kept = fresh ? undefined : peekRead<TopicSuggestion[]>(readKey(brandId, 'topicIdeas'));
  const shown = fresh ? state.ideas : kept;
  const loaded = shown !== undefined;
  useEffect(() => {
    if (state) rememberRead(readKey(state.brandId, 'topicIdeas'), state.ideas);
  }, [state]);
  useEffect(() => {
    if (!allowed || fresh) return;
    let cancelled = false;
    getTopicSuggestions(brandId)
      .then((read) => {
        // A failed read shows as none: Find New Topics is there to ask again.
        if (!cancelled) setState({ brandId, ideas: read.ok ? read.suggestions : [] });
      })
      .catch(() => !cancelled && setState({ brandId, ideas: [] }));
    return () => {
      cancelled = true;
    };
  }, [allowed, fresh, brandId]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const fresh = await refreshTopicSuggestions(brandId);
      setState({ brandId, ideas: fresh });
      if (fresh.length === 0) toast.info(t('noneFound'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  }, [brandId, t]);

  const remove = useCallback(
    (id: string) =>
      setState((prev) => {
        const base = prev?.brandId === brandId ? prev.ideas : (kept ?? []);
        return { brandId, ideas: base.filter((idea) => idea.id !== id) };
      }),
    [brandId, kept],
  );
  const restore = useCallback(
    (idea: TopicSuggestion) =>
      setState((prev) => {
        const base = prev?.brandId === brandId ? prev.ideas : (kept ?? []);
        return base.some((x) => x.id === idea.id)
          ? { brandId, ideas: base }
          : { brandId, ideas: [...base, idea] };
      }),
    [brandId, kept],
  );

  const ideas = useMemo(() => (shown ? byIdeaStrength(shown) : []), [shown]);
  return { ideas, allowed, loaded, refreshing, refresh, remove, restore };
}

/**
 * The view, for those the ideas are for: grey rows while they are read, one
 * line with none open. Find New Topics, a labelled button, is in every one.
 */
export function NewTopicsView({
  brandId,
  ideas: topicIdeas,
  onAdded,
}: {
  brandId: string;
  ideas: TopicIdeas;
  /** A topic and its prompts were added: the page's counts read again. */
  onAdded?: () => void;
}) {
  const t = useTranslations('prompts.discover');
  const tActions = useTranslations('readOnly.actions');
  const tSuggestions = useTranslations('prompts.suggestions');
  const { guard } = useUpgradeGate();
  const { ideas, allowed, loaded, refreshing, refresh, remove, restore } = topicIdeas;
  const [openId, setOpenId] = useState<string | null>(null);
  // The topic just added, said above the ideas until the next step.
  const [done, setDone] = useState<Added | null>(null);

  if (!allowed) return null;
  const findTopics = (
    <Button
      type="button"
      size="sm"
      className="gap-2"
      title={t('refresh')}
      data-action="discover.findTopics"
      disabled={refreshing || !loaded}
      onClick={guard(() => void refresh(), { action: tActions('suggestTopics') })}
    >
      {refreshing ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Sparkles className="h-3.5 w-3.5" />
      )}
      {refreshing ? t('refreshing') : t('find')}
    </Button>
  );
  const open = ideas.find((idea) => idea.id === openId) ?? null;

  const dismiss = (idea: TopicSuggestion) => {
    track('discover_topic_dismissed', { source: idea.source });
    remove(idea.id);
    dismissTopicSuggestion(idea.id).catch(() => {
      restore(idea);
      toast.error(tSuggestions('dismissFailed'));
    });
  };

  return (
    <div data-slot="new-topics" aria-busy={!loaded} className="@container">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {!loaded ? (
            <Skeleton className="h-3.5 w-44" />
          ) : ideas.length > 0 ? (
            t('count', { count: ideas.length })
          ) : (
            t('empty')
          )}
        </p>
        {findTopics}
      </div>

      {done && !open && (
        <p
          data-discover-added
          className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-gold/10 px-3 py-2 text-sm"
        >
          <Check className={cn('h-4 w-4 shrink-0', LABEL_ICON.yours)} />
          <span>{t('added', { topic: done.topic.name, count: done.added })}</span>
          <Link
            href={`/dashboard/prompts/topics/${encodeURIComponent(done.topic.id)}`}
            className="font-semibold underline underline-offset-2"
          >
            {t('openTopic')}
          </Link>
        </p>
      )}

      {!loaded && (
        <ul className="mt-3 space-y-2.5" aria-hidden>
          {[0, 1, 2].map((row) => (
            <li key={row} className="space-y-2 rounded-lg border bg-card px-3.5 py-3">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-3 w-3/4" />
            </li>
          ))}
        </ul>
      )}

      {ideas.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {ideas.map((idea) =>
            idea.id === openId ? (
              <li key={idea.id}>
                <IdeaPrompts
                  brandId={brandId}
                  idea={idea}
                  onCancel={() => setOpenId(null)}
                  onAdded={(added) => {
                    setOpenId(null);
                    setDone(added.waiting === 0 ? added : null);
                    remove(idea.id);
                    onAdded?.();
                  }}
                  onGone={() => {
                    setOpenId(null);
                    remove(idea.id);
                  }}
                />
              </li>
            ) : (
              <IdeaRow
                key={idea.id}
                idea={idea}
                quiet={open !== null}
                onOpen={guard(
                  () => {
                    track('discover_topic_prompts_opened', { source: idea.source });
                    setDone(null);
                    setOpenId(idea.id);
                  },
                  { action: tActions('generatePrompts') },
                )}
                onDismiss={guard(() => dismiss(idea), { action: tActions('dismissSuggestions') })}
              />
            ),
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * Where an idea comes from, as a label in its source's colour: the catalog
 * gold, Search Console green, GA4 orange, the AI engines' own searches green
 * with a plain search icon (the owner's mockup, 2026-12-11), the model's
 * research plain grey.
 */
function ReasonBadge({ idea }: { idea: TopicSuggestion }) {
  const t = useTranslations('prompts.discover');
  const tSource = useTranslations('prompts.topicSuggestions');
  const label: { Icon: typeof Search; tone: LabelTone; text: string; title: string } | null =
    idea.source === 'catalog'
      ? { Icon: ShoppingBag, tone: 'yours', text: t('fromCatalog'), title: t('catalogTitle') }
      : idea.source === 'gsc'
        ? {
            Icon: SearchCheck,
            tone: 'searchConsole',
            text: tSource('gsc.badge'),
            title: tSource('gsc.tooltip'),
          }
        : idea.source === 'ga'
          ? {
              Icon: BarChart3,
              tone: 'analytics',
              text: tSource('ga.badge'),
              title: tSource('ga.tooltip'),
            }
          : idea.source === 'fanout'
            ? {
                Icon: Search,
                tone: 'searchConsole',
                text: t('fromSearches'),
                title: t('searchesTitle'),
              }
            : null;
  if (label) {
    return (
      <Badge
        variant="outline"
        className={cn('gap-1 text-xs font-normal', LABEL_TONE[label.tone])}
        title={label.title}
        data-source={idea.source}
      >
        <label.Icon className={cn('h-3 w-3', LABEL_ICON[label.tone])} />
        {label.text}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="bg-muted text-xs font-normal text-muted-foreground"
      title={t('researchTitle')}
    >
      {t('fromResearch')}
    </Badge>
  );
}

function IdeaRow({
  idea,
  quiet,
  onOpen,
  onDismiss,
}: {
  idea: TopicSuggestion;
  /** Another idea is open: its Add is the one that stands out. */
  quiet: boolean;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('prompts.discover');
  const tSuggestions = useTranslations('prompts.suggestions');
  const tSource = useTranslations('prompts.topicSuggestions');
  // The measured idea's own numbers; the model's reason otherwise.
  const measured = (() => {
    if (!idea.sourceData) return null;
    switch (idea.source) {
      case 'catalog':
        return t('whyCatalog', {
          inStock: idea.sourceData.inStock,
          category: idea.sourceData.category,
        });
      case 'gsc':
        return tSource('gsc.evidence', {
          query: idea.sourceData.query,
          impressions: idea.sourceData.impressions,
        });
      case 'ga':
        return tSource('ga.evidence', {
          page: idea.sourceData.title ?? idea.sourceData.page,
          sessions: idea.sourceData.sessions,
        });
      case 'fanout':
        return t('whySearch', { query: idea.sourceData.query, count: idea.sourceData.answers });
    }
  })();
  const why = measured ?? idea.reason ?? t('whyResearch');
  return (
    <li
      data-discover-idea={idea.id}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3.5 py-3"
    >
      {/* The text keeps room for its words; too narrow, and the buttons go
          under it instead of over it. */}
      <div className="min-w-0 flex-[1_1_14rem]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold break-words">{idea.name}</p>
          <ReasonBadge idea={idea} />
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={why}>
          {why}
        </p>
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant={quiet ? 'outline' : 'default'}
          onClick={onOpen}
          data-guide="topic-idea"
          className="shrink-0"
        >
          {t('getPrompts')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          aria-label={tSuggestions('dismissOne')}
          title={tSuggestions('dismissOne')}
          className="shrink-0 text-muted-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </li>
  );
}

/** A topic added with its prompts: none waiting for a spot when the card says so. */
type Added = { topic: { id: string; name: string }; added: number; waiting: number };

type Written =
  | { kind: 'writing' }
  | { kind: 'failed' }
  | { kind: 'pick'; prompts: (IdeaPrompt & { ticked: boolean })[] };

/**
 * The idea opened in place: five prompts written on this click, all ticked
 * and each editable, a store's buying questions marked. Nothing is saved
 * until "Add topic and N prompts", which adds both or neither.
 */
function IdeaPrompts({
  brandId,
  idea,
  onCancel,
  onAdded,
  onGone,
}: {
  brandId: string;
  idea: TopicSuggestion;
  onCancel: () => void;
  onAdded: (added: Added) => void;
  onGone: () => void;
}) {
  const t = useTranslations('prompts.discover');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const room = usePromptRoom(brandId);
  const showWaiting = useWaitingForSpotToast();
  const [written, setWritten] = useState<Written>({ kind: 'writing' });
  const [adding, setAdding] = useState(false);
  // Five on open; 10 or 25 picked write the list again (owner, 2026-12-22).
  const [count, setCount] = useState<TopicPromptCount>(5);

  const write = useCallback(
    async (asked: TopicPromptCount = 5) => {
      setWritten({ kind: 'writing' });
      const result = await writeIdeaPrompts(brandId, idea.id, asked).catch(() => null);
      if (result?.ok) {
        setWritten({
          kind: 'pick',
          prompts: result.prompts.map((prompt) => ({ ...prompt, ticked: true })),
        });
        return;
      }
      if (result?.error === 'gone') {
        toast.info(t('gone'));
        onGone();
        return;
      }
      setWritten({ kind: 'failed' });
    },
    [brandId, idea.id, onGone, t],
  );

  useEffect(() => {
    void write();
    // Written once per idea opened; "Try again" writes again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { askPlatforms } = usePlatformConfirm();
  const picked =
    written.kind === 'pick' ? written.prompts.filter((p) => p.ticked && p.text.trim()) : [];

  const add = async () => {
    // The platforms first (owner, 2026-12-23): nothing starts until picked.
    const engines = await askPlatforms(picked.length);
    if (!engines) return;
    setAdding(true);
    const result = await addIdeaWithPrompts(
      brandId,
      idea.id,
      picked.map((prompt) => prompt.text),
      engines,
    ).catch(() => null);
    setAdding(false);
    if (result?.ok) {
      track('discover_topic_added', {
        source: idea.source,
        prompts: result.added + result.waiting,
      });
      room.reload();
      // Past the plan's spots the waiting note says what happened; else the card does.
      showWaiting('discover_topic', result.added, result.waiting);
      onAdded({ topic: result.topic, added: result.added, waiting: result.waiting });
      return;
    }
    if (result?.error === 'gone') {
      toast.info(t('gone'));
      onGone();
      return;
    }
    toast.error(
      result?.error === 'none'
        ? t('noneAdded')
        : result?.error === 'forbidden'
          ? t('forbidden')
          : t('addFailed'),
    );
  };

  const setPrompt = (index: number, change: Partial<{ text: string; ticked: boolean }>) =>
    setWritten((prev) =>
      prev.kind === 'pick'
        ? {
            ...prev,
            prompts: prev.prompts.map((prompt, i) =>
              i === index ? { ...prompt, ...change } : prompt,
            ),
          }
        : prev,
    );

  return (
    <div data-discover-open={idea.id} className="rounded-lg border border-gold bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{idea.name}</h3>
        <Badge variant="outline" className={cn('text-xs font-normal', LABEL_TONE.yours)}>
          {t('newTopic')}
        </Badge>
        <span className="flex-1" />
        {written.kind === 'pick' && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('promptCount', { count: written.prompts.length })}
          </span>
        )}
        {written.kind !== 'failed' && (
          <div className="flex items-center gap-2 text-xs">
            <span id={`discover-count-${idea.id}`} className="font-medium text-muted-foreground">
              {t('howMany')}
            </span>
            <div
              role="group"
              aria-labelledby={`discover-count-${idea.id}`}
              data-slot="discover-count"
              className="inline-flex h-7 rounded-lg border bg-transparent p-0.5 dark:bg-muted/40"
            >
              {TOPIC_PROMPT_COUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={count === n}
                  disabled={written.kind === 'writing' || adding}
                  onClick={() => {
                    if (n === count) return;
                    setCount(n);
                    void write(n);
                  }}
                  className={cn(
                    'min-w-9 rounded-md px-2.5 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed',
                    count === n ? SEGMENT_ON + ' font-medium' : SEGMENT_OFF,
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {written.kind === 'writing' && (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t('writing')}
        </p>
      )}

      {written.kind === 'failed' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">{t('writeFailed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void write(count)}>
            {t('tryAgain')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      )}

      {written.kind === 'pick' && (
        <>
          {written.prompts.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t('noneNew')}</p>
          ) : (
            <>
              <p className="mt-1 text-xs text-muted-foreground">{t('pickHint')}</p>
              <ul className="mt-3 space-y-1.5">
                {written.prompts.map((prompt, i) => {
                  const id = `discover-prompt-${idea.id}-${i}`;
                  return (
                    <li
                      key={id}
                      data-discover-prompt={i}
                      className="flex items-center gap-2.5 rounded-md border px-2.5 py-1.5"
                    >
                      <Checkbox
                        id={id}
                        checked={prompt.ticked}
                        disabled={adding}
                        onCheckedChange={(on) => setPrompt(i, { ticked: on === true })}
                        aria-label={prompt.text}
                      />
                      <Input
                        value={prompt.text}
                        disabled={adding}
                        maxLength={200}
                        onChange={(e) => setPrompt(i, { text: e.target.value })}
                        aria-label={t('editPrompt')}
                        className="h-7 min-w-0 flex-1 border-transparent bg-transparent px-1 text-sm shadow-none focus-visible:border-input dark:bg-transparent"
                      />
                      {prompt.buying && (
                        <Badge
                          variant="outline"
                          className={cn('shrink-0 text-xs font-normal', LABEL_TONE.yours)}
                          title={t('buyingTitle')}
                        >
                          {t('buying')}
                        </Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <PromptRoomLine count={picked.length} left={room.left} className="me-auto" />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={adding}
              onClick={onCancel}
              className="ms-auto"
            >
              {t('cancel')}
            </Button>
            {written.prompts.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={adding || picked.length === 0}
                onClick={guard(() => void add(), { action: tActions('addTopics') })}
                data-action="discover.addTopic"
              >
                {adding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {adding ? t('adding') : t('add', { count: picked.length })}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
