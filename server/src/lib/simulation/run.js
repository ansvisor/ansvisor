import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import supabaseAdmin from '../../config/supabase.js';
import { readBrandAliases } from '../brand-aliases-read.js';
import { loadTrackedCompetitors } from '../competitor-aliases.js';
import { generationCostUsd } from '../improve-cost.js';
import { keywordStage } from '../keyword-stages.js';
import { logger } from '../logger.js';
import { costSoFar, holdPrompts, keepCost, settlePrompts } from './allowance.js';
import { answerBatches, daysRead, listAnswers } from './answers.js';
import { audienceFor, ensureAudiences } from './audiences.js';
import { readModelId } from './ask-model.js';
import { COEFFICIENTS, ENGINE_VERSION } from './engine.js';
import { keepPageFacts } from './page-facts.js';
import { openPages } from './pages.js';
import { needsIn, personasIn } from './money.js';
import { STAGES, brandPrices, predictionRow } from './predictions.js';
import { readAnswer } from './read-answer.js';
import { keepReadings } from './readings.js';
import { ReaderStop } from './reader-stop.js';
import { chooseReader, openReader } from './reader.js';
import { withoutPersonas } from './setup.js';
import { ownPages, pagesOf } from './summary.js';
import { forBrand } from './turns.js';
import { takenOver } from './taken-over.js';
import { readUnit, unitId } from './unit.js';
import { withBudgets, writeAudience } from './write-audience.js';

/**
 * A simulation run, from Start to its predictions (00813, 00814): the missing
 * audiences are proposed, the last week's answers to the chosen prompts read,
 * and each prompt's customers choose in each of its countries on each platform. The rules decide, the
 * model only reads. The brand's own pages the answers cite are looked through
 * too, to explain a result, never to change it.
 *
 * Its prompts are held on the workspace's monthly allowance (allowance.js), and
 * only those with a result stay counted. A run that can't read enough fails
 * with a code and gives no result, rather than one from half of the answers;
 * what it read stays, so the next run goes on from there and pays for nothing
 * twice.
 *
 * On the workspace's own AI key (reader.js) every model call goes on it, and
 * a key that fails or a spending limit that is reached stops the run.
 *
 * Its model calls wait for the brand's turn (turns.js), and a run whose server
 * stopped is taken up again by another (resume.js): what it read is kept.
 */

const BEAT_MS = 60_000;
/** A run silent for longer is over: its server stopped. */
const SILENT_MS = 10 * 60_000;
const LIVE = ['waiting', 'running'];
/** What runSimulation takes of a run. */
export const RUN_COLUMNS = 'id, brand_id, from_day, to_day, setup, requested_by, attempt';
/** The part of the answers a run may fail to read and still give a result. */
const MAX_UNREAD = 0.2;
/** The pause after each prediction. */
const BREATH_MS = 20;
/** Predictions in one insert: each carries its answers' readings. */
const INSERT = 25;

/** Why a run gives no result: the code is all that is kept and shown. */
class RunStop extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const refusal = (code, status = 409) =>
  Object.assign(new Error('The simulation can’t start.'), { code, status });

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};

/** The brand's saved choices: null until it has some prompts. */
async function readSetup(db, brandId) {
  const [settings, chosen] = await Promise.all([
    db
      .from('simulation_settings')
      .select('platforms, customers, personas_off')
      .eq('brand_id', brandId)
      .maybeSingle(),
    db
      .from('simulation_prompts')
      .select('prompt_id, region, prompts!inner(prompt_sets!inner(brand_id))')
      .eq('brand_id', brandId)
      .eq('prompts.prompt_sets.brand_id', brandId)
      .order('prompt_id')
      .order('region'),
  ]);
  const row = must(settings, 'settings read');
  const prompts = must(chosen, 'chosen read').map((r) => unitId(r.prompt_id, r.region));
  return row && prompts.length
    ? {
        prompts,
        platforms: row.platforms,
        customers: row.customers,
        personasOff: row.personas_off ?? [],
      }
    : null;
}

