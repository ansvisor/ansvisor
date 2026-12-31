'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { usePlatformsOnce } from '@/components/prompts/platform-confirm';
import { useTopicFirstDialog } from '@/components/prompts/topic-first';
import { useWaitingForSpotToast } from '@/components/prompts/waiting-for-spot';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { trackFanoutQuery } from '@/lib/actions/fanout';
import type { QuestionSource } from '@/lib/simulation/next-questions';
import { isNoTopics } from '@/lib/topics-required';

type Question = { text: string; sources: QuestionSource[] };

/** Tracks next questions, in the country they were found in, through the app's own add path, its platforms and its plan limits. */
export function useTrackQuestions(
  brandId: string,
  topic: string | undefined,
  region: string,
  onTracked: (text: string, how: 'tracked' | 'waiting') => void,
) {
  const t = useTranslations('simulation.answerPath');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const once = usePlatformsOnce(brandId);
  const topicFirst = useTopicFirstDialog();
  const showWaiting = useWaitingForSpotToast();
  /** Those being added. */
  const [adding, setAdding] = useState<string[]>([]);

  const track = async (questions: Question[]) => {
    const engines = await once.pick(questions.length);
    if (!engines) return;
    setAdding(questions.map((q) => q.text));
    let [tracked, waiting] = [0, 0];
    try {
      // One after another: each takes its place in the plan before the next.
      for (const { text, sources } of questions) {
        const added = await trackFanoutQuery(brandId, text, engines, {
          source: sources[0] === 'google' ? 'paa' : 'chatgpt',
          topic,
          region: region || undefined,
        });
        if ('error' in added) {
          if (isNoTopics(added)) topicFirst.show();
          else toast.error(t('questions.failed'));
          break;
        }
        if (added.waiting) waiting += 1;
        else tracked += 1;
        onTracked(text, added.waiting ? 'waiting' : 'tracked');
      }
    } catch (err) {
      console.error('Tracking a next question failed:', err);
      toast.error(t('questions.failed'));
    } finally {
      setAdding([]);
    }
    if (waiting) showWaiting('fanout', tracked, waiting);
  };
  return {
    track: guard((questions: Question[]) => void track(questions), {
      action: tActions('trackPrompts'),
    }),
    adding,
    dialog: topicFirst.dialog,
  };
}
