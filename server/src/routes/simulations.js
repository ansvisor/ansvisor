import { Router } from 'express';
import { z } from 'zod';
import { readAllowance } from '../lib/simulation/allowance.js';
import { simulationEnabled } from '../lib/simulation/flag.js';
import { changeBrand, fail, openBrand, rowId, seeBrand } from '../lib/simulation/gate.js';
import {
  HISTORY_MOST,
  HISTORY_PAGE,
  readHistory,
  readTriedPrompts,
} from '../lib/simulation/history.js';
import { JOURNEY_MOST, readJourney } from '../lib/simulation/journey.js';
import {
  MAX_PERSONAS,
  forgetCustomers,
  personaBody,
  readCustomers,
  saveCustomers,
} from '../lib/simulation/personas.js';
import { readDownload, readPrediction, readResults } from '../lib/simulation/results.js';
import { PROVIDERS, readReader, saveReader } from '../lib/simulation/reader.js';
import { runSimulation, startSimulation } from '../lib/simulation/run.js';
import {
  CUSTOMER_COUNTS,
  PROMPT_LIMIT,
  checkChoice,
  readSetupScreen,
  saveSetup,
} from '../lib/simulation/setup.js';
import { deleteTry, saveTry } from '../lib/simulation/tries.js';
import { readComparison } from '../lib/simulation/compare.js';
import { PAGE_PROMPT_COUNTS, writePagePrompts } from '../lib/simulation/page-prompts.js';
import { MAX_ABOUT, MAX_TITLE, PAGE_KINDS, readTargetPage } from '../lib/simulation/target-page.js';
import { writePrompts } from '../lib/prompt-writing.js';
import { readUnit } from '../lib/simulation/unit.js';
import { readWhatIf } from '../lib/simulation/what-if.js';

/**
 * Customer simulation, in development: not found unless the server's
 * SIMULATION_ENABLED is on.
 *
 *   - GET /api/simulations/:brandId/setup: what the set-up screen shows,
 *     with the prompts the workspace has left this month. Stored data only, no model;
 *   - PUT /api/simulations/:brandId/setup { prompts, platforms, customers }:
 *     saves the choices. 400 `invalid` for one that isn't the brand's own;
 *   - POST /api/simulations/:brandId/runs: starts a run in the background
 *     (202 { runId }) on the saved choices, or on those of its body, the set-up's
 *     shape, which are not saved. 409 `not_set_up` before prompts are chosen, `running`
 *     while one is under way. 403 `limit` for more prompts than are left this month.
 *     On the workspace's own AI key 409 `try_first` for more than one prompt before its
 *     model has read any, 409 `own_key` when the key doesn't work, 403 `spending_limit`;
 *   - POST /api/simulations/:brandId/page { url | path | categoryId | productId }: the page a
 *     simulation starts from, read once. 400 `bad_address`, `other_site` or `no_page`;
 *   - POST /api/simulations/:brandId/page/prompts { page, count }: prompts for that page, none
 *     tracked yet, those people really searched first. Kept nowhere, and uses no simulation: it
 *     counts on the month's allowance of prompts AI writes, `writing_limit` past it;
 *   - PUT /api/simulations/:brandId/reader { own, provider, model, deployment, monthlyUsd }:
 *     whose key and which model read the workspace's simulations. Admins, Enterprise only.
 *   - GET /api/simulations/:brandId/customers: the invented customers, the brand's
 *     own and its topics';
 *   - PUT /api/simulations/:brandId/customers/:id { personas, version }: saves one
 *     group's. 409 `changed` when someone changed it since `version`;
 *   - DELETE /api/simulations/:brandId/customers/:id: the next run invents them anew;
 *   - GET /api/simulations/:brandId/results: the latest finished run, a row
 *     for each prompt in each country on each platform; `run` is null before the first;
 *   - GET /api/simulations/:brandId/results/before: the latest run's results, each
 *     against the prompt's own last one before; null when there is no earlier run;
 *   - GET /api/simulations/:brandId/history?search=…&topic=…&from=…&limit=…: every
 *     simulated prompt once, with its latest results, a page at a time;
 *   - GET /api/simulations/:brandId/history/prompts: the same prompts in short,
 *     to switch between, each with its latest prediction on every platform;
 *   - GET /api/simulations/:brandId/journey?text=…&prompt=…&region=…: the step of each next
 *     question, and the latest simulation of the tracked ones;
 *   - GET /api/simulations/:brandId/predictions/:id: one row in detail. 404
 *     for one that isn't the brand's;
 *   - GET /api/simulations/:brandId/predictions/:id/what-if?on=…&price=…: the
 *     same customers with the answers changed. Works it out, keeps nothing;
 *   - POST /api/simulations/:brandId/predictions/:id/tries { on, price }: keeps such
 *     a try. 409 `full` past the most a prediction keeps;
 *   - DELETE /api/simulations/:brandId/tries/:id: takes one away;
 *   - GET /api/simulations/:brandId/runs/:id/download?from=…: a finished run in
 *     parts, each customer's decision with it, for the file the browser makes.
 *
 * Where the workspace may not use it (access.js) each answers 403 `not_open` or `free_ended`.
 * Everyone who may see the brand reads the results, without the coefficients
 * they were worked out with. A demo or stopped brand is refused before it gets here (demo-brand.js).
 * The web reads how a run stands itself, by row-level security.
 */

