import supabaseAdmin from '../../../config/supabase.js';
import { selectInChunks } from '../../chunked-in.js';
import { MOST_RUNS, must, refusal, replayOf, taskRow } from './results.js';
import { effectName, effectsOf, makeTries, openChanges, sumUp } from './rules.js';

/**
 * What the AI agents' runs came to for one page of the site: every prompt that
 * has it as its target page, each by its latest result. All of it is worked
 * out from what is stored, as in results.js.
 */

/** With a single prompt the task's own result says it all. */
const LEAST_PROMPTS = 2;
const MOST_PAGES = 20;
const MOST_CHANGES = 5;
/** Results read at once: what was found on the pages comes with each. */
const READ_AT_ONCE = 25;

/** One page however its address is written; null for what is no address. */
function pageKey(url) {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname.replace(/^www\./, '')}${pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return null;
  }
}

/** The target pages of these prompts: by page, its address and its prompts. */
async function pagesOfPrompts(promptIds, db) {
  const rows = must(
    await selectInChunks(promptIds.filter(Boolean), (ids) =>
      db
        .from('prompt_target_urls')
        .select('prompt_id, url')
        .in('prompt_id', ids)
        .order('created_at'),
    ),
    'target pages read',
  );
  const pages = new Map();
  for (const { prompt_id: promptId, url } of rows) {
    const key = pageKey(url);
    if (!key) continue;
    if (!pages.has(key)) pages.set(key, { url, prompts: new Set() });
    pages.get(key).prompts.add(promptId);
  }
  return pages;
}

/**
 * The pages a run's tasks were for, the one of most tasks first.
 *
 * @param {{ promptId: string | null }[]} tasks
 * @returns {Promise<{ url: string, tasks: number }[]>}
 */
export async function pagesOfTasks(tasks, { db = supabaseAdmin } = {}) {
  const pages = await pagesOfPrompts(
    tasks.map((t) => t.promptId),
    db,
  );
  return [...pages.values()]
    .map(({ url, prompts }) => ({ url, tasks: prompts.size }))
    .filter((page) => page.tasks >= LEAST_PROMPTS)
    .sort((a, b) => b.tasks - a.tasks)
    .slice(0, MOST_PAGES);
}

const mean = (numbers) =>
  numbers.length ? Math.round(numbers.reduce((sum, n) => sum + n, 0) / numbers.length) : null;

/** The one that beat the brand in most tasks. */
function topWinner(tasks) {
  const wins = {};
  for (const { rival, chosen } of tasks) {
    if (rival && rival.chosen > chosen) wins[rival.name] = (wins[rival.name] ?? 0) + 1;
  }
  const [best] = Object.entries(wins).sort((a, b) => b[1] - a[1]);
  return best ? { name: best[0], tasks: best[1] } : null;
}

/** Changes that aren't a fact a page could say. */
const NO_FACT = ['found', 'open', 'name'];

/**
 * The same change of several tasks as one, the most effect over all of them
 * first. `missing`: the facts a page doesn't say that bring no task anything.
 */
function togetherOf(read, page) {
  const groups = new Map();
  const lacks = new Map();
  for (const { task, own, changes, queries } of read) {
    for (const { change, more, together } of changes) {
      const best = Math.max(more, together);
      if (best <= 0 && NO_FACT.includes(change)) continue;
      const what = {
        change,
        // Only what its words depend on.
        kind: change === 'fits' ? task.kind : null,
        book: change === 'speed' && task.goal === 'book',
        place: change === 'place' ? task.place : null,
        state: change === 'open' ? (own?.state ?? null) : null,
        // To be found a page is written or changed: which one is open.
        url: change === 'found' ? null : (own?.url ?? null),
      };
      const key = JSON.stringify(what);
      if (best <= 0) {
        if (!lacks.has(key)) lacks.set(key, { ...what, query: null, promptIds: [] });
        lacks.get(key).promptIds.push(task.promptId);
        continue;
      }
      const group = groups.get(key) ?? { ...what, sum: 0, best: 0, query: null, promptIds: [] };
      group.sum += best;
      if (best > group.best) {
        group.best = best;
        group.query = change === 'found' ? (queries[0] ?? task.text) : null;
      }
      group.promptIds.push(task.promptId);
      groups.set(key, group);
    }
  }
  const told = (group) => ({
    ...group,
    tasks: group.promptIds.length,
    elsewhere: group.url !== null && pageKey(group.url) !== pageKey(page),
  });
  return {
    changes: [...groups.values()]
      .sort((a, b) => b.sum - a.sum)
      .slice(0, MOST_CHANGES)
      .map(({ sum, best: _best, ...group }) => ({
        ...told(group),
        effect: effectName(sum / read.length),
      })),
    missing: [...lacks]
      .filter(([key]) => !groups.has(key))
      .map(([, group]) => told(group))
      .sort((a, b) => b.tasks - a.tasks)
      .slice(0, MOST_CHANGES),
  };
}

