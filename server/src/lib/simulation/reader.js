import supabaseAdmin from '../../config/supabase.js';
import { notifySimulationStopped } from '../chat-notices/simulation-stopped.js';
import { logger } from '../logger.js';
import {
  canReadOwnKeys,
  keyFailureOf,
  listOwnKeys,
  markOwnKeyFailing,
  ownKeyInPlan,
  readOwnKey,
} from '../own-ai-key.js';
import { quotaPeriodStart } from '../plan-guard.js';
import { daysRead } from './answers.js';
import { askOwnModel, modelsOf, ownCostUsd, ownModel } from './own-models.js';
import { readPage } from './page-facts.js';
import { readAnswer } from './read-answer.js';
import { ReaderStop } from './reader-stop.js';
import { busyOf, ownTurn } from './turns.js';
import { answersToRead } from './to-read.js';
import { writeAudience } from './write-audience.js';

/**
 * Who reads a workspace's simulations: Ansvisor's model, or on Enterprise a
 * model the workspace picks, on its own AI key (simulation_readers, 00826).
 * With an own key every model call of a run goes on it, the personas' and the
 * pages' too, up to a monthly spending limit. A key that fails or a limit that
 * is reached stops the run (ReaderStop): it never goes on with our model.
 *
 * What a run spent is worked out from its tokens at list prices: the
 * provider's bill is the real one. Only Admins are shown dollars, as with
 * Chat's own key.
 */

/** Each provider an own key can be of. */
export const PROVIDERS = ['anthropic', 'openai', 'google', 'azure', 'openrouter'];
export const DEFAULT_MONTHLY_USD = 50;
/** A try's prompt is part of the run after it for this long. */
export const TRY_MS = 24 * 60 * 60_000;

