import supabaseAdmin from '../../config/supabase.js';
import { keywordStage } from '../keyword-stages.js';
import { audienceFor } from './audiences.js';
import { mainRegion, readUnit, regionsOf, unitId } from './unit.js';

/**
 * A brand's set-up of the customer simulation (simulation_settings and
 * simulation_prompts, 00813): what the set-up screen shows, and saving what
 * was picked. Stored data only: nothing here asks a model.
 *
 * The caller has checked that the person may work on the brand.
 */

/** Prompts one brand can choose, each counted once a country (unit.js). */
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

/** Every row of a query, page by page. */
export async function readPages(query, what) {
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
 * What the set-up screen shows: the brand's active prompts, a row for each
 * country a prompt is tracked in, how each stands
 * on each platform it has answers from, when it was last simulated, and what was chosen before.
 *
 * @param {{ id: string, language?: string | null, region?: string | null }} brand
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
    readPages(
      () => ofBrand('simulation_prompts', 'prompt_id, region').order('prompt_id').order('region'),
      'chosen',
    ),
    ofBrand('simulation_audiences', 'id, topic_id, personas, topics(id, name)').then((res) =>
      must(res, 'audiences'),
    ),
  ]);

  const byUnit = new Map();
  for (const row of standing) {
    if (NOT_READ.has(row.platform)) continue;
    const unit = unitId(row.prompt_id, row.region);
    if (!byUnit.has(unit)) byUnit.set(unit, {});
    byUnit.get(unit)[row.platform] = standingOf(row);
  }
  const platforms = new Set(
    prompts.flatMap((p) => p.platforms ?? []).filter((id) => !NOT_READ.has(id)),
  );
  const active = new Set(
    prompts.flatMap((p) => regionsOf(p).map((region) => unitId(p.id, region))),
  );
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
    country: brand.region ?? null,
    prompts: prompts.flatMap((p) => {
      const regions = regionsOf(p);
      const main = mainRegion(regions, brand.region);
      const stage = p.funnel_stage ?? keywordStage(p.text, brand.language) ?? 'compare';
      return regions.map((region) => {
        const id = unitId(p.id, region);
        return {
          id,
          promptId: p.id,
          region,
          // The one picked without asking.
          main: region === main,
          text: p.text,
          topic: p.topics ? { id: p.topics.id, name: p.topics.name } : null,
          stage,
          tags: p.tags ?? [],
          standing: byUnit.get(id) ?? {},
          done: done[id] ?? null,
        };
      });
    }),
    chosen: settings
      ? {
          platforms: settings.platforms,
          customers: settings.customers,
          prompts: chosen.map((c) => unitId(c.prompt_id, c.region)).filter((id) => active.has(id)),
          personasOff: (settings.personas_off ?? []).filter((key) => keys.has(key)),
        }
      : null,
    personas,
  };
}

/**
 * The choices as they are kept. A prompt, a country it isn't tracked in or a platform that isn't the brand's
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
  const ownIds = new Set(own.flatMap((p) => regionsOf(p).map((region) => unitId(p.id, region))));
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
  const wantedPrompts = new Set(wanted.map((id) => readUnit(id).promptId));
  const readers = own
    .filter((p) => wantedPrompts.has(p.id))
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
      prompts.map(readUnit).map(({ promptId, region }) => ({
        prompt_id: promptId,
        region,
        brand_id: brand.id,
      })),
      { onConflict: 'prompt_id,region' },
    ),
    'chosen',
  );
  // The new ones are in before the old ones go: a failure between leaves more, never none.
  const before = await readPages(
    () =>
      db
        .from('simulation_prompts')
        .select('prompt_id, region')
        .eq('brand_id', brand.id)
        .order('prompt_id')
        .order('region'),
    'chosen',
  );
  const keep = new Set(prompts);
  const gone = before.filter((r) => !keep.has(unitId(r.prompt_id, r.region)));
  for (const region of new Set(gone.map((r) => r.region))) {
    const ids = gone.filter((r) => r.region === region).map((r) => r.prompt_id);
    for (let i = 0; i < ids.length; i += 50) {
      must(
        await db
          .from('simulation_prompts')
          .delete()
          .eq('brand_id', brand.id)
          .eq('region', region)
          .in('prompt_id', ids.slice(i, i + 50)),
        'chosen',
      );
    }
  }
}
