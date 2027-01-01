import supabaseAdmin from '../../../config/supabase.js';
import {
  CHOOSE_BEHAVIOURS,
  DEFAULT_CHOOSE,
  DEFAULT_INFORM,
  INFORM_BEHAVIOURS,
} from './behaviours.js';

/**
 * A brand's AI agent behaviours (simulation_agent_settings and
 * simulation_agent_behaviours, 00836): which are on, and its own ones. Own
 * ones are for a choice; a question has the ready-made four.
 *
 * The caller has checked that the person may work on the brand.
 */

/** Own behaviours of one brand. */
export const MOST_OWN = 10;

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: agent ${what} failed: ${error.message}`);
  return data;
};
const refusal = (code, status) =>
  Object.assign(new Error('This behaviour can’t be saved.'), { code, status });

const READY = {
  choose: new Set(CHOOSE_BEHAVIOURS.map((b) => b.id)),
  inform: new Set(INFORM_BEHAVIOURS.map((b) => b.id)),
};

const readOwn = async (db, brandId) =>
  must(
    await db
      .from('simulation_agent_behaviours')
      .select('id, name, priorities, decides, wish')
      .eq('brand_id', brandId)
      .order('created_at')
      .order('id'),
    'behaviours read',
  );

/** @returns {Promise<{ choose: string[], inform: string[], own: object[], most: number }>} */
export async function readBehaviours(brandId, { db = supabaseAdmin } = {}) {
  const [own, saved] = await Promise.all([
    readOwn(db, brandId),
    db
      .from('simulation_agent_settings')
      .select('choose_behaviours, inform_behaviours')
      .eq('brand_id', brandId)
      .maybeSingle()
      .then((res) => must(res, 'settings read')),
  ]);
  const ids = new Set(own.map((b) => b.id));
  // One deleted since is left out; with none left, the first ones are on again.
  const on = (list, kind, first) => {
    const there = (list ?? []).filter((id) => READY[kind].has(id) || ids.has(id));
    return there.length ? there : first;
  };
  return {
    choose: on(saved?.choose_behaviours, 'choose', DEFAULT_CHOOSE),
    inform: on(saved?.inform_behaviours, 'inform', DEFAULT_INFORM),
    own,
    most: MOST_OWN,
  };
}

/** Saves which are on. Refused with `invalid` for none, or one that isn't the brand's. */
export async function saveChosen(brandId, { choose, inform }, { db = supabaseAdmin } = {}) {
  const own = new Set((await readOwn(db, brandId)).map((b) => b.id));
  const lists = {
    choose_behaviours: [...new Set(choose)],
    inform_behaviours: [...new Set(inform)],
  };
  const good =
    lists.choose_behaviours.length &&
    lists.inform_behaviours.length &&
    lists.choose_behaviours.every((id) => READY.choose.has(id) || own.has(id)) &&
    lists.inform_behaviours.every((id) => READY.inform.has(id));
  if (!good) throw refusal('invalid', 400);
  must(
    await db
      .from('simulation_agent_settings')
      .upsert({ brand_id: brandId, ...lists }, { onConflict: 'brand_id' }),
    'settings saved',
  );
}

/** Adds an own one. Refused with `full` past the most a brand keeps. */
export async function addBehaviour(
  { brandId, userId },
  { name, priorities, decides, wish },
  { db = supabaseAdmin } = {},
) {
  if ((await readOwn(db, brandId)).length >= MOST_OWN) throw refusal('full', 409);
  return must(
    await db
      .from('simulation_agent_behaviours')
      .insert({
        brand_id: brandId,
        name,
        priorities: [...new Set(priorities)],
        decides,
        wish: wish || null,
        created_by: userId,
      })
      .select('id, name, priorities, decides, wish')
      .single(),
    'behaviour added',
  );
}

/** Takes an own one away: old results keep what it was. */
export async function deleteBehaviour(brandId, id, { db = supabaseAdmin } = {}) {
  must(
    await db.from('simulation_agent_behaviours').delete().eq('brand_id', brandId).eq('id', id),
    'behaviour deleted',
  );
}

/**
 * The behaviours that are on as a run keeps them, so that an old result stays
 * as it was: the rules' own fields, and an own one's name and wish.
 */
export async function behavioursOn(brandId, { db = supabaseAdmin } = {}) {
  const { choose, inform, own } = await readBehaviours(brandId, { db });
  const ready = (list) => (id) => {
    const found = list.find((b) => b.id === id);
    if (found) return found;
    const { name, priorities, decides, wish } = own.find((b) => b.id === id);
    return { id, name, priorities, decides, ...(wish && { wish: true, wishText: wish }) };
  };
  return {
    choose: choose.map(ready(CHOOSE_BEHAVIOURS)),
    inform: inform.map(ready(INFORM_BEHAVIOURS)),
  };
}
