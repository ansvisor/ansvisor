import { randomUUID } from 'node:crypto';
import supabaseAdmin from '../../../config/supabase.js';
import { loadTrackedCompetitors } from '../../competitor-aliases.js';
import { generationCostUsd } from '../../improve-cost.js';
import { logger } from '../../logger.js';
import { costSoFar, holdPrompts, keepCost, settlePrompts } from '../allowance.js';
import { hash } from '../engine.js';
import { readAccess } from '../access.js';
import { readModelId } from '../ask-model.js';
import { ReaderStop } from '../reader-stop.js';
import { chooseAgentReader, openReader } from '../reader.js';
import { takenOver } from '../taken-over.js';
import { forBrand } from '../turns.js';
import { RULES_VERSION } from './assumptions.js';
import { behavioursOn } from './behaviour-store.js';
import { TOGETHER, researchTasks } from './research.js';
import { asResearch, makeTries, sumUp } from './rules.js';
import { canSearch } from './searches.js';
import { AgentStop } from './stop.js';
import { MAX_TASK, MOST_TASKS, readOwnPrompts } from './tasks.js';

/**
 * A run of AI agents, from Start to its results (00836): each task is
 * researched once (research.js), and fixed rules make its 100 tries (rules.js).
 *
 * Its tasks are held on the same allowance as the customers' prompts
 * (allowance.js), and only those with a result stay counted. What was found is
 * kept, so an old result and a what-if need no new research. A task without a
 * result costs the workspace nothing but is paid for by us, so only so many
 * are made a day, and in 30 days.
 *
 * On the workspace's own AI key every model call goes on it, and a key that
 * fails or a limit that is reached stops the run. Searches never run on it.
 */