const router = Router();

/** A prompt in one of its countries (unit.js); checkChoice says whether it is the brand's. */
const unit = z
  .string()
  .max(60)
  .refine((id) => id.includes('@') && z.guid().safeParse(readUnit(id).promptId).success);

const setupBody = z.object({
  prompts: z.array(unit).min(1).max(PROMPT_LIMIT),
  platforms: z.array(z.string().min(1).max(40)).min(1).max(30),
  customers: z.literal(CUSTOMER_COUNTS),
  personasOff: z.array(z.string().min(1).max(160)).max(1000).default([]),
});

/** One way to name a page: its address, its path from the site's list, or a catalog item. */
const pageBody = z
  .object({
    url: z.string().min(1).max(2048),
    path: z.string().min(1).max(2048).startsWith('/'),
    categoryId: z.guid(),
    productId: z.guid(),
  })
  .partial()
  .refine((pick) => Object.keys(pick).length === 1);

/** The page as the route before gave it: its words only go into the request to the model. */
const pagePromptsBody = z.object({
  page: z.object({
    url: z.url({ protocol: /^https?$/ }).max(2048),
    title: z.string().trim().min(1).max(MAX_TITLE),
    kind: z.enum(PAGE_KINDS),
    about: z.string().max(MAX_ABOUT).default(''),
  }),
  count: z.literal(PAGE_PROMPT_COUNTS),
});

const readerBody = z.object({
  own: z.boolean(),
  provider: z.enum(PROVIDERS),
  model: z.string().min(1).max(128),
  deployment: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)
    .nullable()
    .default(null),
  monthlyUsd: z.number().min(1).max(10_000),
});

const customersBody = z.object({
  personas: z.array(personaBody).min(1).max(MAX_PERSONAS),
  version: z.string().min(1).max(60),
});

/** `on` once for each change; its ids are only compared with those on offer. */
const whatIfQuery = z.object({
  on: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((on) => [on ?? []].flat()),
  price: z.coerce.number().positive().max(1e9).optional(),
});

const tryBody = z.object({
  on: z.array(z.string().max(120)).max(50),
  price: z.number().positive().max(1e9).nullable(),
});

const downloadQuery = z.object({ from: z.coerce.number().int().min(0).max(1e6).default(0) });

const historyQuery = z.object({
  search: z.string().max(200).default(''),
  topic: z.guid().optional(),
  from: z.coerce.number().int().min(0).max(1e6).default(0),
  limit: z.coerce.number().int().min(1).max(HISTORY_MOST).default(HISTORY_PAGE),
});

/** A key given once, several times or not at all. */
const many = (item) =>
  z
    .union([item, z.array(item).max(JOURNEY_MOST)])
    .optional()
    .transform((value) => [value ?? []].flat());
const journeyQuery = z.object({
  text: many(z.string().max(500)),
  prompt: many(z.guid()),
  region: z.string().max(20).default(''),
});

router.use((req, res, next) =>
  simulationEnabled() ? next() : res.status(404).json({ error: 'Not available', code: 'off' }),
);

router.get('/:brandId/setup', async (req, res) => {
  try {
    const brand = await openBrand(req);
    const [screen, allowance, reader] = await Promise.all([
      readSetupScreen(brand),
      readAllowance(req.orgId),
      readReader({ orgId: req.orgId, brandId: brand.id, role: req.role }),
    ]);
    return res.json({ ...screen, allowance, reader });
  } catch (error) {
    return fail(req, res, error, 'simulation setup read error');
  }
});

router.put('/:brandId/setup', async (req, res) => {
  try {
    const parsed = setupBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    await saveSetup(await changeBrand(req), parsed.data);
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation setup save error');
  }
});

router.post('/:brandId/page', async (req, res) => {
  try {
    const parsed = pageBody.safeParse(req.body ?? {});
    if (!parsed.success)
      return res.status(400).json({ error: 'Invalid request', code: 'bad_address' });
    const brand = await openBrand(req);
    return res.json(await readTargetPage(brand.id, parsed.data));
  } catch (error) {
    return fail(req, res, error, 'simulation target page read error');
  }
});

router.post('/:brandId/page/prompts', async (req, res) => {
  try {
    const parsed = pagePromptsBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const brand = await openBrand(req);
    const { page, count } = parsed.data;
    const prompts = await writePrompts(
      { orgId: req.orgId, brandId: brand.id, source: 'find', prompts: count },
      async (granted) => {
        const written = await writePagePrompts({
          brand,
          orgId: req.orgId,
          page,
          count: Math.min(count, granted),
        });
        return { value: written, written: written.length };
      },
    );
    return res.json({ prompts });
  } catch (error) {
    return fail(req, res, error, 'simulation page prompts error');
  }
});