/**
 * One page's result over the latest finished runs. 404 for a page none of
 * their tasks was for.
 *
 * `average` is of the tasks that end in a choice: a question chooses nobody.
 * `rise` is that average now and with every suggested change made; null where
 * a result is of older rules, as its tries can't be made again.
 */
export async function readAgentPage(brandId, url, { db = supabaseAdmin } = {}) {
  const runs = must(
    await db
      .from('simulation_agent_runs')
      .select('id')
      .eq('brand_id', brandId)
      .eq('status', 'done')
      .order('created_at', { ascending: false })
      .range(0, MOST_RUNS - 1),
    'runs read',
  );
  const order = new Map(runs.map((r, i) => [r.id, i]));
  const all = must(
    await db
      .from('simulation_agent_results')
      .select('id, run_id, prompt_id')
      .eq('brand_id', brandId)
      .in('run_id', [...order.keys()]),
    'results read',
  ).filter((r) => r.prompt_id);
  const pages = await pagesOfPrompts(
    all.map((r) => r.prompt_id),
    db,
  );
  const page = pages.get(pageKey(url));
  if (!page) throw refusal('not_found', 404);

  const latest = new Map();
  for (const row of all.sort((a, b) => order.get(a.run_id) - order.get(b.run_id))) {
    if (page.prompts.has(row.prompt_id) && !latest.has(row.prompt_id))
      latest.set(row.prompt_id, row.id);
  }
  const rows = must(
    await selectInChunks(
      [...latest.values()],
      (ids) =>
        db
          .from('simulation_agent_results')
          .select(
            'id, run_id, prompt_id, kind, task, found, reason, research, outcome, seed, simulation_agent_runs!inner(setup, rules_version)',
          )
          .eq('brand_id', brandId)
          .in('id', ids),
      READ_AT_ONCE,
    ),
    'results read',
  );

  const read = [];
  for (const row of rows) {
    const candidates = row.research.candidates ?? [];
    const own = candidates.find((c) => c.own);
    const replay = replayOf(row, row.simulation_agent_runs);
    const after = replay
      ? (sumUp(makeTries(replay, { changes: openChanges(replay) }), candidates).chosen[own?.id] ??
        0)
      : null;
    read.push({
      task: { ...taskRow(row), runId: row.run_id, goal: row.task.goal, place: row.task.place },
      own,
      after,
      changes: replay ? effectsOf(replay) : [],
      queries: (row.research.searches ?? []).map((s) => s.query),
    });
    // A page can have a hundred prompts: others' requests go between them.
    await new Promise((next) => setTimeout(next, 0));
  }
  const found = read.filter((r) => r.task.found);
  const buying = found.filter((r) => r.task.kind === 'choose');
  const average = mean(buying.map((r) => r.task.chosen));
  return {
    url: page.url,
    tasks: read.map(({ task: { goal: _goal, place: _place, ...task } }) => task),
    buying: buying.length,
    average,
    winner: topWinner(buying.map((r) => r.task)),
    rise:
      buying.length && buying.every((r) => r.after !== null)
        ? { from: average, to: Math.max(average, mean(buying.map((r) => r.after))) }
        : null,
    ...togetherOf(found, page.url),
  };
}
