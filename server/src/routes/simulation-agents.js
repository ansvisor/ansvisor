import { Router } from 'express';
import { z } from 'zod';
import { PRIORITIES } from '../lib/simulation/agents/behaviours.js';
import {
  addBehaviour,
  deleteBehaviour,
  saveChosen,
} from '../lib/simulation/agents/behaviour-store.js';
import { pagesOfTasks, readAgentPage } from '../lib/simulation/agents/page-results.js';
import {
  readAgentResult,
  readAgentResults,
  whatIfAgents,
} from '../lib/simulation/agents/results.js';
import {
  GOALS,
  pausedUntil,
  readAgentRun,
  runAgents,
  startAgents,
} from '../lib/simulation/agents/run.js';
import { readAgentSetup } from '../lib/simulation/agents/setup.js';
import { MAX_TASK, MOST_TASKS, guessKind, wordTasks } from '../lib/simulation/agents/tasks.js';
import { readAllowance } from '../lib/simulation/allowance.js';
import { simulationAgentsEnabled } from '../lib/simulation/flag.js';
import { changeBrand, fail, openBrand, rowId, seeBrand } from '../lib/simulation/gate.js';

/**
 * Customer simulation's AI agents, in development: not found unless the
 * server's SIMULATION_ENABLED and SIMULATION_AGENTS_ENABLED are both on.
 *
 *   - GET /api/simulation-agents/:brandId/setup: what the set-up screen shows,
 *     with the tasks the workspace has left this month, and until when nothing starts
 *     after too many without a result. Stored data only, no model;
 *   - GET /api/simulation-agents/:brandId/kind?text=: what a task written by hand looks
 *     like, by its words alone;
 *   - POST /api/simulation-agents/:brandId/tasks { prompts }: these tracked prompts
 *     worded as tasks. In their own words where that fails: it never stops the set-up;
 *   - PUT /api/simulation-agents/:brandId/behaviours { choose, inform }: which are on;
 *   - POST /api/simulation-agents/:brandId/behaviours { name, priorities, decides, wish }:
 *     adds an own one. 409 `full` past the most a brand keeps;
 *   - DELETE /api/simulation-agents/:brandId/behaviours/:id: takes an own one away;
 *   - POST /api/simulation-agents/:brandId/runs { tasks }: starts a run in the
 *     background (202 { runId }). 409 `running` while one is under way, 403 `limit`
 *     for more tasks than are left, 429 `daily_limit` after too many without a
 *     result, 409 `search` where no search is set up, 409 `own_key` and 403
 *     `spending_limit` on the workspace's own AI key;
 *   - GET /api/simulation-agents/:brandId/run: how the latest run stands, or null;
 *   - GET /api/simulation-agents/:brandId/results?run=: the tasks of the latest
 *     finished run, or of the one asked for, and the runs there are; null before the first. `pages`:
 *     the pages those tasks' prompts have as their target, where two or more share one;
 *   - GET /api/simulation-agents/:brandId/page?url=: one such page, over the latest
 *     result of each of its prompts. 404 for a page no result is for;
 *   - GET /api/simulation-agents/:brandId/results/:id: one task's result;
 *   - GET /api/simulation-agents/:brandId/results/:id/what-if?on=: its tries again with
 *     these changes (comma-separated) made on the brand's side, 'budget' for
 *     a price over the budget. Writes and uses nothing.
 *     409 `older` for a result made by older rules.
 *
 * The gates are the customers' (simulations.js, lib/simulation/gate.js).
 */

const router = Router();

const tasksBody = z.object({ prompts: z.array(z.guid()).min(1).max(MOST_TASKS) });

const chosen = z.array(z.string().min(1).max(60)).min(1).max(30);
const chosenBody = z.object({ choose: chosen, inform: chosen });

const behaviourBody = z.object({
  name: z.string().trim().min(1).max(60),
  priorities: z.array(z.enum(PRIORITIES)).min(1).max(3),
  decides: z.enum(['first', 'compare', 'strict']),
  wish: z.string().trim().max(200).default(''),
});

const runBody = z.object({
  tasks: z
    .array(
      z.object({
        promptId: z.guid().nullable().default(null),
        kind: z.enum(['choose', 'inform']),
        text: z.string().trim().min(1).max(MAX_TASK),
        goal: z.enum(GOALS).optional(),
        budget: z.number().positive().max(1e9).nullable().optional(),
        days: z.number().int().min(0).max(365).nullable().optional(),
        place: z.string().trim().max(80).optional(),
        country: z
          .string()
          .regex(/^([A-Z]{2})?$/)
          .optional(),
      }),
    )
    .min(1)
    .max(MOST_TASKS),
});

