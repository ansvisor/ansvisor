import supabaseAdmin from '../../config/supabase.js';
import { ENGINE_VERSION, keptBrands, simulate } from './engine.js';
import { explain, factsOf, reasonOf } from './explain.js';
import { peopleOf } from './people.js';
import { pageOf, personasOf, stagesOf, topicsOf, worded } from './summary.js';
import { readTries } from './tries.js';
import { readUnit, shownRegions, unitId } from './unit.js';

/**
 * A finished run's results as the screens show them (simulation_predictions,
 * 00813). Always limited to the brand; the coefficients a prediction was
 * worked out with are used here and never sent.
 *
 * The caller has checked that the person may see the brand.
 */

const PAGE = 1000;
/** Brands shown for one prediction, the own brand on top of them. */
const RIVALS = 6;
/** Predictions one page of a download holds: each brings its answers and customers. */
export const DOWNLOAD_PAGE = 25;

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data;
};

/** The names of the brand's tracked competitors, by id. */
const competitorNames = async (db, brandId) =>
  new Map(
    must(
      await db.from('competitors').select('id, name').eq('brand_id', brandId),
      'competitors',
    ).map((c) => [c.id, c.name]),
  );

/** The names the answers themselves use, by brand id. */
const namesIn = (answers) =>
  new Map(answers.flatMap((a) => a.brands.map((b) => [b.id, b.name ?? b.id])));

/** Everyone but the own brand, by share, highest first. */
const rivalsOf = (shares, ownId) =>
  Object.entries(shares)
    .filter(([id, share]) => id !== ownId && share > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));

/** What resultRow needs of a prediction. */
export const RESULT_COLUMNS =
  'id, prompt_id, prompt_text, topic_id, region, platform, stage, shares, range_low, range_high, customers, needs:audience->needs, summary, topics(name), prompts(regions, tags, is_active)';

/** Competitors' names by id, those of these predictions' answers among them. */
export async function namesFor(rows, brand, db) {
  const names = await competitorNames(db, brand.id);
  // A company the brand doesn't track has its name in the answers only.
  for (const { summary } of rows) {
    for (const [id, name] of Object.entries(summary.names)) if (!names.has(id)) names.set(id, name);
  }
  return names;
}

/** A prediction as the result lists have it. `shown` is its list's (shownRegions). */
export function resultRow(r, brand, names, shown) {
  const [rival] = rivalsOf(r.shares, brand.id);
  const [reason] = r.summary.why.reasons;
  return {
    id: r.id,
    // One prompt in one country. Two rows of a deleted prompt still belong together by its words.
    promptKey: unitId(r.prompt_id ?? r.prompt_text, r.region),
    promptId: r.prompt_id,
    text: r.prompt_text,
    topic: r.topics ? { id: r.topic_id, name: r.topics.name } : null,
    region: r.region ?? '',
    // The country's name, where there is another to tell it from.
    regions: shown(r.region, r.prompts?.regions),
    tags: r.prompts?.tags ?? [],
    platform: r.platform,
    stage: r.stage,
    share: r.shares[brand.id] ?? 0,
    low: r.range_low,
    high: r.range_high,
    rival: rival ? { name: names.get(rival[0]) ?? rival[0], share: rival[1] } : null,
    reason: reason ? worded(reason, r.needs) : null,
    page: pageOf(r.summary, r.needs),
    otherMoney: r.summary.otherMoney
      ? (r.needs.find((n) => n.kind === 'price')?.currency ?? null)
      : null,
  };
}

/** The brand's last finished runs, the latest first. */
export const lastRuns = async (brand, count, db) =>
  must(
    await db
      .from('simulation_runs')
      .select('id, from_day, to_day, finished_at, setup')
      .eq('brand_id', brand.id)
      .eq('status', 'done')
      .order('finished_at', { ascending: false })
      .range(0, count - 1),
    'runs',
  );

/** Every prediction of a run of the brand's. */
export async function runRows(brand, runId, columns, db) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const page = must(
      await db
        .from('simulation_predictions')
        .select(columns)
        .eq('brand_id', brand.id)
        .eq('run_id', runId)
        .order('id')
        .range(from, from + PAGE - 1),
      'predictions',
    );
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

