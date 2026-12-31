'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSimulationJourney } from '@/lib/actions/simulation';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { Journey } from '@/lib/simulation/journey';
import { readJourney } from '@/lib/simulation/read-journey';
import { must } from '@/lib/simulation/read-next-questions';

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
  return readJourney(supabase, brandId, promptId, (texts, ids) =>
    getSimulationJourney(brandId, texts, ids),
  );
}
