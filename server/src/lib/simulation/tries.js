import supabaseAdmin from '../../config/supabase.js';
import { readWhatIf } from './what-if.js';

/**
 * The "what if" tries a person saved (simulation_tries, 00817). The browser
 * says only what was changed: the result is worked out here again, so what is
 * kept is what the rules gave.
 *
 * The caller has checked that the person may see the brand, and to write,
 * that they may work on it.
 */

/** Tries kept for one prediction. */
export const TRIES_MAX = 20;
const COLUMNS = 'id, prediction_id, changes, price, choice_key, result, created_at';
const DUPLICATE = '23505';

const refusal = (code, status) =>
  Object.assign(new Error('This try can’t be saved.'), { code, status });

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

const toScreen = (row) => ({
  id: row.id,
  on: row.changes,
  price: row.price === null ? null : Number(row.price),
  after: row.result,
});

const rowsOf = async (db, brandId, predictionIds) =>
  must(
    await db
      .from('simulation_tries')
      .select(COLUMNS)
      .eq('brand_id', brandId)
      .in('prediction_id', predictionIds)
      .order('created_at'),
    'tries read',
  );

/** The tries of some predictions, by prediction id, the oldest first. */
export async function readTries(brandId, predictionIds, { db = supabaseAdmin } = {}) {
  const tries = new Map(predictionIds.map((id) => [id, []]));
  if (!predictionIds.length) return tries;
  for (const row of await rowsOf(db, brandId, predictionIds))
    tries.get(row.prediction_id)?.push(toScreen(row));
  return tries;
}

/**
 * Keeps one try, or gives back the one kept before with the same changes. 404
 * for a prediction that isn't the brand's, 400 `invalid` where nothing on
 * offer is changed, 409 `full` past TRIES_MAX.
 */
export async function saveTry(brand, predictionId, choice, { userId, db = supabaseAdmin }) {
  const found = await readWhatIf(brand, predictionId, choice, { db });
  if (!found) throw refusal('not_found', 404);
  if (!found.after) throw refusal('invalid', 400);
  const changes = found.options.filter((o) => o.on).map((o) => o.id);
  const price = found.priceEffect === null ? null : choice.price;
  const key = JSON.stringify([changes, price]);

  const same = (rows) => rows.find((r) => r.choice_key === key);
  const kept = await rowsOf(db, brand.id, [predictionId]);
  if (same(kept)) return toScreen(same(kept));
  if (kept.length >= TRIES_MAX) throw refusal('full', 409);
  const added = await db
    .from('simulation_tries')
    .insert({
      brand_id: brand.id,
      prediction_id: predictionId,
      changes,
      price,
      choice_key: key,
      result: found.after,
      created_by: userId,
    })
    .select(COLUMNS)
    .single();
  // Pressed twice: the other one kept it.
  if (added.error?.code === DUPLICATE)
    return toScreen(same(await rowsOf(db, brand.id, [predictionId])));
  return toScreen(must(added, 'try saved'));
}

/** Takes one try away. 404 for one that isn't the brand's. */
export async function deleteTry(brandId, id, { db = supabaseAdmin } = {}) {
  const gone = must(
    await db.from('simulation_tries').delete().eq('brand_id', brandId).eq('id', id).select('id'),
    'try deleted',
  );
  if (!gone.length) throw refusal('not_found', 404);
}