/** What the run was asked for and has no result of: nothing was counted for it. */
async function withoutResult(brand, run, rows, db) {
  const had = new Set(rows.map((r) => unitId(r.prompt_id, r.region)));
  const asked = (run.setup?.prompts ?? []).filter((id) => !had.has(id)).map(readUnit);
  if (!asked.length) return [];
  const prompts = must(
    await db
      .from('prompts')
      .select('id, text, regions, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brand.id)
      .in('id', [...new Set(asked.map((a) => a.promptId))]),
    'prompts without a result',
  );
  const byId = new Map(prompts.map((p) => [p.id, p]));
  const shown = shownRegions([...rows, ...asked].map((r) => r.region ?? ''));
  return asked.flatMap(({ promptId, region }) => {
    const prompt = byId.get(promptId);
    return prompt ? [{ text: prompt.text, regions: shown(region, prompt.regions) }] : [];
  });
}

/**
 * The latest finished run: a row for each prompt in each country on each platform, with the
 * brand's share of the customers, its range, the strongest rival, the main
 * reason and the brand's own page; then the same by topic and by persona.
 * `run.before` is when the run before it finished, null for the first;
 * `run.empty` what it was asked for and found nothing to read of.
 *
 * @param {{ id: string }} brand
 */
export async function readResults(brand, { db = supabaseAdmin } = {}) {
  const [run, before] = await lastRuns(brand, 2, db);
  if (!run) return { run: null, rows: [], stages: [], topics: [], personas: [] };
  const rows = await runRows(brand, run.id, RESULT_COLUMNS, db);
  const [names, empty] = await Promise.all([
    namesFor(rows, brand, db),
    withoutResult(brand, run, rows, db),
  ]);
  const shown = shownRegions(rows.map((r) => r.region ?? ''));

  return {
    run: {
      id: run.id,
      fromDay: run.from_day,
      toDay: run.to_day,
      finishedAt: run.finished_at,
      customers: rows[0]?.customers ?? 0,
      before: before?.finished_at ?? null,
      empty,
    },
    rows: rows.map((r) => resultRow(r, brand, names, shown)),
    stages: stagesOf(rows, brand, names),
    topics: topicsOf(rows, brand, names),
    personas: personasOf(rows),
  };
}

const DETAIL_COLUMNS =
  'id, prompt_text, platform, stage, shares, outcomes, range_low, range_high, answers, audience, customers, engine_version, coefficients, seed, summary';

/**
 * The customers of a prediction as they decided, played again from what the
 * row keeps, which gives the same ones each time. Null for a row of older
 * rules, which can't be.
 */
function playAgain(row) {
  if (row.engine_version !== ENGINE_VERSION) return null;
  const { needs, personas } = row.audience;
  const answers = row.answers.map((a) => a.brands);
  const input = { answers, needs, personas, customers: row.customers, seed: Number(row.seed) };
  return simulate(input, row.coefficients);
}

function detailOf(row, brand, tracked, rivals, decisions) {
  const names = new Map([...namesIn(row.answers), ...tracked]);
  const answers = row.answers.map((a) => a.brands);
  const { needs } = row.audience;
  const shown = [
    [brand.id, row.shares[brand.id] ?? 0],
    ...rivalsOf(row.shares, brand.id).slice(0, rivals),
  ];
  return {
    id: row.id,
    text: row.prompt_text,
    platform: row.platform,
    stage: row.stage,
    customers: row.customers,
    share: row.shares[brand.id] ?? 0,
    low: row.range_low,
    high: row.range_high,
    outcomes: row.outcomes,
    answers: row.answers.length,
    needs: needs.map(({ id: needId, label, kind, currency, period }) => ({
      id: needId,
      label,
      kind: kind ?? null,
      currency: currency ?? null,
      period: period ?? null,
    })),
    brands: shown.map(([brandId, share]) => ({
      id: brandId,
      name: brandId === brand.id ? brand.name : (names.get(brandId) ?? brandId),
      own: brandId === brand.id,
      share,
      facts: factsOf(answers, brandId, needs),
    })),
    why: decisions && explain(decisions, row.stage, brand.id, row.coefficients),
  };
}

/**
 * One prediction in detail: whom the customers ended up with, why the others
 * aren't the brand's, what the answers say of each, the "what if" tries saved
 * for it, and each customer's path (people.js). Null when the brand has no
 * such prediction. A row of older rules comes without reasons or customers.
 *
 * @param {{ id: string, name: string }} brand
 */
export async function readPrediction(brand, id, { db = supabaseAdmin } = {}) {
  const row = must(
    await db
      .from('simulation_predictions')
      .select(DETAIL_COLUMNS)
      .eq('brand_id', brand.id)
      .eq('id', id)
      .maybeSingle(),
    'prediction',
  );
  if (!row) return null;
  const [tracked, tries] = await Promise.all([
    competitorNames(db, brand.id),
    readTries(brand.id, [id], { db }),
  ]);
  const decisions = playAgain(row);
  const names = new Map([...namesIn(row.answers), ...tracked, [brand.id, brand.name]]);
  return {
    ...detailOf(row, brand, tracked, RIVALS, decisions),
    page: pageOf(row.summary, row.audience.needs),
    tries: tries.get(id),
    people:
      decisions && peopleOf(row, brand.id, decisions, (brandId) => names.get(brandId) ?? brandId),
  };
}

/** Each customer of a prediction in words: who it is, what it did, and why not the brand. */
const customersOf = (row, brandId, decisions) =>
  decisions.map((decision) => {
    const kept = keptBrands(decision, row.stage, row.coefficients);
    return {
      persona: row.audience.personas.findIndex((p) => p.id === decision.customer.personaId),
      outcome: decision.outcome,
      brands: kept,
      reason: kept.includes(brandId) ? null : reasonOf(decision, brandId, row.coefficients),
    };
  });

/**
 * Part of a finished run for a download: DOWNLOAD_PAGE predictions from
 * `from`, each in detail with every brand, its customers one by one and its
 * tries. `next` is where the next part starts, null at the end. A run that
 * isn't the brand's has none.
 *
 * @param {{ id: string, name: string }} brand
 */
export async function readDownload(brand, runId, from = 0, { db = supabaseAdmin } = {}) {
  const rows = must(
    await db
      .from('simulation_predictions')
      .select(DETAIL_COLUMNS)
      .eq('brand_id', brand.id)
      .eq('run_id', runId)
      .order('id')
      .range(from, from + DOWNLOAD_PAGE - 1),
    'download',
  );
  const [tracked, tries] = await Promise.all([
    competitorNames(db, brand.id),
    readTries(
      brand.id,
      rows.map((r) => r.id),
      { db },
    ),
  ]);
  return {
    rows: rows.map((row) => {
      const decisions = playAgain(row);
      const { personas } = row.audience;
      const total = personas.reduce((sum, p) => sum + p.share, 0);
      return {
        ...detailOf(row, brand, tracked, Infinity, decisions),
        tries: tries.get(row.id),
        personas: personas.map((p) => ({
          name: p.name,
          description: p.description ?? '',
          share: (100 * p.share) / total,
        })),
        decisions: decisions && customersOf(row, brand.id, decisions),
      };
    }),
    next: rows.length === DOWNLOAD_PAGE ? from + DOWNLOAD_PAGE : null,
  };
}
