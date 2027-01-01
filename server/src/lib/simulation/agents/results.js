import supabaseAdmin from '../../../config/supabase.js';
import { currencyOfRegion } from '../../country-currencies.js';
import { RULES_VERSION } from './assumptions.js';
import {
  asResearch,
  effectsOf,
  exampleTry,
  makeTries,
  openChanges,
  overBudget,
  sumUp,
} from './rules.js';

/**
 * What the AI agents' finished runs came to, for the results screens (00836).
 * All of it is stored or worked out from what is stored: nothing is searched,
 * read or asked of a model again.
 *
 * The sums are the ones kept with a result. The tries themselves are made
 * again, which gives the same ones only under the rules they were made with: a
 * result of older rules has no example, no change to try and no what-if.
 */

/** Finished runs to choose from. */
export const MOST_RUNS = 20;

export const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: agent ${what} failed: ${error.message}`);
  return data;
};
export const refusal = (code, status) =>
  Object.assign(new Error('This result can’t be shown.'), { code, status });

/** The brand's tries in a result's sums: chosen, and for a question named in the answer. */
const countsOf = ({ chosen, names }, own) => ({
  chosen: chosen?.[own] ?? 0,
  named: names?.[own] ? names[own].recommended + names[own].named : null,
});

/** The one chosen most beside the own brand; null where nobody else was. */
function topRival({ chosen = {} }, candidates) {
  const [best] = candidates
    .filter((c) => !c.own && chosen[c.id] > 0)
    .sort((a, b) => chosen[b.id] - chosen[a.id]);
  return best ? { name: best.name, type: best.type, chosen: chosen[best.id] } : null;
}

/** A stored result as a row of a list: how the brand did, and who else was chosen most. */
export function taskRow({ id, prompt_id: promptId, kind, task, found, reason, research, outcome }) {
  const candidates = research.candidates ?? [];
  const own = candidates.find((c) => c.own)?.id;
  return {
    id,
    promptId,
    kind,
    text: task.text,
    found,
    reason,
    ...(found
      ? {
          tries: outcome.tries,
          ...countsOf(outcome, own),
          rival: topRival(outcome, candidates),
        }
      : { tries: 0, chosen: 0, named: null, rival: null }),
  };
}

/** A result as the rules take it; null for one without tries, or of older rules. */
export const replayOf = ({ found, task, research, seed }, run) =>
  found && run.rules_version === RULES_VERSION
    ? asResearch({
        task,
        candidates: research.candidates,
        behaviours: run.setup.behaviours[task.kind],
        seed,
      })
    : null;

/**
 * The tasks of one finished run with how the brand did in each, and the runs
 * there are: the latest, or the one asked for. Null before the first.
 *
 * @param {string} brandId
 * @param {{ runId?: string | null, db?: object }} [options]
 */
export async function readAgentResults(brandId, { runId = null, db = supabaseAdmin } = {}) {
  const runs = must(
    await db
      .from('simulation_agent_runs')
      .select('id, finished_at, tasks_total')
      .eq('brand_id', brandId)
      .eq('status', 'done')
      .order('created_at', { ascending: false })
      .range(0, MOST_RUNS - 1),
    'runs read',
  );
  const run = runId ? runs.find((r) => r.id === runId) : runs[0];
  if (!run) {
    if (runId) throw refusal('not_found', 404);
    return null;
  }
  const rows = must(
    await db
      .from('simulation_agent_results')
      .select('id, position, prompt_id, kind, task, found, reason, research, outcome')
      .eq('brand_id', brandId)
      .eq('run_id', run.id)
      .order('position'),
    'results read',
  );
  return {
    runs,
    run,
    tasks: rows.map(taskRow),
  };
}

/** A finished run's result of the brand's own, as the rules take it. 404 for any other. */
async function readOne(brandId, id, db) {
  const row = must(
    await db
      .from('simulation_agent_results')
      .select(
        'id, run_id, prompt_id, kind, task, found, reason, research, outcome, seed, simulation_agent_runs!inner(status, setup, rules_version, finished_at)',
      )
      .eq('id', id)
      .eq('brand_id', brandId)
      .eq('simulation_agent_runs.status', 'done')
      .maybeSingle(),
    'result read',
  );
  if (!row) throw refusal('not_found', 404);
  const { simulation_agent_runs: run, task, research } = row;
  return {
    row,
    run,
    behaviours: run.setup.behaviours[task.kind],
    candidates: research.candidates ?? [],
    replay: replayOf(row, run),
  };
}

/**
 * One task's result: whom the tries chose, where each company got to, what the
 * pages say, one try of each behaviour, and what the brand could change with
 * how much it alone would bring.
 */
export async function readAgentResult(brandId, id, { db = supabaseAdmin } = {}) {
  const { row, run, behaviours, candidates, replay } = await readOne(brandId, id, db);
  const { kind, task, found, reason, research, outcome } = row;
  const own = candidates.find((c) => c.own)?.id ?? null;
  const tries = replay && makeTries(replay);
  return {
    id,
    runId: row.run_id,
    promptId: row.prompt_id,
    finishedAt: run.finished_at,
    kind,
    task: {
      text: task.text,
      goal: task.goal ?? null,
      budget: task.conditions?.budget ?? null,
      days: task.conditions?.days ?? null,
      place: task.place || null,
      country: task.country || null,
      currency: currencyOfRegion(task.country) ?? null,
    },
    found,
    reason,
    queries: (research.searches ?? []).map((s) => s.query),
    companies: candidates.map(({ id: cid, own: mine, name, type, url, places, facts, state }) => ({
      id: cid,
      own: Boolean(mine),
      name,
      type,
      url: url ?? null,
      // In a result at all; a page that couldn't be opened says why.
      seen: places.length > 0,
      state: state ?? null,
      facts,
    })),
    own,
    behaviours: behaviours.map(({ id: bid, name, priorities, decides, wishText }) => ({
      id: bid,
      name: name ?? null,
      priorities,
      decides,
      wish: wishText ?? null,
    })),
    outcome: found ? outcome : null,
    examples:
      tries && Object.fromEntries(behaviours.map((b) => [b.id, exampleTry(tries, b.id, own)])),
    changes: replay && effectsOf(replay),
    // Apart from the changes: it can be tried, and is never suggested.
    overBudget: replay && overBudget(replay),
  };
}

/**
 * The same tries with these changes made on the brand's side, beside how they
 * are now. Only what wasn't found there can be changed, and a price over the
 * budget be tried at it ('budget'); the rest is left out.
 * 409 `older` for a result of older rules.
 *
 * @param {string[]} changes
 */
export async function whatIfAgents(brandId, id, changes, { db = supabaseAdmin } = {}) {
  const { candidates, replay } = await readOne(brandId, id, db);
  if (!replay) throw refusal('older', 409);
  const own = candidates.find((c) => c.own)?.id;
  const open = new Set([...openChanges(replay), ...(overBudget(replay) ? ['budget'] : [])]);
  const made = [...new Set(changes)].filter((c) => open.has(c));
  const after = (list) => {
    const sums = sumUp(makeTries(replay, { changes: list }), candidates);
    return { ...countsOf(sums, own), sums: sums.chosen, nobody: sums.nobody };
  };
  return { on: made, before: after([]), after: after(made) };
}
