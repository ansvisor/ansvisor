'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { getPromptDemand } from '@/lib/actions/action-center';
import type { Signal } from '@/lib/signals/map';
import {
  affectedOf,
  affectedPromptIds,
  affectedSignals,
  type Affected,
  type KeptEntity,
} from '@/lib/action-center/affected';
import type { GoalEvent } from '@/lib/action-center/goal';
import { actionStory, type ActionStory } from '@/lib/action-center/story';
import type { DemandLevel } from '@/lib/prompt-demand';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';

/** What the story reads of an action. */
export interface StoryAction {
  id: string;
  payload: Record<string, unknown>;
  createdAt: string;
  status: string;
  dueDate: string | null;
}

/**
 * What a drawer works out from an action's signals (AC-003): what the ones it
 * rests on affect item by item, and the Why and Goal in the action's own
 * terms. Shared by the Actions and the History drawers and Chat, so an action
 * reads the same in each. `signals` is null until the caller has read them;
 * `ready` once they are in.
 */
export function useActionStory(
  action: StoryAction | null,
  signals: Signal[] | null,
  /** What the action kept when it was created (00244): its Affected rows, when read. */
  kept: KeptEntity[] | null = null,
  /** Its History, oldest first: when work started, for the goal's date. */
  events?: readonly GoalEvent[],
): {
  affected: Affected | null;
  story: ActionStory | null;
  ready: boolean;
} {
  const tStory = useTranslations('actionCenter.actionsPage.drawer.story');
  const format = useFormatter();

  const evidence = useMemo(
    () => (action && signals ? affectedSignals(signals, action.id) : null),
    [action, signals],
  );
  const affected = useMemo(
    () => (action && evidence ? affectedOf(evidence, action.payload ?? {}, kept) : null),
    [action, evidence, kept],
  );

  // Why and Goal in the action's own terms; null for an action a person sent,
  // which carries its own.
  const story = useMemo(
    () =>
      action && evidence
        ? actionStory(
            {
              signals: evidence,
              createdAt: action.createdAt,
              status: action.status,
              events,
              dueDate: action.dueDate,
              payload: action.payload ?? {},
              // The Affected tab's set: the counts and goal match it (AC-20).
              affected: affected ?? undefined,
            },
            tStory,
            {
              day: (date) => format.dateTime(date, { month: 'short', day: 'numeric' }),
              list: (items) => format.list(items, { type: 'conjunction' }),
            },
          )
        : null,
    [action, evidence, affected, events, tStory, format],
  );

  return { affected, story, ready: signals !== null };
}

/**
 * Each Affected prompt's Demand level, High, Medium or Low, as Tracked
 * Prompts shows it (AC-003): no estimated AI searches reach a user (owner,
 * 2026-12-14). Best effort: without it the column is left out. Kept with the
 * prompts it was read for, so a read still under way is told apart from one
 * that failed; `read` once it is in, or has failed, so the exports wait for it.
 */
export function useAffectedDemand(
  brandId: string,
  affected: Affected | null,
): {
  demand: Map<string, DemandLevel> | null;
  details: Map<string, PromptDemandDetail> | null;
  read: boolean;
} {
  const idsKey = useMemo(() => (affected ? affectedPromptIds(affected).join(',') : ''), [affected]);
  const key = `${brandId}:${idsKey}`;
  const [levels, setLevels] = useState<{
    key: string;
    demand: Map<string, PromptDemandDetail> | null;
  } | null>(null);
  useEffect(() => {
    if (!idsKey) return;
    let cancelled = false;
    const readKey = `${brandId}:${idsKey}`;
    getPromptDemand(brandId, idsKey.split(',')).then(
      (read) => {
        if (!cancelled) setLevels({ key: readKey, demand: new Map(Object.entries(read)) });
      },
      () => {
        if (!cancelled) setLevels({ key: readKey, demand: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [brandId, idsKey]);
  const here = levels?.key === key;
  const details = idsKey && here ? levels.demand : null;
  const demand = useMemo(
    () => (details ? new Map([...details].map(([id, d]) => [id, d.level] as const)) : null),
    [details],
  );
  return { demand, details, read: !idsKey || here };
}
