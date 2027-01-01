import supabaseAdmin from '../../config/supabase.js';
import { changed, isAmount, optionsOf } from './changes.js';
import { ENGINE_VERSION, brandShares, outcomeShares, shareRange, simulate } from './engine.js';

/**
 * "What if the answers said this?": the customers of a finished prediction
 * read the same answers again with something changed about the brand, and
 * decide anew by the rules and the coefficients the prediction was worked out
 * with. So the difference comes from the change alone. No model is asked and
 * nothing is kept. The coefficients stay here.
 *
 * The caller has checked that the person may see the brand.
 */

/**
 * @param {{ id: string }} brand
 * @param {string} id - the prediction's
 * @param {{ on?: string[], price?: number | null }} [choice] - the options
 *   made, by id, and the price the answers would give. One that isn't on offer is left out.
 * @returns {Promise<object | null>} null when the brand has no such prediction
 *   or it is of older rules. An option's `effect` is how many more customers
 *   end up with the brand by it, next to the others chosen. `pair` is the two
 *   options with the highest share together; null where no two win anyone.
 */
export async function readWhatIf(
  brand,
  id,
  { on = [], price = null } = {},
  { db = supabaseAdmin } = {},
) {
  const { data: row, error } = await db
    .from('simulation_predictions')
    .select(
      'stage, shares, range_low, range_high, outcomes, answers, audience, customers, engine_version, coefficients, seed',
    )
    .eq('brand_id', brand.id)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`simulation: prediction not read: ${error.message}`);
  if (!row || row.engine_version !== ENGINE_VERSION) return null;

  const { stage, customers, coefficients: k } = row;
  const { needs, personas } = row.audience;
  const answers = row.answers.map((a) => a.brands);
  const options = optionsOf(answers, brand.id, needs);
  const chosen = options.filter((o) => on.includes(o.id));
  const amount = needs.some(isAmount) ? price : null;

  const play = (made, at) => {
    const input = {
      answers: changed(answers, brand.id, made, at),
      needs,
      personas,
      customers,
      seed: Number(row.seed),
    };
    const decisions = simulate(input, k);
    return { input, decisions, share: brandShares(decisions, stage, k)[brand.id] ?? 0 };
  };
  const people = (share) => Math.round((share * customers) / 100);
  const now = play(chosen, amount);
  const effect = (withIt, without) => people(withIt.share) - people(without.share);

  let after = null;
  if (chosen.length || amount) {
    const range = shareRange(now.input, stage, brand.id, k);
    after = {
      share: now.share,
      low: range?.low ?? null,
      high: range?.high ?? null,
      outcomes: outcomeShares(now.decisions),
    };
  }
  // The two changes that win the most together, whatever is chosen now.
  let pair = null;
  options.forEach((one, i) =>
    options.slice(i + 1).forEach((other) => {
      const { share } = play([one, other], null);
      if (share > (pair?.share ?? 0)) pair = { on: [one.id, other.id], share };
    }),
  );
  if (pair && people(pair.share) <= people(row.shares[brand.id] ?? 0)) pair = null;

  return {
    before: {
      share: row.shares[brand.id] ?? 0,
      low: row.range_low,
      high: row.range_high,
      outcomes: row.outcomes,
    },
    after,
    options: options.map((option) => {
      const isOn = chosen.includes(option);
      const other = play(isOn ? chosen.filter((o) => o !== option) : [...chosen, option], amount);
      return { id: option.id, on: isOn, effect: isOn ? effect(now, other) : effect(other, now) };
    }),
    pair,
    priceEffect: amount ? effect(now, play(chosen, null)) : null,
  };
}
