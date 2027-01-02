'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getSimulationJourney } from '@/lib/actions/simulation';
import { simulationEnabled } from '@/lib/simulation/flag';
import type { Journey } from '@/lib/simulation/journey';
import { simulationOpen } from '@/lib/simulation/read-access';
import { readJourney } from '@/lib/simulation/read-journey';
import { must } from '@/lib/simulation/read-next-questions';
import { sampleIfEarly } from '@/lib/simulation/read-sample';
import { sampleJourney, sampleJourneyPrompts } from '@/lib/simulation/sample';
import { mainRegion, readUnit, regionsOf, unitId } from '@/lib/simulation/unit';

const PAGE = 1000;

/** A tracked prompt in one of its countries (unit.ts). */
export interface JourneyPrompt {
  id: string;
  promptId: string;
  region: string;
  text: string;
  topic: { id: string; name: string } | null;
  /** The country to show: none where there is no other to tell it from. */
  regions: string[];
}

/** The prompts a journey can start from: the tracked ones, by topic, each in its main country first. Throws when they can't be read. */
export async function getJourneyPrompts(brandId: string): Promise<JourneyPrompt[]> {
  const early = await sampleIfEarly();
  if (early) return sampleJourneyPrompts(early.w);
  if (!simulationEnabled() || !z.guid().safeParse(brandId).success) return [];
  if (!(await simulationOpen())) return [];
  const supabase = await createClient();
  const found: {
    id: string;
    text: string;
    regions: string[] | null;
    topics: JourneyPrompt['topic'];
  }[] = [];
  const brand = must(
    await supabase.from('brands').select('region').eq('id', brandId).maybeSingle(),
  );
  for (let from = 0; ; from += PAGE) {
    const rows = (must(
      await supabase
        .from('prompts')
        .select('id, text, regions, topics(id, name), prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .eq('is_active', true)
        .order('id')
        .range(from, from + PAGE - 1),
    ) ?? []) as unknown as typeof found;
    found.push(...rows);
    if (rows.length < PAGE) break;
  }
  const mixed = new Set(found.flatMap((p) => regionsOf(p.regions))).size > 1;
  const all = found.flatMap(({ id, text, topics, regions }): JourneyPrompt[] => {
    const own = regionsOf(regions);
    const main = mainRegion(own, brand?.region);
    return [main, ...own.filter((r) => r !== main)].map((region) => ({
      id: unitId(id, region),
      promptId: id,
      region,
      text,
      topic: topics,
      regions: region && (mixed || own.length > 1) ? [region] : [],
    }));
  });
  return all.sort(
    (a, b) =>
      Number(!a.topic) - Number(!b.topic) ||
      (a.topic?.name ?? '').localeCompare(b.topic?.name ?? '') ||
      a.text.localeCompare(b.text),
  );
}

/**
 * A tracked prompt's journey map in one country (lib/simulation/journey.ts);
 * `unit` is a JourneyPrompt's id. Reads what is
 * stored, as the person under row-level security, and asks nothing of a model
 * or a provider. Null for a prompt that isn't the brand's; throws when a read
 * fails.
 */
export async function getJourney(brandId: string, unit: string): Promise<Journey | null> {
  const early = await sampleIfEarly();
  if (early) return sampleJourney(unit, early.w, early.now);
  if (!simulationEnabled() || !(await simulationOpen())) return null;
  const { promptId, region } = readUnit(unit);
  if (![brandId, promptId].every((id) => z.guid().safeParse(id).success)) return null;
  if (region.length > 20) return null;
  // follow_up_questions isn't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;
  return readJourney(supabase, brandId, { promptId, region }, (texts, ids) =>
    getSimulationJourney(brandId, texts, ids, region),
  );
}