const invalid = (res) => res.status(400).json({ error: 'Invalid request', code: 'invalid' });

router.use((req, res, next) =>
  simulationAgentsEnabled()
    ? next()
    : res.status(404).json({ error: 'Not available', code: 'off' }),
);

router.get('/:brandId/setup', async (req, res) => {
  try {
    const brand = await openBrand(req);
    const [screen, allowance, paused] = await Promise.all([
      readAgentSetup(brand),
      readAllowance(req.orgId),
      pausedUntil(req.orgId),
    ]);
    return res.json({ ...screen, allowance, pausedUntil: paused });
  } catch (error) {
    return fail(req, res, error, 'simulation agents setup read error');
  }
});

router.get('/:brandId/kind', async (req, res) => {
  try {
    const text = z.string().trim().min(1).max(MAX_TASK).safeParse(req.query.text);
    if (!text.success) return invalid(res);
    const brand = await openBrand(req);
    return res.json({ kind: guessKind({ text: text.data }, brand.language) });
  } catch (error) {
    return fail(req, res, error, 'simulation agents kind read error');
  }
});

router.post('/:brandId/tasks', async (req, res) => {
  try {
    const parsed = tasksBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    const brand = await changeBrand(req);
    return res.json({ tasks: await wordTasks({ orgId: req.orgId, brand }, parsed.data.prompts) });
  } catch (error) {
    return fail(req, res, error, 'simulation agents tasks error');
  }
});

router.put('/:brandId/behaviours', async (req, res) => {
  try {
    const parsed = chosenBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    const brand = await changeBrand(req);
    await saveChosen(brand.id, parsed.data);
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation agents behaviours save error');
  }
});

router.post('/:brandId/behaviours', async (req, res) => {
  try {
    const parsed = behaviourBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    const brand = await changeBrand(req);
    const added = await addBehaviour({ brandId: brand.id, userId: req.user.id }, parsed.data);
    return res.status(201).json(added);
  } catch (error) {
    return fail(req, res, error, 'simulation agents behaviour add error');
  }
});

router.delete('/:brandId/behaviours/:id', async (req, res) => {
  try {
    const brand = await changeBrand(req);
    await deleteBehaviour(brand.id, rowId(req));
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation agents behaviour delete error');
  }
});

router.post('/:brandId/runs', async (req, res) => {
  try {
    const parsed = runBody.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res);
    const brand = await changeBrand(req);
    const run = await startAgents({
      orgId: req.orgId,
      brand,
      userId: req.user.id,
      tasks: parsed.data.tasks,
    });
    runAgents(run).catch((err) => req.log.error({ err }, 'simulation agents run error'));
    return res.status(202).json({ runId: run.id });
  } catch (error) {
    return fail(req, res, error, 'simulation agents start error');
  }
});

router.get('/:brandId/run', async (req, res) => {
  try {
    const { brand } = await seeBrand(req);
    return res.json({ run: await readAgentRun(brand.id) });
  } catch (error) {
    return fail(req, res, error, 'simulation agents run read error');
  }
});

router.get('/:brandId/results', async (req, res) => {
  try {
    const run = z.guid().optional().safeParse(req.query.run);
    if (!run.success) return invalid(res);
    const { brand } = await seeBrand(req);
    const results = await readAgentResults(brand.id, { runId: run.data });
    return res.json({
      results: results && { ...results, pages: await pagesOfTasks(results.tasks) },
    });
  } catch (error) {
    return fail(req, res, error, 'simulation agents results read error');
  }
});

router.get('/:brandId/page', async (req, res) => {
  try {
    const url = z.string().url().max(2048).safeParse(req.query.url);
    if (!url.success) return invalid(res);
    const { brand } = await seeBrand(req);
    return res.json(await readAgentPage(brand.id, url.data));
  } catch (error) {
    return fail(req, res, error, 'simulation agents page read error');
  }
});

router.get('/:brandId/results/:id', async (req, res) => {
  try {
    const { brand } = await seeBrand(req);
    return res.json(await readAgentResult(brand.id, rowId(req)));
  } catch (error) {
    return fail(req, res, error, 'simulation agents result read error');
  }
});

router.get('/:brandId/results/:id/what-if', async (req, res) => {
  try {
    const on = z.string().max(300).default('').safeParse(req.query.on);
    if (!on.success) return invalid(res);
    const { brand } = await seeBrand(req);
    return res.json(await whatIfAgents(brand.id, rowId(req), on.data.split(',').filter(Boolean)));
  } catch (error) {
    return fail(req, res, error, 'simulation agents what-if error');
  }
});

export default router;
