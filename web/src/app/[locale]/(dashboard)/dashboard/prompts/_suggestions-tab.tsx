'use client';

import { useEffect, useState } from 'react';
import { peekRead, readKey, rememberRead } from '@/lib/read-cache';
import {
  getSuggestionSourceStates,
  type SourceState,
  type SuggestionSourceStates,
} from '@/lib/actions/integrations';
import { useUserRole } from '@/hooks/use-user-role';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useDemoBrand } from '@/components/providers/demo-brand-provider';
import { DataSourcesPanel } from './_data-sources-panel';
import { DiscoverTopicsCard, useTopicIdeas } from './_discover-topics';
import { SuggestionsCard, type SuggestionsExporter } from './_suggestions-card';

/** A mapped source whose first sync has not landed yet. */
export function isAwaitingData(s: SourceState): boolean {
  return s.configured && s.connected && s.mapped && !s.firstDataAt;
}

const POLL_MS = 30_000;
/** The topic ideas are read after the prompt list, or after this long if the list stalls. */
const IDEAS_AFTER_MS = 4_000;
// A first sync takes minutes. Past this, stop polling — a sync that failed
// would otherwise keep the page asking forever; the nightly run retries it.
const MAX_POLLS = 20;

/**
 * The Suggestions tab: the data-sources panel, "Discover new areas" (topic
 * ideas) and the suggestion list, fed by one read of which sources are
 * connected and whether their data has landed.
 * While a freshly mapped source is still on its first sync the read repeats,
 * so the list can offer a refresh the moment the data arrives.
 */
export function SuggestionsTab({
  brandId,
  onAccepted,
  onAddTopic,
  limitActions,
  upgradeAction,
  onCountChange,
  exportRef,
}: {
  brandId: string;
  onAccepted?: () => void;
  /** "Add a topic" on a brand without one: the page's Topics tab, with Add Topic open. */
  onAddTopic?: () => void;
  limitActions?: React.ReactNode;
  /** The locked preview's Upgrade at the plan's prompt limit (#3810), given its label. */
  upgradeAction?: (label: string) => React.ReactNode;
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

  // "Discover new areas": topic ideas for admins and managers on a plan with
  // topic suggestions, never on the demo brand. Read once the prompt list has
  // its own, so neither waits behind the other in the server-action queue.
  const { canManage } = useUserRole();
  const { canUse } = useFeatureGate();
  const { isDemo } = useDemoBrand();
  const topicIdeasAllowed = canManage && canUse('topic_suggestions') && !isDemo;
  const [listRead, setListRead] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setListRead(brandId), IDEAS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [brandId]);
  const topicIdeas = useTopicIdeas(brandId, topicIdeasAllowed, listRead === brandId);

  return (
    <>
      <DataSourcesPanel states={states} />
      <DiscoverTopicsCard brandId={brandId} ideas={topicIdeas} onAdded={onAccepted} />
      <SuggestionsCard
        brandId={brandId}
        onAccepted={onAccepted}
        onAddTopic={onAddTopic}
        sourceStates={states ?? null}
        limitActions={limitActions}
        upgradeAction={upgradeAction}
        exportRef={exportRef}
        onCountChange={(count) => {
          setListRead(brandId);
          onCountChange?.(count);
        }}
      />
    </>
  );
}
