import { setTimeout as pause } from 'node:timers/promises';
import supabaseAdmin from '../../config/supabase.js';
import { readBrandAliases } from '../brand-aliases-read.js';
import { loadTrackedCompetitors } from '../competitor-aliases.js';
import { keywordStage } from '../keyword-stages.js';
import { logger } from '../logger.js';
import { PlanLimitError, reserveAiBudget } from '../plan-guard.js';
import { answerBatches, listAnswers } from './answers.js';
import { audienceFor, ensureAudiences } from './audiences.js';
import { COEFFICIENTS, ENGINE_VERSION } from './engine.js';
import { openPages } from './pages.js';
import { STAGES, brandPrices, predictionRow } from './predictions.js';
import { readAnswer, readModelId } from './read-answer.js';
import { keepReadings } from './readings.js';
import { withoutPersonas } from './setup.js';
import { ownPages, pagesOf } from './summary.js';
import { audienceModelId, withBudgets, writeAudience } from './write-audience.js';

/**
 * A simulation run, from Start to its predictions (00813, 00814): the missing
 * audiences are proposed, the last week's answers to the chosen prompts read,
 * and each prompt's customers choose on each platform. The rules decide, the
 * model only reads.
 *
 * Every model call is held on the workspace's AI budget. A run that can't
 * read enough fails with a code and gives no result, rather than one from
 * half of the answers; what it read stays, so the next run goes on from there
 * and pays for nothing twice.
 */

export const SIMULATION_FEATURE = 'simulation';
/** Days of answers a run reads, today included. */
const DAYS = 7;
const DAY_MS = 86_400_000;
/** The hold of one model call; a call is charged what it really used. */
const CALL_HOLD_USD = 0.002;
const BEAT_MS = 60_000;
/** A run silent for longer is over: its server stopped. */
const SILENT_MS = 10 * 60_000;
const LIVE = ['waiting', 'running'];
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

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The brand's choices: null until it has some prompts. */
async function readSetup(db, brandId) {
  const [settings, chosen] = await Promise.all([
    db
      .from('simulation_settings')
      .select('platforms, customers, personas_off')
      .eq('brand_id', brandId)
      .maybeSingle(),
    readChosen(db, brandId),
  ]);
  const row = must(settings, 'settings read');
  return row && chosen.length ? { ...row, prompts: chosen } : null;
}

/** The chosen prompts, only those that are the brand's own. */
async function readChosen(db, brandId) {
  const prompts = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(
      await db
        .from('simulation_prompts')
        .select(
          'prompt_id, prompts!inner(id, text, topic_id, funnel_stage, topics(id, name), prompt_sets!inner(brand_id))',
        )
        .eq('brand_id', brandId)
        .eq('prompts.prompt_sets.brand_id', brandId)
        .order('prompt_id')
        .range(from, from + 999),
      'prompts read',
    );
    prompts.push(...rows.map((r) => r.prompts));
    if (rows.length < 1000) return prompts;
  }
}

/**
 * Makes the brand's run, for runSimulation. Refuses (409) with `not_set_up`
 * or, while another one is under way, `running`.
 *
 * The caller has checked that the person may work on the brand.
 */
export async function startSimulation(
  { brandId, userId = null },
  { db = supabaseAdmin, now = Date.now() } = {},
) {
  const setup = await readSetup(db, brandId);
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
  const { data, error } = await db
    .from('simulation_runs')
    .insert({
      brand_id: brandId,
      from_day: dayOf(now - (DAYS - 1) * DAY_MS),
      to_day: dayOf(now),
      setup: {
        platforms: setup.platforms,
        customers: setup.customers,
        prompts: setup.prompts.map((p) => p.id),
        personasOff: setup.personas_off ?? [],
      },
      engine_version: ENGINE_VERSION,
      requested_by: userId,
      beat_at: new Date(now).toISOString(),
    })
    .select('id, brand_id, from_day, to_day, setup, requested_by')
    .single();
  if (error?.code === '23505') throw refusal('running');
  return must({ data, error }, 'run made');
}