const BEAT_MS = 60_000;
/** A run silent for longer is over: its server stopped. */
const SILENT_MS = 10 * 60_000;
const LIVE = ['waiting', 'running'];
/** What runAgents takes of a run. */
export const AGENT_RUN_COLUMNS = 'id, brand_id, setup, attempt';
/** Tasks without a result a workspace may have in 24 hours. */
export const MOST_WITHOUT_RESULT = 50;
/** In 30 days it may have as many as its allowance, and at least these. */
const LEAST_A_MONTH = 10;
const MONTH_DAYS = 30;
/** Runs in one read: they travel in the address. */
const CHUNK = 50;
const DAY_MS = 24 * 60 * 60_000;
/** Days a page's reading is kept: it is used on its own day only. */
const KEEP_PAGES_DAYS = 2;
/** How far a task goes. The last step is only named, never made. */
export const GOALS = ['find', 'buy', 'book', 'offer'];

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: agent ${what} failed: ${error.message}`);
  return data;
};
const refusal = (code, status = 409) =>
  Object.assign(new Error('The AI agents can’t start.'), { code, status });

/**
 * The tasks as a run keeps them. Refused with `invalid` for none, too many, an
 * empty one, or a prompt that isn't an active one of the brand's own. A
 * question keeps no conditions.
 *
 * @param {{ id: string, language?: string | null, region?: string | null }} brand
 * @param {{ promptId?: string | null, kind: 'choose' | 'inform', text: string, goal?: string,
 *   budget?: number | null, days?: number | null, place?: string, country?: string }[]} tasks
 */
export async function checkTasks(brand, tasks, { db = supabaseAdmin } = {}) {
  const ids = [...new Set(tasks.map((t) => t.promptId).filter(Boolean))];
  const own = new Set(ids.length ? (await readOwnPrompts(db, brand.id, ids)).map((p) => p.id) : []);
  const kept = tasks.map(({ promptId, kind, text, goal, budget, days, place, country }) => ({
    promptId: promptId || null,
    kind,
    text: text.replace(/\s+/g, ' ').trim().slice(0, MAX_TASK),
    country: country ?? (brand.region ?? '').split(/[-~]/)[0],
    language: brand.language || 'en',
    ...(kind === 'choose' && {
      goal: goal ?? 'find',
      conditions: { budget: budget ?? null, days: days ?? null },
      place: place?.trim() ?? '',
    }),
  }));
  if (!kept.length || kept.length > MOST_TASKS || ids.some((id) => !own.has(id)))
    throw refusal('invalid', 400);
  if (kept.some((t) => !t.text)) throw refusal('invalid', 400);
  return kept;
}

/** Tasks without a result the workspace had in the last 24 hours. */
async function withoutResult(db, orgId, now) {
  const rows = must(
    await db
      .from('simulation_usage')
      .select('without_result')
      .eq('organization_id', orgId)
      .gte('used_at', new Date(now - DAY_MS).toISOString()),
    'tasks without a result read',
  );
  return rows.reduce((sum, r) => sum + (r.without_result ?? 0), 0);
}

/**
 * Until when nothing starts because too many tasks gave no result in the last
 * 30 days: when the oldest of them that matter are 30 days old. Null while
 * there is room. Only finished runs count: one that failed is no fault of the
 * workspace, and it counts towards the day's alone. Self-hosted has no such cap.
 *
 * @returns {Promise<string | null>}
 */
export async function pausedUntil(
  orgId,
  { db = supabaseAdmin, now = Date.now(), access = readAccess } = {},
) {
  const allowed = await access(orgId, { db });
  if (!allowed) return null;
  const most = Math.max(LEAST_A_MONTH, allowed.limit);
  const used = must(
    await db
      .from('simulation_usage')
      .select('run_id, used_at, without_result')
      .eq('organization_id', orgId)
      .gt('without_result', 0)
      .gte('used_at', new Date(now - MONTH_DAYS * DAY_MS).toISOString())
      .order('used_at', { ascending: false }),
    'tasks without a result read',
  );
  let count = 0;
  for (let i = 0; i < used.length; i += CHUNK) {
    const some = used.slice(i, i + CHUNK);
    const runs = must(
      await db
        .from('simulation_agent_runs')
        .select('id')
        .in(
          'id',
          some.map((u) => u.run_id),
        )
        .eq('status', 'done'),
      'finished runs read',
    );
    const done = new Set(runs.map((r) => r.id));
    for (const { run_id: id, used_at: at, without_result: without } of some) {
      if (!done.has(id)) continue;
      count += without;
      // The newest first: once this one is gone, fewer than `most` are left.
      if (count >= most)
        return new Date(new Date(at).getTime() + MONTH_DAYS * DAY_MS).toISOString();
    }
  }
  return null;
}

/**
 * Makes the brand's run, for runAgents, with the behaviours it has on. Refuses
 * with `invalid` (checkTasks), `search` where no search is set up, `no_model` without a model to read with, `running` while
 * one is under way, `daily_limit` and `monthly_limit` for too many tasks without a
 * result, `limit` for more tasks than the workspace has left, and as chooseAgentReader does for an own AI key.
 *
 * The caller has checked that the person may work on the brand.
 */
export async function startAgents(
  { orgId, brand, userId = null, tasks },
  {
    db = supabaseAdmin,
    now = Date.now(),
    hold = holdPrompts,
    settle = settlePrompts,
    choose = chooseAgentReader,
    searchable = canSearch,
    access = readAccess,
    modelOf = readModelId,
  } = {},
) {
  const kept = await checkTasks(brand, tasks, { db });
  if (!searchable()) throw refusal('search');
  must(
    await db
      .from('simulation_agent_runs')
      .update({ status: 'failed', error: 'stopped', finished_at: new Date(now).toISOString() })
      .eq('brand_id', brand.id)
      .in('status', LIVE)
      .lt('beat_at', new Date(now - SILENT_MS).toISOString()),
    'old run closed',
  );
  // Before anything is held: with the last ones held, a second start would say "limit".
  const live = must(
    await db.from('simulation_agent_runs').select('id').eq('brand_id', brand.id).in('status', LIVE),
    'live run read',
  );
  if (live.length) throw refusal('running');
  if ((await withoutResult(db, orgId, now)) + kept.length > MOST_WITHOUT_RESULT)
    throw refusal('daily_limit', 429);
  if (await pausedUntil(orgId, { db, now, access })) throw refusal('monthly_limit', 429);
  const [reader, behaviours] = await Promise.all([
    choose({ orgId }, { db }),
    behavioursOn(brand.id, { db }),
  ]);
  if (!reader && !modelOf()) throw refusal('no_model');
  const id = randomUUID();
  if (!(await hold({ orgId, brandId: brand.id, runId: id, prompts: kept.length })))
    throw refusal('limit', 403);
  const { data, error } = await db
    .from('simulation_agent_runs')
    .insert({
      id,
      brand_id: brand.id,
      setup: { tasks: kept, behaviours, ...(reader && { reader }) },
      rules_version: RULES_VERSION,
      tasks_total: kept.length,
      requested_by: userId,
      attempt: 0,
      beat_at: new Date(now).toISOString(),
    })
    .select(AGENT_RUN_COLUMNS)
    .single();
  if (error) await settle({ runId: id, prompts: 0 });
  if (error?.code === '23505') throw refusal('running');
  return must({ data, error }, 'run made');
}

/** The brand as the research takes it: found by its domains. */
async function readBrand(db, brandId) {
  const [brand, domains, competitors] = await Promise.all([
    db.from('brands').select('id, name, organization_id').eq('id', brandId).single(),
    db.from('brand_domains').select('domain').eq('brand_id', brandId),
    loadTrackedCompetitors(brandId),
  ]);
  const row = must(brand, 'brand read');
  return {
    orgId: row.organization_id,
    brand: {
      id: row.id,
      brandName: row.name,
      domains: must(domains, 'domains read').map((d) => d.domain),
    },
    competitors,
  };
}

/** What a page must say for the own behaviours that carry a wish. */
const wishesOf = (behaviours) =>
  behaviours.filter((b) => b.wishText).map(({ id, wishText }) => ({ id, text: wishText }));

/** A result row: what was found, and the sums of the tries made from it. */
function resultRow({ run, task, position, behaviours, found, reason, research }) {
  const seed = hash(`${task.country} ${task.text}`);
  const tries = found
    ? makeTries(asResearch({ task, candidates: research.candidates, behaviours, seed }))
    : [];
  return {
    run_id: run.id,
    brand_id: run.brand_id,
    position,
    prompt_id: task.promptId,
    kind: task.kind,
    task,
    found,
    reason,
    research,
    outcome: found ? sumUp(tries, research.candidates) : {},
    seed,
  };
}

/**
 * Runs what startAgents made, its model calls in the brand's turn (turns.js).
 * One whose server stopped is taken up again by another (resume.js), from the
 * first task without a result. Never rejects: how it ended is in its row.
 *
 * @returns {Promise<{ status: 'done' | 'failed', error?: string, results: number }>}
 */
export function runAgents(run, deps = {}) {
  const { db = supabaseAdmin } = deps;
  /** Only for the screens: nothing waits for it. */
  const onLine = async (inLine) => {
    const { error } = await db
      .from('simulation_agent_runs')
      .update({ in_line: inLine })
      .eq('id', run.id)
      .eq('attempt', run.attempt);
    if (error) logger.warn({ err: error, runId: run.id }, 'agent run in line not saved');
  };
  return forBrand({ brandId: run.brand_id, onLine }, () => runAll(run, deps));
}

async function runAll(
  run,
  {
    db = supabaseAdmin,
    settle = settlePrompts,
    readerOf = openReader,
    brandOf = readBrand,
    research = researchTasks,
    now = Date.now,
  } = {},
) {
  /** Saves how it stands; stops the run when it was taken for dead meanwhile. */
  const save = async (fields) => {
    const rows = must(
      await db
        .from('simulation_agent_runs')
        .update({ ...fields, beat_at: new Date(now()).toISOString() })
        .eq('id', run.id)
        .eq('attempt', run.attempt)
        .in('status', LIVE)
        .select('id'),
      'run saved',
    );
    if (!rows.length) throw new AgentStop('stopped');
  };
  const beat = setInterval(() => save({}).catch(() => {}), BEAT_MS);
  beat.unref?.();

  let costUsd = 0;
  let own = null;
  /** Tasks researched so far, and those of them with a result. */
  const count = { done: 0, found: 0 };
  try {
    await save({
      status: 'running',
      in_line: false,
      started_at: new Date(now()).toISOString(),
    });
    /** The places of the tasks that have their result from before a server stopped. */
    const had = new Set();
    if (run.attempt > 0) {
      costUsd = await costSoFar(run.id, { db });
      const before = must(
        await db
          .from('simulation_agent_results')
          .select('position, found, created_at')
          .eq('run_id', run.id),
        'results so far read',
      );
      for (const { position } of before) had.add(position);
      count.done = before.length;
      count.found = before.filter((r) => r.found).length;
    }
    const { orgId, brand, competitors } = await brandOf(db, run.brand_id);
    own = await readerOf(run, orgId, { db });
    const { behaviours } = run.setup;
    const tasks = run.setup.tasks
      .map((task, position) => ({ task, position }))
      .filter(({ position }) => !had.has(position));
    const wishes = wishesOf(behaviours.choose);
    for (let at = 0; at < tasks.length; at += TOGETHER) {
      const some = tasks.slice(at, at + TOGETHER);
      const found = await research(
        {
          brand,
          competitors,
          tasks: some.map(({ task: t }) => (t.kind === 'choose' ? { ...t, wishes } : t)),
        },
        {
          db,
          how: own.agent ?? {},
          onUsage: (usage, modelId) => {
            if (!own.agent) costUsd += generationCostUsd(modelId, usage) || 0;
          },
        },
      );
      // Not one search came back: that is the search, not the tasks.
      if (found.every((f) => f.research.searches.every((s) => s.results === null)))
        throw new AgentStop('search');
      // Still ours: not taken for dead meanwhile.
      await save({});
      must(
        await db.from('simulation_agent_results').insert(
          found.map((f, i) =>
            resultRow({
              run,
              ...some[i],
              behaviours: behaviours[some[i].task.kind],
              ...f,
            }),
          ),
        ),
        'results saved',
      );
      count.done += some.length;
      count.found += found.filter((f) => f.found).length;
      await save({ tasks_done: count.done });
      await own.save();
      await keepCost({ runId: run.id, costUsd }, { db });
    }
    await settle({
      runId: run.id,
      prompts: count.found,
      costUsd,
      own: own.used(),
      withoutResult: count.done - count.found,
    });
    await save({ status: 'done', finished_at: new Date(now()).toISOString() });
    return { status: 'done', results: count.found };
  } catch (err) {
    const known = err instanceof AgentStop || err instanceof ReaderStop;
    const code = known ? err.code : 'failed';
    if (code === 'stopped' && (await takenOver(db, 'simulation_agent_runs', run)))
      return { status: 'failed', error: code, results: 0 };
    if (!known) logger.error({ err, runId: run.id }, 'simulation agents failed');
    // None of it is shown, so none of it counts; what was researched does for the day.
    await settle({
      runId: run.id,
      prompts: 0,
      costUsd,
      own: own?.used() ?? null,
      withoutResult: count.done,
    });
    await save({
      status: 'failed',
      error: code,
      finished_at: new Date(now()).toISOString(),
    }).catch((e) => {
      if (!(e instanceof AgentStop)) logger.error({ err: e, runId: run.id }, 'run end not saved');
    });
    if (err instanceof ReaderStop) await own?.told(err);
    return { status: 'failed', error: code, results: 0 };
  } finally {
    clearInterval(beat);
    await forgetPages(db, run.brand_id, now());
  }
}

/** Takes away the brand's pages of days gone by. Never throws. */
async function forgetPages(db, brandId, now) {
  const day = new Date(now - KEEP_PAGES_DAYS * DAY_MS).toISOString().slice(0, 10);
  const { error } = await db
    .from('simulation_agent_pages')
    .delete()
    .eq('brand_id', brandId)
    .lt('day', day);
  if (error) logger.warn({ err: error, brandId }, 'simulation: old agent pages not forgotten');
}

/** How the brand's latest run stands; null before the first. */
export async function readAgentRun(brandId, { db = supabaseAdmin, now = Date.now() } = {}) {
  const [row] = must(
    await db
      .from('simulation_agent_runs')
      .select(
        'id, status, error, in_line, tasks_total, tasks_done, beat_at, created_at, finished_at',
      )
      .eq('brand_id', brandId)
      .order('created_at', { ascending: false })
      .range(0, 0),
    'run read',
  );
  if (!row) return null;
  const { beat_at: beatAt, ...run } = row;
  const silent = LIVE.includes(run.status) && Date.parse(beatAt) < now - SILENT_MS;
  return silent ? { ...run, status: 'failed', error: 'stopped' } : run;
}