/** A run's prompts, only those that are the brand's own. */
const readPrompts = async (db, brandId, ids) =>
  must(
    await db
      .from('prompts')
      .select('id, text, topic_id, funnel_stage, topics(id, name), prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .in('id', ids)
      .order('id'),
    'prompts read',
  );

/**
 * Makes the brand's run, for runSimulation. Refuses with `not_set_up`,
 * with `no_model` on a server without a key for the reading model,
 * with `running` while another one is under way, with `limit` when it has more
 * prompts, each counted once a country, than the workspace has left this month,
 * and as chooseReader does for an own AI key. `choice` (checkChoice's) is a run
 * of its own: what the set-up keeps stays as it is.
 *
 * The caller has checked that the person may work on the brand.
 */
export async function startSimulation(
  { orgId, brandId, userId = null, choice = null },
  {
    db = supabaseAdmin,
    now = Date.now(),
    hold = holdPrompts,
    settle = settlePrompts,
    choose = chooseReader,
    modelOf = readModelId,
  } = {},
) {
  const setup = choice ?? (await readSetup(db, brandId));
  if (!setup) throw refusal('not_set_up');
  must(
    await db
      .from('simulation_runs')
      .update({ status: 'failed', error: 'stopped', finished_at: new Date(now).toISOString() })
      .eq('brand_id', brandId)
      .in('status', LIVE)
      .lt('beat_at', new Date(now - SILENT_MS).toISOString()),
    'old run closed',
  );
  const own = await choose({ orgId, brandId, prompts: setup.prompts }, { db, now });
  if (!own && !modelOf()) throw refusal('no_model');
  const counted = own?.counted ?? null;
  const id = randomUUID();
  const { fromDay, toDay } = daysRead(now);
  const prompts = setup.prompts.length - (counted ? 1 : 0);
  if (!(await hold({ orgId, brandId, runId: id, prompts }))) throw refusal('limit', 403);
  const { data, error } = await db
    .from('simulation_runs')
    .insert({
      id,
      brand_id: brandId,
      from_day: fromDay,
      to_day: toDay,
      setup: { ...setup, ...own?.keep, ...(counted && { counted }) },
      engine_version: ENGINE_VERSION,
      requested_by: userId,
      attempt: 0,
      beat_at: new Date(now).toISOString(),
    })
    .select(RUN_COLUMNS)
    .single();
  if (error) await settle({ runId: id, prompts: 0 });
  if (error?.code === '23505') throw refusal('running');
  return must({ data, error }, 'run made');
}

/** The brand as the reader and the audience writer take it. */
async function readBrand(db, brandId) {
  const [brand, domains, aliases, competitors] = await Promise.all([
    db
      .from('brands')
      .select('id, name, organization_id, description, industry, region, language')
      .eq('id', brandId)
      .single(),
    db.from('brand_domains').select('domain').eq('brand_id', brandId),
    readBrandAliases(brandId),
    loadTrackedCompetitors(brandId),
  ]);
  const row = must(brand, 'brand read');
  return {
    brand: {
      ...row,
      brandName: row.name,
      aliases,
      domains: must(domains, 'domains read').map((d) => d.domain),
    },
    competitors,
  };
}

/** Reads every answer; the readings by prompt, country and platform. */
async function readAll({ db, run, brand, competitors, prompts, audiences, reader, keep, save }) {
  const list = await listAnswers(db, {
    brandId: brand.id,
    units: run.setup.prompts.filter((id) => prompts.has(readUnit(id).promptId)),
    platforms: run.setup.platforms,
    fromDay: run.from_day,
    toDay: run.to_day,
  });
  if (!list.length) throw new RunStop('no_answers');
  await save({ answers_total: list.length });

  const read = new Map();
  const count = { done: 0, reused: 0, unread: 0 };
  for await (const { size, rows } of answerBatches(db, { brandId: brand.id, list })) {
    const { brands, reused, failed, left } = await keep({
      brand,
      competitors,
      reader,
      answers: rows.map((result) => ({
        result,
        question: prompts.get(result.prompt_id).text,
        needs: needsIn(
          audienceFor(audiences, prompts.get(result.prompt_id).topic_id).needs,
          result.region,
        ),
      })),
    });
    if (left) throw new RunStop('provider');
    count.done += size;
    count.reused += reused;
    count.unread += failed;
    await save({ answers_read: count.done - count.unread, answers_reused: count.reused });
    for (const row of rows) {
      if (!brands.has(row.id)) continue;
      const [promptId, region, platform] = [row.prompt_id, row.region ?? '', row.platform];
      const key = `${unitId(promptId, region)} ${platform}`;
      if (!read.has(key)) read.set(key, { promptId, region, platform, answers: [] });
      read.get(key).answers.push({
        resultId: row.id,
        answeredAt: row.created_at,
        brands: brands.get(row.id),
        pages: ownPages(row.citations, brand.domains),
      });
    }
  }
  if (count.unread > list.length * MAX_UNREAD) throw new RunStop('provider');
  if (!read.size) throw new RunStop('no_answers');
  return [...read.values()];
}

/**
 * Each group's audience in its country's money (money.js), with a budget for
 * each persona: the amount given in that currency, else one from the prices in
 * that prompt's own answers there, on every platform read. Never another
 * prompt's: its result would move with what else the run has.
 */
function priced(audiences, groups, prompts) {
  const made = new Map();
  return ({ promptId, region }) => {
    const unit = unitId(promptId, region);
    if (!made.has(unit)) {
      const { needs, personas, choice } = audienceFor(audiences, prompts.get(promptId).topic_id);
      const answers = groups
        .filter((g) => g.promptId === promptId && g.region === region)
        .flatMap((g) => g.answers);
      made.set(unit, {
        needs: needsIn(needs, region),
        choice,
        personas: withBudgets(
          personasIn(personas, needs, region),
          brandPrices(answers.map((a) => a.brands)),
        ),
      });
    }
    return made.get(unit);
  };
}

/**
 * Runs what startSimulation made, its model calls in the brand's turn. Never
 * rejects: how it ended is in its row.
 *
 * @returns {Promise<{ status: 'done' | 'failed', error?: string, predictions: number }>}
 */
export function runSimulation(run, deps = {}) {
  const { db = supabaseAdmin } = deps;
  /** Only for the screens: nothing waits for it. */
  const onLine = async (inLine) => {
    const { error } = await db
      .from('simulation_runs')
      .update({ in_line: inLine })
      .eq('id', run.id)
      .eq('attempt', run.attempt);
    if (error) logger.warn({ err: error, runId: run.id }, 'run in line not saved');
  };
  return forBrand({ brandId: run.brand_id, onLine }, () => runAll(run, deps));
}

async function runAll(
  run,
  {
    db = supabaseAdmin,
    settle = settlePrompts,
    read = readAnswer,
    write = writeAudience,
    readerOf = openReader,
    coefficients = COEFFICIENTS,
    brandOf = readBrand,
    open = openPages,
    look = keepPageFacts,
  } = {},
) {
  /** Saves how it stands; stops the run when it was taken for dead meanwhile. */
  const save = async (fields) => {
    const rows = must(
      await db
        .from('simulation_runs')
        .update({ ...fields, beat_at: new Date().toISOString() })
        .eq('id', run.id)
        .eq('attempt', run.attempt)
        .in('status', LIVE)
        .select('id'),
      'run saved',
    );
    if (!rows.length) throw new RunStop('stopped');
  };
  const beat = setInterval(() => save({}).catch(() => {}), BEAT_MS);
  beat.unref?.();

  /** What the model calls cost us so far. */
  let costUsd = 0;
  const onUsage = (usage, modelId) => {
    costUsd += generationCostUsd(modelId, usage) || 0;
  };

  let predictions = 0;
  let own = null;
  try {
    await save({ status: 'running', in_line: false, started_at: new Date().toISOString() });
    if (run.attempt > 0) {
      costUsd = await costSoFar(run.id, { db });
      // Made anew from the same readings.
      must(
        await db.from('simulation_predictions').delete().eq('run_id', run.id),
        'old predictions deleted',
      );
    }
    const { brand, competitors } = await brandOf(db, run.brand_id);
    own = await readerOf(run, brand.organization_id, { db });
    const all = await readPrompts(db, run.brand_id, [
      ...new Set(run.setup.prompts.map((id) => readUnit(id).promptId)),
    ]);

    const { audiences: everyone } = await ensureAudiences(
      {
        brand,
        prompts: all.map((p) => ({ text: p.text, topic: p.topics ?? null })),
        rivals: competitors.map((c) => c.name),
      },
      own.reader ? { db, write: own.write } : { db, write, onUsage },
    ).catch((err) => {
      if (err instanceof ReaderStop) throw err;
      logger.warn({ err, runId: run.id }, 'simulation audience not written');
      throw new RunStop('provider');
    });
    const audiences = withoutPersonas(everyone, run.setup.personasOff);
    const prompts = new Map(
      all.filter((p) => audienceFor(audiences, p.topic_id)).map((p) => [p.id, p]),
    );
    if (!prompts.size) throw new RunStop('no_audience');

    const groups = await readAll({
      db,
      run,
      brand,
      competitors,
      prompts,
      audiences,
      reader: own.reader,
      save: async (fields) => {
        await save(fields);
        await own.save();
        await keepCost({ runId: run.id, costUsd }, { db });
      },
      keep: (input) =>
        keepReadings(input, own.reader ? { db, read: own.read } : { db, read, onUsage }),
    });

    const cited = groups.flatMap((g) => {
      const { needs } = audienceFor(audiences, prompts.get(g.promptId).topic_id);
      return pagesOf(g.answers).map((page) => ({ ...page, needs }));
    });
    const needs = new Map();
    for (const page of cited) needs.set(page.url, [...(needs.get(page.url) ?? []), ...page.needs]);
    const opened = await look(
      {
        brandId: run.brand_id,
        pages: await open(cited, brand.domains),
        needs,
        reader: own.reader,
      },
      own.reader ? { db, read: own.page } : { db, onUsage },
    );
    const audienceOf = priced(audiences, groups, prompts);
    let rows = [];
    const insert = async () => {
      // Still ours: not taken for dead meanwhile.
      await save({});
      must(await db.from('simulation_predictions').insert(rows), 'predictions saved');
      predictions += rows.length;
      rows = [];
    };
    for (const group of groups) {
      const { promptId, region, platform, answers } = group;
      const prompt = prompts.get(promptId);
      const stage = prompt.funnel_stage ?? keywordStage(prompt.text, brand.language) ?? 'compare';
      rows.push(
        predictionRow(
          {
            run,
            prompt,
            region,
            platform,
            stage: STAGES[stage],
            answers,
            audience: audienceOf(group),
            customers: run.setup.customers,
            opened,
          },
          coefficients,
        ),
      );
      if (rows.length === INSERT) await insert();
      // A thousand customers take a third of a second: the server's other work goes between.
      await pause(BREATH_MS);
    }
    if (rows.length) await insert();
    const answered = new Set(groups.map((g) => unitId(g.promptId, g.region)));
    // A try's own prompt was counted with the try.
    if (run.setup.counted) answered.delete(run.setup.counted);
    const came = { results: groups.length, answers: groups.flatMap((g) => g.answers).length };
    await settle({ runId: run.id, prompts: answered.size, costUsd, own: own.used(came) });
    await save({ status: 'done', finished_at: new Date().toISOString() });
    return { status: 'done', predictions };
  } catch (err) {
    const code = err instanceof RunStop || err instanceof ReaderStop ? err.code : 'failed';
    if (code === 'stopped' && (await takenOver(db, 'simulation_runs', run)))
      return { status: 'failed', error: code, predictions };
    if (code === 'failed') logger.error({ err, runId: run.id }, 'simulation run failed');
    await settle({ runId: run.id, prompts: 0, costUsd, own: own?.used() ?? null });
    await save({ status: 'failed', error: code, finished_at: new Date().toISOString() }).catch(
      (e) => {
        if (!(e instanceof RunStop)) logger.error({ err: e, runId: run.id }, 'run end not saved');
      },
    );
    if (err instanceof ReaderStop) await own?.told(err);
    return { status: 'failed', error: code, predictions };
  } finally {
    clearInterval(beat);
  }
}
