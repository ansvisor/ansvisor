import supabaseAdmin from '../../../config/supabase.js';
import { currencyOfRegion } from '../../country-currencies.js';
import { readPages } from '../setup.js';
import { readBehaviours } from './behaviour-store.js';
import { readAgentRun } from './run.js';
import { MOST_TASKS, guessKind, stageOf } from './tasks.js';

/**
 * What the AI agents' set-up screen shows: the brand's tracked prompts, each
 * with the kind of task it looks like and when agents last did it, the
 * behaviours, the countries to choose from, and how the latest run stands. Stored data only, no model.
 *
 * The caller has checked that the person may work on the brand.
 *
 * @param {{ id: string, language?: string | null, region?: string | null }} brand
 */
export async function readAgentSetup(brand, { db = supabaseAdmin } = {}) {
  const [prompts, results, behaviours, run] = await Promise.all([
    readPages(
      () =>
        db
          .from('prompts')
          .select('id, text, regions, funnel_stage, topics(id, name), prompt_sets!inner(brand_id)')
          .eq('prompt_sets.brand_id', brand.id)
          .eq('is_active', true)
          .order('id'),
      'prompts',
    ),
    readPages(
      () =>
        db
          .from('simulation_agent_results')
          .select('id, prompt_id, found, created_at, simulation_agent_runs!inner(status)')
          .eq('brand_id', brand.id)
          .eq('simulation_agent_runs.status', 'done')
          .order('created_at', { ascending: true })
          .order('id'),
      'agent results',
    ),
    readBehaviours(brand.id, { db }),
    readAgentRun(brand.id, { db }),
  ]);
  // The oldest first: the latest one stays.
  const done = new Map(
    results.filter((r) => r.prompt_id && r.found).map((r) => [r.prompt_id, r.created_at]),
  );
  // The brand's own first, then those its prompts are tracked in.
  const countries = new Set(
    [brand.region, ...prompts.flatMap((p) => p.regions ?? [])]
      .filter(Boolean)
      .map((region) => region.split(/[-~]/)[0]),
  );
  return {
    limit: MOST_TASKS,
    countries: [...countries].map((code) => ({ code, currency: currencyOfRegion(code) ?? null })),
    prompts: prompts.map((p) => ({
      id: p.id,
      text: p.text,
      topic: p.topics ? { id: p.topics.id, name: p.topics.name } : null,
      stage: stageOf(p, brand.language),
      kind: guessKind(p, brand.language),
      done: done.get(p.id) ?? null,
    })),
    behaviours,
    run,
  };
}
