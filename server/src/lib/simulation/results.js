import supabaseAdmin from '../../config/supabase.js';
import { ENGINE_VERSION, simulate } from './engine.js';
import { explain, factsOf } from './explain.js';

/**
 * A finished run's results as the screens show them (simulation_predictions,
 * 00813). Always limited to the brand; the coefficients a prediction was
 * worked out with are used here and never sent.
 *
 * The caller has checked that the person may see the brand.
 */

/** Rows whose answers are read at once, only for a name: each is large. */
const NAMES_AT_ONCE = 25;
const PAGE = 1000;
/** Brands shown for one prediction, the own brand on top of them. */
const RIVALS = 6;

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

/**
 * The latest finished run: a row for each prompt on each platform, with the
 * brand's share of the customers, its range, and the strongest rival.
 *
 * @param {{ id: string }} brand
 */
export async function readResults(brand, { db = supabaseAdmin } = {}) {
  const run = must(
    await db
      .from('simulation_runs')
      .select('id, from_day, to_day, finished_at')
      .eq('brand_id', brand.id)
      .eq('status', 'done')
      .order('finished_at', { ascending: false })
      .range(0, 0)
      .maybeSingle(),
    'run',
  );
  if (!run) return { run: null, rows: [] };

  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const page = must(
      await db
        .from('simulation_predictions')
        .select(
          'id, prompt_id, prompt_text, topic_id, platform, stage, shares, range_low, range_high, customers, topics(name)',
        )
        .eq('brand_id', brand.id)
        .eq('run_id', run.id)
        .order('id')
        .range(from, from + PAGE - 1),
      'predictions',
    );
    rows.push(...page);
    if (page.length < PAGE) break;
  }

  const names = await competitorNames(db, brand.id);
  const top = new Map(rows.map((r) => [r.id, rivalsOf(r.shares, brand.id)[0]]));
  // A company the brand doesn't track has its name in the answers only.
  const unnamed = rows.filter((r) => top.get(r.id) && !names.has(top.get(r.id)[0]));
  for (let i = 0; i < unnamed.length; i += NAMES_AT_ONCE) {
    const ids = unnamed.slice(i, i + NAMES_AT_ONCE).map((r) => r.id);
    const read = must(
      await db
        .from('simulation_predictions')
        .select('id, answers')
        .eq('brand_id', brand.id)
        .in('id', ids),
      'names',
    );
    for (const { answers } of read) {
      for (const [id, name] of namesIn(answers)) if (!names.has(id)) names.set(id, name);
    }
  }

  return {
    run: {
      id: run.id,
      fromDay: run.from_day,
      toDay: run.to_day,
      finishedAt: run.finished_at,
      customers: rows[0]?.customers ?? 0,
    },
    rows: rows.map((r) => {
      const rival = top.get(r.id);
      return {
        id: r.id,
        // Two rows of a deleted prompt still belong together by its words.
        promptKey: r.prompt_id ?? r.prompt_text,
        text: r.prompt_text,
        topic: r.topics ? { id: r.topic_id, name: r.topics.name } : null,
        platform: r.platform,
        stage: r.stage,
        share: r.shares[brand.id] ?? 0,
        low: r.range_low,
        high: r.range_high,
        rival: rival ? { name: names.get(rival[0]) ?? rival[0], share: rival[1] } : null,
      };
    }),
  };
}

/**
 * One prediction in detail: whom the customers ended up with, why the others
 * aren't the brand's, and what the answers say of each. Null when the brand
 * has no such prediction.
 *
 * The customers are played again from what the row keeps, which gives the same
 * ones each time. A row of older rules can't be: it comes without reasons.
 *
 * @param {{ id: string, name: string }} brand
 */
export async function readPrediction(brand, id, { db = supabaseAdmin } = {}) {
  const row = must(
    await db
      .from('simulation_predictions')
      .select(
        'id, prompt_text, platform, stage, shares, outcomes, range_low, range_high, answers, audience, customers, engine_version, coefficients, seed',
      )
      .eq('brand_id', brand.id)
      .eq('id', id)
      .maybeSingle(),
    'prediction',
  );
  if (!row) return null;

  const names = new Map([...namesIn(row.answers), ...(await competitorNames(db, brand.id))]);
  const answers = row.answers.map((a) => a.brands);
  const { needs } = row.audience;
  const shown = [
    [brand.id, row.shares[brand.id] ?? 0],
    ...rivalsOf(row.shares, brand.id).slice(0, RIVALS),
  ];
  let why = null;
  if (row.engine_version === ENGINE_VERSION) {
    const { personas } = row.audience;
    const { customers, coefficients, stage } = row;
    const input = { answers, needs, personas, customers, seed: Number(row.seed) };
    why = explain(simulate(input, coefficients), stage, brand.id, coefficients);
  }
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
    why,
  };
}