/** Runs looked through for one that says what an answer costs. */
const LOOK_BACK = 20;

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} failed: ${error.message}`);
  return data;
};
const refusal = (code, status = 409) =>
  Object.assign(new Error('The simulation can’t start.'), { code, status });

/** A model on a provider: another one may read otherwise. */
export const readerId = ({ provider, model }) => `${provider}:${model}`;

/** The saved choice, where the plan has own keys; null elsewhere. */
async function readChoice(db, orgId) {
  const [org, row] = await Promise.all([
    db.from('organizations').select('plan, contract_plan').eq('id', orgId).maybeSingle(),
    db
      .from('simulation_readers')
      .select('own_key, provider, model, deployment, monthly_usd')
      .eq('organization_id', orgId)
      .maybeSingle(),
  ]);
  if (!ownKeyInPlan(must(org, 'plan read'))) return null;
  const saved = must(row, 'reader read');
  return {
    own: saved?.own_key === true,
    provider: saved?.provider ?? null,
    model: saved?.model ?? null,
    deployment: saved?.deployment ?? null,
    monthlyUsd: Number(saved?.monthly_usd ?? DEFAULT_MONTHLY_USD),
  };
}

/** The month's spend on the key, but for one run's. */
async function spentUsd(db, orgId, except = null) {
  const since = await quotaPeriodStart(orgId);
  return Number(
    must(
      await db.rpc('simulation_own_spent', {
        p_organization_id: orgId,
        p_since: since.toISOString(),
        p_except: except,
      }),
      'own spend read',
    ) ?? 0,
  );
}

/** The brand's latest finished run this model read, with what it used; null before the first. */
async function lastOwnRun(db, brandId, reader) {
  const [run] = must(
    await db
      .from('simulation_runs')
      .select('id, setup, finished_at, answers_read')
      .eq('brand_id', brandId)
      .eq('status', 'done')
      .eq('setup->>reader', reader)
      .order('finished_at', { ascending: false })
      .range(0, 0),
    'own run read',
  );
  if (!run) return null;
  const usage = must(
    await db.from('simulation_usage').select('own_usd, own_use').eq('run_id', run.id).maybeSingle(),
    'own use read',
  );
  return {
    id: run.id,
    /** The one prompt it tried; null for a whole run. */
    unit: run.setup.trial ? run.setup.prompts[0] : null,
    finishedAt: run.finished_at,
    answers: run.answers_read,
    usd: Number(usage?.own_usd ?? 0),
    use: usage?.own_use ?? null,
  };
}

/** What an answer and a result cost with this model, from what a run used; null when that says nothing. */
function measuredOf(use) {
  const perAnswerUsd = use?.reads && use.results ? use.readUsd / use.reads : 0;
  if (!(perAnswerUsd > 0)) return null;
  return {
    perAnswerUsd,
    perResultUsd: perAnswerUsd * (use.answers / use.results),
    perTopicUsd: use.written ? use.writeUsd / use.written : 0,
  };
}

/** The same from the latest run that read anything anew: one may have found every answer read. */
async function measuredBefore(db, brandId, reader) {
  const runs = must(
    await db
      .from('simulation_runs')
      .select('id')
      .eq('brand_id', brandId)
      .eq('status', 'done')
      .eq('setup->>reader', reader)
      .order('finished_at', { ascending: false })
      .range(0, LOOK_BACK - 1),
    'own runs read',
  );
  const usage = must(
    await db
      .from('simulation_usage')
      .select('run_id, own_use')
      .in(
        'run_id',
        runs.map((r) => r.id),
      ),
    'own use read',
  );
  const useOf = new Map(usage.map((u) => [u.run_id, u.own_use]));
  for (const { id } of runs) {
    const measured = measuredOf(useOf.get(id));
    if (measured) return measured;
  }
  return null;
}

/**
 * What the set-up shows of the reader: null where the plan has no own keys, or
 * this server can't read them and none was chosen. Dollars go to Admins only.
 *
 * @param {{ orgId: string, brandId: string, role: string }} who
 */
export async function readReader({ orgId, brandId, role }, { db = supabaseAdmin } = {}) {
  const choice = await readChoice(db, orgId);
  if (!choice || (!choice.own && !canReadOwnKeys())) return null;
  const admin = role === 'admin';
  const [keys, last, spent] = await Promise.all([
    listOwnKeys(orgId, { db }),
    choice.model ? lastOwnRun(db, brandId, readerId(choice)) : null,
    admin ? spentUsd(db, orgId) : null,
  ]);
  const reader = readerId(choice);
  const [measured, toRead] =
    admin && last
      ? await Promise.all([
          measuredOf(last.use) ?? measuredBefore(db, brandId, reader),
          answersToRead(db, { brandId, reader, ...daysRead() }),
        ])
      : [null, null];
  return {
    ...choice,
    monthlyUsd: admin ? choice.monthlyUsd : null,
    spentUsd: spent,
    canChange: admin,
    keys: keys.map(({ provider, last4, settings, active, checkedAt, failure }) => ({
      provider,
      last4,
      chat: active,
      checkedAt,
      failure,
      ...(provider === 'azure' && {
        endpoint: settings.endpoint ?? null,
        deployment: settings.deployment ?? null,
      }),
    })),
    models: Object.fromEntries(
      PROVIDERS.map((p) => [
        p,
        modelsOf(p).map(({ id, label, strength }) => ({ id, label, strength })),
      ]),
    ),
    last: last && {
      runId: last.id,
      unit: last.unit && isFresh(last) ? last.unit : null,
      answers: last.answers,
      tokens: (last.use?.inputTokens ?? 0) + (last.use?.outputTokens ?? 0),
      usd: admin ? last.usd : null,
    },
    measured,
    toRead,
  };
}

const isFresh = ({ finishedAt }, now = Date.now()) => now - Date.parse(finishedAt) < TRY_MS;

/**
 * Saves the choice. The caller has checked that the person is an Admin.
 * Refused with `invalid` for a model the provider's key can't run, and with
 * `own_key` when an own key is chosen and none is saved.
 */
export async function saveReader(
  { orgId, userId },
  { own, provider, model, deployment = null, monthlyUsd },
  { db = supabaseAdmin } = {},
) {
  if (!(await readChoice(db, orgId))) throw refusal('invalid', 403);
  if (!ownModel(provider, model) || (provider === 'azure' && !deployment))
    throw refusal('invalid', 400);
  if (own && !(await listOwnKeys(orgId, { db })).some((key) => key.provider === provider))
    throw refusal('own_key');
  must(
    await db.from('simulation_readers').upsert(
      {
        organization_id: orgId,
        own_key: own,
        provider,
        model,
        deployment: provider === 'azure' ? deployment : null,
        monthly_usd: monthlyUsd,
        updated_at: new Date().toISOString(),
        updated_by: userId,
      },
      { onConflict: 'organization_id' },
    ),
    'reader saved',
  );
}

/**
 * The own key's reader, where the workspace chose one and it can be used now;
 * null on our model. Refused with `own_key` and `spending_limit` as below. It is
 * all the AI agents ask before they start (agents/run.js): they have no try first.
 *
 * @returns {Promise<string | null>}
 */
export async function chooseAgentReader({ orgId }, { db = supabaseAdmin } = {}) {
  const choice = await readChoice(db, orgId);
  if (!choice?.own) return null;
  const key = (await listOwnKeys(orgId, { db })).find((k) => k.provider === choice.provider);
  if (!key || key.failure || !canReadOwnKeys()) throw refusal('own_key');
  if ((await spentUsd(db, orgId)) >= choice.monthlyUsd) throw refusal('spending_limit', 403);
  return readerId(choice);
}

/**
 * How a run about to start is read: null on our model, else what its set-up
 * keeps of the own one, and the prompt an open try already counted. One prompt
 * goes first with a model that has read nothing for the brand yet: refused with
 * `try_first` for more. Refused with `own_key` for a key that is gone, failing or
 * can't be read, and with `spending_limit` when nothing is left of the month's.
 *
 * @param {{ orgId: string, brandId: string, prompts: string[] }} run
 * @returns {Promise<{ keep: object, counted: string | null } | null>}
 */
export async function chooseReader(
  { orgId, brandId, prompts },
  { db = supabaseAdmin, now = Date.now() } = {},
) {
  const reader = await chooseAgentReader({ orgId }, { db });
  if (!reader) return null;
  const last = await lastOwnRun(db, brandId, reader);
  if (!last && prompts.length > 1) throw refusal('try_first');
  // The rest of a try's prompts: its own is in the results too, and counted already.
  const after =
    last?.unit && isFresh(last, now) && prompts.length > 1 && prompts.includes(last.unit);
  return {
    keep: { reader, ...(prompts.length === 1 && { trial: true }) },
    counted: after ? last.unit : null,
  };
}

/** What a run's calls used so far, as `save` kept it. */
async function usedBefore(db, runId) {
  const row = must(
    await db.from('simulation_usage').select('own_use').eq('run_id', runId).maybeSingle(),
    'own use read',
  );
  return row?.own_use ?? {};
}

/** Ansvisor's model: nothing to watch. */
const OURS = {
  reader: undefined,
  used: () => null,
  save: async () => {},
  told: async () => {},
};

/**
 * The reader of a run under way, by what its set-up kept. The own one's
 * `read`, `write` and `page` ask its model and add up what they use; `save`
 * keeps the sum with the run and looks at what the others spent meanwhile.
 *
 * @param {{ id: string, setup: { reader?: string } }} run
 * @param {string} orgId
 */
export async function openReader(
  run,
  orgId,
  {
    db = supabaseAdmin,
    ask = askOwnModel,
    mark = markOwnKeyFailing,
    notify = notifySimulationStopped,
  } = {},
) {
  const { reader } = run.setup;
  if (!reader) return OURS;
  const choice = await readChoice(db, orgId);
  // Chosen anew since it was started: it was started for the other one.
  if (!choice?.own || readerId(choice) !== reader) throw new ReaderStop('own_key');
  const { provider, deployment } = choice;
  const model = ownModel(provider, choice.model);
  const key = await readOwnKey(orgId, provider, { db });

  const use = {
    ...{ readUsd: 0, writeUsd: 0, reads: 0, written: 0, inputTokens: 0, outputTokens: 0 },
    // Taken up again after a server stopped: what it spent before counts too.
    ...(run.attempt > 0 && (await usedBefore(db, run.id))),
  };
  let others = await spentUsd(db, orgId, run.id);
  let [asking, dearest, halt] = [0, 0, null];
  const spent = () => use.readUsd + use.writeUsd;

  const call = (kind) => async (question) => {
    if (halt) throw halt;
    // The calls under way may each cost as much as the dearest so far.
    if (others + spent() + asking * dearest >= choice.monthlyUsd)
      throw (halt = new ReaderStop('spending_limit'));
    asking += 1;
    try {
      const { object, usage } = await ownTurn(
        orgId,
        () => {
          if (halt) throw halt;
          return ask(
            {
              provider,
              id: model.id,
              apiKey: key.apiKey,
              endpoint: key.settings.endpoint,
              deployment,
            },
            question,
          );
        },
        // A key out of credit has nothing to wait for.
        (err) => (keyFailureOf(provider, err) ? null : busyOf(err)),
      );
      const usd = ownCostUsd(model, usage);
      dearest = Math.max(dearest, usd);
      use[kind === 'write' ? 'writeUsd' : 'readUsd'] += usd;
      if (kind === 'read') use.reads += 1;
      if (kind === 'write') use.written += 1;
      use.inputTokens += Number(usage?.inputTokens) || 0;
      use.outputTokens += Number(usage?.outputTokens) || 0;
      return { object, usage };
    } catch (err) {
      const failure = keyFailureOf(provider, err);
      if (failure) throw (halt = new ReaderStop('own_key', failure));
      throw err;
    } finally {
      asking -= 1;
    }
  };
  const by = (kind) => ({ modelId: reader, call: call(kind) });
  if (!model || !key?.apiKey) halt = new ReaderStop('own_key', { class: 'unreadable' });

  return {
    reader,
    read: (job) => readAnswer(job, by('read')),
    write: (input) => writeAudience(input, by('write')),
    page: (job) => readPage(job, by('page')),
    /** How the AI agents ask it: their searches, pages and the wording of a task. */
    agent: by('agent'),
    /** What it spent so far, for the run's row; `more` is what came of it. */
    used: (more = {}) => ({ own_usd: spent(), own_use: { ...use, ...more } }),
    async save() {
      const { error } = await db
        .from('simulation_usage')
        .update({ own_usd: spent(), own_use: use })
        .eq('run_id', run.id);
      if (error) logger.warn({ err: error, runId: run.id }, 'own spend not saved');
      others = await spentUsd(db, orgId, run.id);
    },
    /** Tells the Admins why it stopped. Never throws. */
    async told(stop) {
      // A wait that took too long says nothing of the key.
      if (stop.code === 'busy') return;
      const failure = stop.failure;
      // A model the key can't reach says nothing of what else the key is for.
      const covered =
        failure && failure.class !== 'model' && (await mark(orgId, provider, failure, { db }));
      if (covered) return;
      await notify({
        orgId,
        runId: run.id,
        provider,
        reason: stop.code === 'spending_limit' ? 'limit' : (failure?.class ?? 'unreadable'),
      }).catch((err) => logger.error({ err, runId: run.id }, 'admins not told'));
    },
  };
}