/** Holds each call on the AI budget; once that is spent, no more are made. */
function onBudget(orgId, userId, reserve) {
  const budget = { spent: false };
  budget.hold =
    (call, modelId) =>
    async (...input) => {
      if (budget.spent) throw new RunStop('ai_budget');
      let meter;
      try {
        meter = await reserve(orgId, {
          feature: SIMULATION_FEATURE,
          modelId: modelId(),
          holdUsd: CALL_HOLD_USD,
          userId: userId ?? undefined,
        });
      } catch (err) {
        if (!(err instanceof PlanLimitError)) throw err;
        budget.spent = true;
        throw new RunStop('ai_budget');
      }
      try {
        const result = await call(...input);
        if (result.usage) await meter.charge(result.usage);
        return result;
      } finally {
        await meter.release();
      }
    };
  return budget;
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

/** Reads every answer; the readings by prompt and platform. */
async function readAll({ db, run, brand, competitors, prompts, audiences, budget, keep, save }) {
  const list = await listAnswers(db, {
    brandId: brand.id,
    promptIds: [...prompts.keys()],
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
      answers: rows.map((result) => ({
        result,
        question: prompts.get(result.prompt_id).text,
        needs: audienceFor(audiences, prompts.get(result.prompt_id).topic_id).needs,
      })),
    });
    if (budget.spent) throw new RunStop('ai_budget');
    if (left) throw new RunStop('provider');
    count.done += size;
    count.reused += reused;
    count.unread += failed;
    await save({ answers_read: count.done - count.unread, answers_reused: count.reused });
    for (const row of rows) {
      if (!brands.has(row.id)) continue;
      const key = `${row.prompt_id} ${row.platform}`;
      if (!read.has(key))
        read.set(key, { promptId: row.prompt_id, platform: row.platform, answers: [] });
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

/** The audiences with a budget for each persona, from their own answers' prices. */
function priced(audiences, groups, prompts) {
  const of = (group) => audienceFor(audiences, prompts.get(group.promptId).topic_id);
  return new Map(
    audiences.map((audience) => {
      const answers = groups.filter((g) => of(g) === audience).flatMap((g) => g.answers);
      const { needs, personas, choice } = audience;
      const prices = brandPrices(answers.map((a) => a.brands));
      return [audience, { needs, choice, personas: withBudgets(personas, prices) }];
    }),
  );
}

/**
 * Runs what startSimulation made. Never rejects: how it ended is in its row.
 *
 * @returns {Promise<{ status: 'done' | 'failed', error?: string, predictions: number }>}
 */
export async function runSimulation(
  run,
  {
    db = supabaseAdmin,
    reserve = reserveAiBudget,
    read = readAnswer,
    write = writeAudience,
    coefficients = COEFFICIENTS,
    brandOf = readBrand,
    open = openPages,
  } = {},
) {
  /** Saves how it stands; stops the run when it was taken for dead meanwhile. */
  const save = async (fields) => {
    const rows = must(
      await db
        .from('simulation_runs')
        .update({ ...fields, beat_at: new Date().toISOString() })
        .eq('id', run.id)
        .in('status', LIVE)
        .select('id'),
      'run saved',
    );
    if (!rows.length) throw new RunStop('stopped');
  };
  const beat = setInterval(() => save({}).catch(() => {}), BEAT_MS);
  beat.unref?.();

  let predictions = 0;
  try {
    await save({ status: 'running', started_at: new Date().toISOString() });
    const { brand, competitors } = await brandOf(db, run.brand_id);
    const chosen = new Set(run.setup.prompts);
    const all = (await readChosen(db, run.brand_id)).filter((p) => chosen.has(p.id));
    const budget = onBudget(brand.organization_id, run.requested_by, reserve);

    const { audiences: everyone } = await ensureAudiences(
      {
        brand,
        prompts: all.map((p) => ({ text: p.text, topic: p.topics ?? null })),
        rivals: competitors.map((c) => c.name),
      },
      { db, write: budget.hold(write, audienceModelId) },
    ).catch((err) => {
      if (err instanceof RunStop) throw err;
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
      budget,
      save,
      keep: (input) => keepReadings(input, { db, read: budget.hold(read, readModelId) }),
    });

    const opened = await open(
      groups.flatMap((g) => pagesOf(g.answers)),
      brand.domains,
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
    for (const { promptId, platform, answers } of groups) {
      const prompt = prompts.get(promptId);
      const stage = prompt.funnel_stage ?? keywordStage(prompt.text, brand.language) ?? 'compare';
      rows.push(
        predictionRow(
          {
            run,
            prompt,
            platform,
            stage: STAGES[stage],
            answers,
            audience: audienceOf.get(audienceFor(audiences, prompt.topic_id)),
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
    await save({ status: 'done', finished_at: new Date().toISOString() });
    return { status: 'done', predictions };
  } catch (err) {
    const code = err instanceof RunStop ? err.code : 'failed';
    if (code === 'failed') logger.error({ err, runId: run.id }, 'simulation run failed');
    await save({ status: 'failed', error: code, finished_at: new Date().toISOString() }).catch(
      (e) => {
        if (!(e instanceof RunStop)) logger.error({ err: e, runId: run.id }, 'run end not saved');
      },
    );
    return { status: 'failed', error: code, predictions };
  } finally {
    clearInterval(beat);
  }
}
