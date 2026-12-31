import supabaseAdmin from '../../config/supabase.js';
import { keywordStage } from '../keyword-stages.js';
import { audienceFor } from './audiences.js';

/**
 * A brand's set-up of the customer simulation (simulation_settings and
 * simulation_prompts, 00813): what the set-up screen shows, and saving what
 * was picked. Stored data only: nothing here asks a model.
 *
 * The caller has checked that the person may work on the brand.
 */

/** Prompts one brand can choose. */
export const PROMPT_LIMIT = 50;
/** How many customers can read. 1,000 is shown but not open to anyone yet. */
export const CUSTOMER_COUNTS = [100];
export const DEFAULT_CUSTOMERS = 100;
/** Days of answers behind each prompt's standing: the days a run reads. */
const DAYS = 7;
const DAY_MS = 86_400_000;
const PAGE = 1000;
/** Shopping cards are no answer a customer reads. */
const NOT_READ = new Set(['chatgpt-shopping']);

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data;
};

const refusal = (code) =>
  Object.assign(new Error('This set-up can’t be saved.'), { code, status: 400 });

async function readPages(query, what) {
  const all = [];
  for (let from = 0; ; from += PAGE) {
    const rows = must(await query().range(from, from + PAGE - 1), what);
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

/** A persona's key in personas_off: its id is its audience's own. */
export const personaKey = (audienceId, personaId) => `${audienceId}:${personaId}`;

/**
 * The audiences without the personas left out. One with none left keeps them
 * all: somebody has to read.
 */
export function withoutPersonas(audiences, off = []) {
  const out = new Set(off);
  return audiences.map((audience) => {
    const personas = audience.personas.filter((p) => !out.has(personaKey(audience.id, p.id)));
    return personas.length ? { ...audience, personas } : audience;
  });
}

const readPrompts = (db, brandId) =>
  readPages(
    () =>
      db
        .from('prompts')
        .select(
          'id, text, platforms, regions, tags, funnel_stage, topics(id, name), prompt_sets!inner(brand_id)',
        )
        .eq('prompt_sets.brand_id', brandId)
        .eq('is_active', true)
        .order('id'),
    'prompts',
  );

/** `missed`: a competitor is named and the brand isn't; `named`; `nobody`. */
const standingOf = ({ named, rival }) => (named > 0 ? 'named' : rival ? 'missed' : 'nobody');

/**
 * What the set-up screen shows: the brand's active prompts, how each stands
 * on each platform it has answers from, when it was last simulated, and what was chosen before.
 *
 * @param {{ id: string, language?: string | null }} brand
 */
export async function readSetupScreen(brand, { db = supabaseAdmin, now = Date.now() } = {}) {
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const ofBrand = (table, columns) => db.from(table).select(columns).eq('brand_id', brand.id);
  const [prompts, standing, done, settings, chosen, audiences] = await Promise.all([
    readPrompts(db, brand.id),
    db
      .rpc('simulation_prompt_standing', {
        p_brand_id: brand.id,
        p_day_from: day(now - (DAYS - 1) * DAY_MS),
        p_day_to: day(now),
      })
      .then((res) => must(res, 'standing') ?? []),
    db
      .rpc('simulation_prompts_done', { p_brand_id: brand.id })
      .then((res) => must(res, 'done') ?? {}),
    ofBrand('simulation_settings', 'platforms, customers, personas_off')
      .maybeSingle()
      .then((res) => must(res, 'settings')),
    readPages(() => ofBrand('simulation_prompts', 'prompt_id').order('prompt_id'), 'chosen'),
    ofBrand('simulation_audiences', 'id, topic_id, personas, topics(id, name)').then((res) =>
      must(res, 'audiences'),
    ),
  ]);

  const byPrompt = new Map();
  for (const row of standing) {
    if (NOT_READ.has(row.platform)) continue;
    if (!byPrompt.has(row.prompt_id)) byPrompt.set(row.prompt_id, {});
    byPrompt.get(row.prompt_id)[row.platform] = standingOf(row);
  }
  const platforms = new Set(
    prompts.flatMap((p) => p.platforms ?? []).filter((id) => !NOT_READ.has(id)),
  );
  const active = new Set(prompts.map((p) => p.id));
  // The brand's own first: they read for every topic without its own.
  const personas = audiences
    .sort((a, b) => (a.topics?.name ?? '').localeCompare(b.topics?.name ?? ''))
    .flatMap((a) =>
      a.personas.map((p) => ({
        key: personaKey(a.id, p.id),
        name: p.name,
        description: p.description ?? '',
        topic: a.topics ? { id: a.topics.id, name: a.topics.name } : null,
      })),
    );
  const keys = new Set(personas.map((p) => p.key));
  return {
    limit: PROMPT_LIMIT,
    platforms: [...platforms].sort(),
    prompts: prompts.map((p) => ({
      id: p.id,
      text: p.text,
      topic: p.topics ? { id: p.topics.id, name: p.topics.name } : null,
      stage: p.funnel_stage ?? keywordStage(p.text, brand.language) ?? 'compare',
      regions: p.regions ?? [],
      tags: p.tags ?? [],
      standing: byPrompt.get(p.id) ?? {},
      done: done[p.id] ?? null,
    })),
    chosen: settings
      ? {
          platforms: settings.platforms,
          customers: settings.customers,
          prompts: chosen.map((c) => c.prompt_id).filter((id) => active.has(id)),
          personasOff: (settings.personas_off ?? []).filter((key) => keys.has(key)),
        }
      : null,
    personas,
  };
}

/**
 * The choices as they are kept. A prompt or platform that isn't the brand's
 * own is refused (`invalid`), as is more than the limit, or leaving out every
 * persona of a topic that is asked about.
 *
 * @param {{ id: string }} brand
 * @param {{ prompts: string[], platforms: string[], customers: number,
 *   personasOff?: string[] }} choice
 */
export async function checkChoice(
  brand,
  { prompts, platforms, customers, personasOff = [] },
  { db = supabaseAdmin } = {},
) {
  const wanted = [...new Set(prompts)];
  const own = await readPrompts(db, brand.id);
  const ownIds = new Set(own.map((p) => p.id));
  const ownPlatforms = new Set(own.flatMap((p) => p.platforms ?? []));
  if (
    !wanted.length ||
    wanted.length > PROMPT_LIMIT ||
    !platforms.length ||
    !CUSTOMER_COUNTS.includes(customers) ||
    wanted.some((id) => !ownIds.has(id)) ||
    platforms.some((id) => NOT_READ.has(id) || !ownPlatforms.has(id))
  ) {
    throw refusal('invalid');
  }
  const audiences = must(
    await db.from('simulation_audiences').select('id, topic_id, personas').eq('brand_id', brand.id),
    'audiences',
  );
  const off = new Set(personasOff);
  const isOff = (a) => (p) => off.has(personaKey(a.id, p.id));
  const readers = own
    .filter((p) => wanted.includes(p.id))
    .map((p) => audienceFor(audiences, p.topics?.id ?? null));
  if (readers.some((a) => a?.personas.length && a.personas.every(isOff(a)))) {
    throw refusal('invalid');
  }
  return {
    prompts: wanted,
    platforms: [...new Set(platforms)],
    customers,
    // Only what is there: another brand's, or one deleted since, says nothing.
    personasOff: audiences.flatMap((a) =>
      a.personas.filter(isOff(a)).map((p) => personaKey(a.id, p.id)),
    ),
  };
}

/** Saves the choices, in place of the ones before, once checkChoice lets them through. */
export async function saveSetup(brand, choice, { db = supabaseAdmin } = {}) {
  const { prompts, platforms, customers, personasOff } = await checkChoice(brand, choice, { db });
  must(
    await db
      .from('simulation_settings')
      .upsert(
        { brand_id: brand.id, platforms, customers, personas_off: personasOff },
        { onConflict: 'brand_id' },
      ),
    'settings',
  );
  must(
    await db.from('simulation_prompts').upsert(
      prompts.map((prompt_id) => ({ prompt_id, brand_id: brand.id })),
      { onConflict: 'prompt_id' },
    ),
    'chosen',
  );
  // The new ones are in before the old ones go: a failure between leaves more, never none.
  const before = await readPages(
    () =>
      db.from('simulation_prompts').select('prompt_id').eq('brand_id', brand.id).order('prompt_id'),
    'chosen',
  );
  const keep = new Set(prompts);
  const gone = before.map((r) => r.prompt_id).filter((id) => !keep.has(id));
  for (let i = 0; i < gone.length; i += 50) {
    must(
      await db
        .from('simulation_prompts')
        .delete()
        .eq('brand_id', brand.id)
        .in('prompt_id', gone.slice(i, i + 50)),
      'chosen',
    );
  }
}
