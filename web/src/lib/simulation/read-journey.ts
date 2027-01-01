import type { SupabaseClient } from '@supabase/supabase-js';
import { parseFunnelStage, type FunnelStage } from '@/lib/funnel-stages';
import { PATH_DAYS } from './answer-path';
import {
  furthestBehind,
  JOURNEY_QUESTIONS,
  questionOf,
  STEPS,
  type Journey,
  type JourneySide,
} from './journey';
import { standingOf, type StoredAnswer } from './next-questions';
import {
  daysAgo,
  must,
  ofRegion,
  readNextQuestions,
  readStandings,
  type TrackedQuestion,
} from './read-next-questions';

/** ChatGPT's answers read for their follow-ups: a month, several times a day. */
const ANSWERS = 200;

/**
 * A tracked prompt's journey map (journey.ts) in one country, from what is stored. `client`
 * is the person's, or one whose caller checked the brand: every read is limited
 * to it as well. `readSide` asks the API for the steps of these texts and the
 * results of these prompts. Null for a prompt that isn't the brand's; throws
 * when a read fails.
 */
export async function readJourney(
  supabase: SupabaseClient,
  brandId: string,
  { promptId, region }: { promptId: string; region: string },
  readSide: (texts: string[], promptIds: string[]) => Promise<JourneySide>,
): Promise<Journey | null> {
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
      .or(ofRegion(region))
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
    readStandings(supabase, brandId, [promptId, ...ids], region, ', citations'),
    questions.length
      ? readSide(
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
    region,
    topic: prompt.topics as unknown as Journey['topic'],
    standing: standingOf(answersOf(promptId)),
    questions: STEPS.flatMap((step) => placed.filter((q) => q.step === step)),
    ...furthestBehind(inStep),
    averages: side.averages,
  };
}
