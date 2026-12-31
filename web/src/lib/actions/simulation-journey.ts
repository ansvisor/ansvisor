'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSimulationJourney, type JourneySide } from '@/lib/actions/simulation';
import { parseFunnelStage, type FunnelStage } from '@/lib/funnel-stages';
import { PATH_DAYS } from '@/lib/simulation/answer-path';
import { simulationEnabled } from '@/lib/simulation/flag';
import {
  furthestBehind,
  JOURNEY_QUESTIONS,
  questionOf,
  STEPS,
  type Journey,
} from '@/lib/simulation/journey';
import { standingOf, type StoredAnswer } from '@/lib/simulation/next-questions';
import {
  daysAgo,
  must,
  readNextQuestions,
  readStandings,
  type TrackedQuestion,
} from '@/lib/simulation/read-next-questions';

/** ChatGPT's answers read for their follow-ups: a month, several times a day. */
const ANSWERS = 200;
const PAGE = 1000;

export interface JourneyPrompt {
  id: string;
  text: string;
  topic: { id: string; name: string } | null;
  regions: string[];
}

/** The prompts a journey can start from: the tracked ones, by topic. Throws when they can't be read. */
export async function getJourneyPrompts(brandId: string): Promise<JourneyPrompt[]> {
  if (!simulationEnabled() || !z.uuid().safeParse(brandId).success) return [];
  const supabase = await createClient();
  const all: JourneyPrompt[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = (must(
      await supabase
        .from('prompts')
        .select('id, text, regions, topics(id, name), prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .eq('is_active', true)
        .order('id')
        .range(from, from + PAGE - 1),
    ) ?? []) as unknown as (Omit<JourneyPrompt, 'topic'> & { topics: JourneyPrompt['topic'] })[];
    all.push(
      ...rows.map((p) => ({ id: p.id, text: p.text, topic: p.topics, regions: p.regions ?? [] })),
    );
    if (rows.length < PAGE) break;
  }
  return all.sort(
    (a, b) =>
      Number(!a.topic) - Number(!b.topic) ||
      (a.topic?.name ?? '').localeCompare(b.topic?.name ?? '') ||
      a.text.localeCompare(b.text),
  );
}

/**
 * A tracked prompt's journey map (lib/simulation/journey.ts). Reads what is
 * stored, as the person under row-level security, and asks nothing of a model
 * or a provider. Null for a prompt that isn't the brand's; throws when a read
 * fails.
 */
export async function getJourney(brandId: string, promptId: string): Promise<Journey | null> {
  if (!simulationEnabled()) return null;
  if (![brandId, promptId].every((id) => z.uuid().safeParse(id).success)) return null;
  // follow_up_questions isn't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const [found, suggested] = await Promise.all([
    supabase
      .from('prompts')
      .select('id, text, topics(id, name), prompt_sets!inner(brand_id)')
      .eq('id', promptId)
      .eq('prompt_sets.brand_id', brandId)
      .maybeSingle(),
    supabase
      .from('prompt_results')
      .select('platform, mention_count, citation_count, competitor_mentions, follow_up_questions')
      .eq('brand_id', brandId)
      .eq('prompt_id', promptId)
      .eq('platform', 'chatgpt-web')
      .gte('created_at', daysAgo(PATH_DAYS))
      .order('created_at', { ascending: false })
      .order('id')
      .limit(ANSWERS),
  ]);
  const prompt = must(found);
  if (!prompt) return null;

  const { questions, tracked } = await readNextQuestions(
    supabase,
    brandId,
    prompt,
    (must(suggested) ?? []) as unknown as StoredAnswer[],
    JOURNEY_QUESTIONS,
  );
  const stageOf = (p: TrackedQuestion | undefined) => parseFunnelStage(p?.funnel_stage);
  const unplaced = questions.filter((q) => !stageOf(tracked.get(q)));
  const ids = [...tracked.values()].map((p) => p.id);
  const nothing: JourneySide = { steps: [], results: {}, averages: [] };
  const [answers, side] = await Promise.all([
    readStandings(supabase, brandId, [promptId, ...ids], ', citations'),
    questions.length
      ? getSimulationJourney(
          brandId,
          unplaced.map((q) => q.text),
          ids,
        )
      : nothing,
  ]);
  const answersOf = (id: string) => answers.filter((a) => a.prompt_id === id);

  const inStep: Record<FunnelStage, StoredAnswer[]> = { learn: [], compare: [], choose: [] };
  const placed = questions.map((question) => {
    const own = tracked.get(question);
    const step = stageOf(own) ?? side.steps[unplaced.indexOf(question)] ?? 'compare';
    const of = own ? answersOf(own.id) : [];
    inStep[step].push(...of);
    return questionOf(
      {
        text: question.text,
        sources: question.sources,
        step,
        prompt: own ? { id: own.id, active: own.is_active } : null,
        result: (own && side.results[own.id]) ?? null,
      },
      of,
    );
  });
  return {
    prompt: { id: prompt.id, text: prompt.text },
    topic: prompt.topics as unknown as Journey['topic'],
    standing: standingOf(answersOf(promptId)),
    questions: STEPS.flatMap((step) => placed.filter((q) => q.step === step)),
    ...furthestBehind(inStep),
    averages: side.averages,
  };
}