router.put('/:brandId/reader', async (req, res) => {
  try {
    const parsed = readerBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    await changeBrand(req);
    if (req.role !== 'admin')
      return res
        .status(403)
        .json({ error: 'Only admins can choose the reading model.', code: 'forbidden' });
    await saveReader({ orgId: req.orgId, userId: req.user.id }, parsed.data);
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation reader save error');
  }
});

router.post('/:brandId/runs', async (req, res) => {
  try {
    const own = Object.keys(req.body ?? {}).length > 0;
    const parsed = own ? setupBody.safeParse(req.body) : null;
    if (parsed && !parsed.success)
      return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const brand = await changeBrand(req);
    const choice = parsed ? await checkChoice(brand, parsed.data) : null;
    const run = await startSimulation({
      orgId: req.orgId,
      brandId: brand.id,
      userId: req.user.id,
      choice,
    });
    runSimulation(run).catch((err) => req.log.error({ err }, 'simulation run error'));
    return res.status(202).json({ runId: run.id });
  } catch (error) {
    return fail(req, res, error, 'simulation start error');
  }
});

router.get('/:brandId/customers', async (req, res) => {
  try {
    const brand = await openBrand(req);
    return res.json({ limit: MAX_PERSONAS, groups: await readCustomers(brand) });
  } catch (error) {
    return fail(req, res, error, 'simulation customers read error');
  }
});

router.put('/:brandId/customers/:id', async (req, res) => {
  try {
    const parsed = customersBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const brand = await changeBrand(req);
    return res.json(await saveCustomers(brand, rowId(req), parsed.data));
  } catch (error) {
    return fail(req, res, error, 'simulation customers save error');
  }
});

router.delete('/:brandId/customers/:id', async (req, res) => {
  try {
    const brand = await changeBrand(req);
    await forgetCustomers(brand.id, rowId(req));
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation customers delete error');
  }
});

router.get('/:brandId/results', async (req, res) => {
  try {
    const { brand } = await seeBrand(req, { columns: 'name' });
    return res.json(await readResults(brand));
  } catch (error) {
    return fail(req, res, error, 'simulation results read error');
  }
});

router.get('/:brandId/results/before', async (req, res) => {
  try {
    const { brand } = await seeBrand(req);
    return res.json(await readComparison(brand));
  } catch (error) {
    return fail(req, res, error, 'simulation comparison read error');
  }
});

router.get('/:brandId/history', async (req, res) => {
  try {
    const parsed = historyQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await seeBrand(req, { columns: 'name' });
    const { topic, ...ask } = parsed.data;
    return res.json(await readHistory(brand, { ...ask, topicId: topic ?? null }));
  } catch (error) {
    return fail(req, res, error, 'simulation history read error');
  }
});

router.get('/:brandId/history/prompts', async (req, res) => {
  try {
    const { brand } = await seeBrand(req, {
      columns: 'region',
    });
    return res.json(await readTriedPrompts(brand));
  } catch (error) {
    return fail(req, res, error, 'simulation prompts read error');
  }
});

router.get('/:brandId/journey', async (req, res) => {
  try {
    const parsed = journeyQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await seeBrand(req, {
      columns: 'name, language',
    });
    const { text, prompt, region } = parsed.data;
    return res.json(await readJourney(brand, { texts: text, prompts: prompt, region }));
  } catch (error) {
    return fail(req, res, error, 'simulation journey read error');
  }
});

router.get('/:brandId/predictions/:id', async (req, res) => {
  try {
    const { brand } = await seeBrand(req, { columns: 'name' });
    const found = z.guid().safeParse(req.params.id).success
      ? await readPrediction(brand, req.params.id)
      : null;
    return found
      ? res.json(found)
      : res.status(404).json({ error: 'Not found', code: 'not_found' });
  } catch (error) {
    return fail(req, res, error, 'simulation prediction read error');
  }
});

router.get('/:brandId/predictions/:id/what-if', async (req, res) => {
  try {
    const parsed = whatIfQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await seeBrand(req);
    const found = await readWhatIf(brand, rowId(req), parsed.data);
    return found
      ? res.json(found)
      : res.status(404).json({ error: 'Not found', code: 'not_found' });
  } catch (error) {
    return fail(req, res, error, 'simulation what-if error');
  }
});

router.post('/:brandId/predictions/:id/tries', async (req, res) => {
  try {
    const parsed = tryBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const brand = await openBrand(req);
    const saved = await saveTry(brand, rowId(req), parsed.data, { userId: req.user.id });
    return res.status(201).json(saved);
  } catch (error) {
    return fail(req, res, error, 'simulation try save error');
  }
});

router.delete('/:brandId/tries/:id', async (req, res) => {
  try {
    const brand = await openBrand(req);
    await deleteTry(brand.id, rowId(req));
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'simulation try delete error');
  }
});

router.get('/:brandId/runs/:id/download', async (req, res) => {
  try {
    const parsed = downloadQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brand } = await seeBrand(req, { columns: 'name' });
    return res.json(await readDownload(brand, rowId(req), parsed.data.from));
  } catch (error) {
    return fail(req, res, error, 'simulation download error');
  }
});

export default router;
