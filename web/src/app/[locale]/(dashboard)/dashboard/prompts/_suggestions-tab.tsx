'use client';

import { useEffect, useState } from 'react';
import { peekRead, readKey, rememberRead } from '@/lib/read-cache';
import type { SourceState, SuggestionSourceStates } from '@/lib/actions/integrations';
import { getSuggestionSourceStates } from '@/lib/prompt-tab-reads';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { DISCOVER_TOPICS_ID } from '@/lib/topic-ideas';
import { DataSources } from './_data-sources-panel';
import { NewTopicsView, useTopicIdeas } from './_discover-topics';
import {
  SuggestionsCard,
  type SuggestionsView,
  type SuggestionsExporter,
} from './_suggestions-card';

/** A mapped source whose first sync has not landed yet. */
export function isAwaitingData(s: SourceState): boolean {
  return s.configured && s.connected && s.mapped && !s.firstDataAt;
}

const POLL_MS = 30_000;
// A first sync takes minutes. Past this, stop polling — a sync that failed
// would otherwise keep the page asking forever; the nightly run retries it.
const MAX_POLLS = 20;

/**
 * The Suggestions tab, one card (owner, 27 Dec 2026): the suggestion list,
 * and behind its switch the topics the brand doesn't track yet, with what
 * feeds both at its corner. One read says which sources are connected and
 * whether their data has landed.
 * While a freshly mapped source is still on its first sync the read repeats,
 * so the list can offer a refresh the moment the data arrives.
 */
export function SuggestionsTab({
  brandId,
  onAccepted,
  tracked,
  onAddTopic,
  onAddList,
  limitActions,
  upgradeAction,
  onLoaded,
  onCountChange,
  exportRef,
}: {
  brandId: string;
  onAccepted?: () => void;
  /** The brand's tracked prompts, once counted. */
  tracked?: number;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic?: () => void;
  /** Opens Add Prompt on Bulk import, for someone with a list of their own. */
  onAddList?: () => void;
  limitActions?: React.ReactNode;
  /** The locked preview's Upgrade at the plan's prompt limit (#3810), given its label. */
  upgradeAction?: (label: string) => React.ReactNode;
  /** Called once the list's read is over, failed or not: the page then reads the table. */
  onLoaded?: () => void;
  /** The open suggestions, counted: the count beside the page's Suggestions tab. */
  onCountChange?: (count: number) => void;
  /** Set to read the list's export (Export CSV), with its filters, while the list is open. */
  exportRef?: React.RefObject<SuggestionsExporter | null>;
}) {
  // undefined while loading; null when the read failed — both render nothing
  // source-related, so a status failure never gets in the way of suggestions.
  const [read, setRead] = useState<{
    brandId: string;
    states: SuggestionSourceStates | null;
  } | null>(null);
  // Opening the page again: the last states show while they're read anew.
  const states =
    read?.brandId === brandId
      ? read.states
      : peekRead<SuggestionSourceStates>(readKey(brandId, 'suggestionSources'));

  const [polls, setPolls] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getSuggestionSourceStates(brandId)
      .then((s) => {
        if (cancelled) return;
        rememberRead(readKey(brandId, 'suggestionSources'), s);
        setRead({ brandId, states: s });
      })
      .catch(() => !cancelled && setRead({ brandId, states: null }));
    return () => {
      cancelled = true;
    };
  }, [brandId, polls]);

  const awaiting = states ? isAwaitingData(states.gsc) || isAwaitingData(states.ga) : false;

  useEffect(() => {
    if (!awaiting || polls >= MAX_POLLS) return;
    const timer = setTimeout(() => setPolls((n) => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [awaiting, polls]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPolls(0);
  }, [brandId]);

  // New topics: ideas for admins and managers on a plan with topic
  // suggestions, never on the demo brand. Read beside the prompt list
  // (prompt-tab-reads), so the switch has both counts at once.
  const { canManage } = useUserRole();
  const { canUse } = useFeatureGate();
  const { isDemo } = useDemoBrand();
  const topicIdeasAllowed = canManage && canUse('topic_suggestions') && !isDemo;
  const topicIdeas = useTopicIdeas(brandId, topicIdeasAllowed);

  // The view is in the address: the Topics tab and Today link to New topics.
  const [view, setView] = useState<SuggestionsView>('prompts');
  useEffect(() => {
    const follow = () =>
      setView(window.location.hash === `#${DISCOVER_TOPICS_ID}` ? 'topics' : 'prompts');
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  const changeView = (next: SuggestionsView) => {
    setView(next);
    const { pathname, search } = window.location;
    window.history.replaceState(
      window.history.state,
      '',
      `${pathname}${search}${next === 'topics' ? `#${DISCOVER_TOPICS_ID}` : ''}`,
    );
  };

  return (
    <SuggestionsCard
      brandId={brandId}
      onAccepted={onAccepted}
      onAddTopic={onAddTopic}
      onAddList={onAddList}
      sourceStates={states ?? null}
      sources={<DataSources states={states} />}
      newTopics={
        topicIdeasAllowed
          ? {
              view,
              onChange: changeView,
              count: topicIdeas.loaded ? topicIdeas.ideas.length : null,
              content: <NewTopicsView brandId={brandId} ideas={topicIdeas} onAdded={onAccepted} />,
            }
          : undefined
      }
      tracked={tracked}
      limitActions={limitActions}
      upgradeAction={upgradeAction}
      exportRef={exportRef}
      onLoaded={onLoaded}
      onCountChange={onCountChange}
    />
  );
}
