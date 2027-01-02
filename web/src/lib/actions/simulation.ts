'use server';

import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import type { ApiFailure } from '@/lib/api-failure';
import { callSimulationApi, type ApiMethod } from '@/lib/simulation/call-api';
import type {
  RunStatus,
  SimulationChoice,
  SimulationRun,
  SimulationSetup,
} from '@/lib/simulation/setup';
import type { Customer, CustomerGroup, CustomerGroups } from '@/lib/simulation/customers';
import type { HistoryAsk, HistoryPage } from '@/lib/simulation/history';
import type { ReaderChoice } from '@/lib/simulation/reader';
import { journeyQuery, type JourneySide } from '@/lib/simulation/journey';
import type { DownloadPart } from '@/lib/simulation/download';
import type {
  Comparison,
  PredictionDetail,
  SavedTry,
  SimulationResults,
  TriedPrompt,
} from '@/lib/simulation/results';
import type { StoppedCode } from '@/lib/simulation/access';
import { levelOf, type BasisById } from '@/lib/simulation/basis';
import { readPromptBasis } from '@/lib/simulation/read-basis';
import { simulationOpen } from '@/lib/simulation/read-access';
import { isEarly, sampleIfEarly } from '@/lib/simulation/read-sample';
import {
  sampleBases,
  sampleCustomers,
  sampleHistory,
  samplePrediction,
  sampleResults,
  sampleSetup,
  sampleTried,
  sampleWhatIf,
} from '@/lib/simulation/sample';
import { whatIfQuery, type WhatIf, type WhatIfChoice } from '@/lib/simulation/what-if';

/**
 * Customer simulation (00813): its set-up through the API, which alone
 * writes it, and its latest run read as the person, under row-level security.
 */

type Refusal =
  | 'running'
  | 'invalid'
  | 'not_set_up'
  | 'limit'
  // No model to read with on this server.
  | 'no_model'
  // The workspace may not use the simulation, or not start one (lib/simulation/access.ts).
  | StoppedCode
  // On the workspace's own AI key.
  | 'own_key'
  | 'spending_limit'
  | 'try_first';
/** Why customers aren't saved: someone else changed them, or they are gone. */
type CustomersRefusal = 'invalid' | 'changed' | 'not_found' | StoppedCode;
/** Why a try isn't kept: the result has as many as it can. */
type TryRefusal = 'invalid' | 'not_found' | 'full';
const REFUSALS = new Set<unknown>([
  'running',
  'invalid',
  'not_set_up',
  'limit',
  'no_model',
  'not_open',
  'free_ended',
  'used_up',
  'own_key',
  'spending_limit',
  'try_first',
  'changed',
  'not_found',
  'full',
] satisfies (Refusal | CustomersRefusal | TryRefusal)[]);

/** Calls the API as the person; a failure comes back as a value. */
const callApi = <T, R extends Refusal | CustomersRefusal | TryRefusal = Refusal>(
  brandId: string,
  path:
    | 'setup'
    | 'reader'
    | 'runs'
    | 'results'
    | 'customers'
    | `history?${string}`
    | 'history/prompts'
    | 'results/before'
    | `journey?${string}`
    | `predictions/${string}`
    | `customers/${string}`
    | `tries/${string}`
    | `runs/${string}/download?from=${number}`,
  method: ApiMethod,
  body?: unknown,
) => callSimulationApi<T, R>('simulations', REFUSALS, brandId, path, method, body);

export type SetupRead = { ok: true; setup: SimulationSetup } | { ok: false; failure: string };

/** What the set-up screen shows. For admins and managers. */
export async function getSimulationSetup(brandId: string): Promise<SetupRead> {
  const early = await sampleIfEarly();
  if (early) return { ok: true, setup: sampleSetup(early.w, early.now) };
  const read = await callApi<SimulationSetup>(brandId, 'setup', 'GET');
  if (!read.ok) return { ok: false, failure: read.failure };
  const { prompts } = read.data;
  const bases = await getSimulationBasis(
    brandId,
    prompts.map((p) => p.promptId),
  );
  return {
    ok: true,
    setup: {
      ...read.data,
      prompts: prompts.map((p) => {
        const basis = bases[p.promptId];
        return { ...p, basis, demand: levelOf(basis) };
      }),
    },
  };
}

/** The brand's latest run; null before the first, or where the simulation isn't open. Throws when it can't be read. */
export async function getSimulationRun(brandId: string): Promise<SimulationRun | null> {
  if (await isEarly()) return null;
  if (!(await simulationOpen())) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('simulation_runs')
    .select('id, status, error, in_line, answers_total, answers_read, finished_at')
    .eq('brand_id', brandId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data
    ? {
        id: data.id,
        status: data.status as RunStatus,
        error: data.error,
        answersTotal: data.answers_total,
        answersRead: data.answers_read,
        inLine: data.in_line,
        finishedAt: data.finished_at,
      }
    : null;
}

/** The latest finished run's results. Throws when they can't be read. */
export async function getSimulationResults(brandId: string): Promise<SimulationResults> {
  const early = await sampleIfEarly();
  if (early) return sampleResults(early.w, early.now);
  const read = await callApi<SimulationResults>(brandId, 'results', 'GET');
  if (!read.ok) throw new Error(`simulation results: ${read.failure}`);
  const bases = await getSimulationBasis(
    brandId,
    read.data.rows.map((r) => r.promptId),
  );
  return { ...read.data, bases };
}

/** The latest run against the one before it; null without one. Throws when it can't be read. */
export async function getSimulationComparison(brandId: string): Promise<Comparison | null> {
  if (await isEarly()) return null;
  const read = await callApi<Comparison | null>(brandId, 'results/before', 'GET');
  if (!read.ok) throw new Error(`simulation comparison: ${read.failure}`);
  return read.data;
}

/**
 * What says these prompts are really asked: their source and Demand. It only
 * helps to choose and to weigh, so the page and its files work without it.
 */
export async function getSimulationBasis(
  brandId: string,
  /** Null for a prompt deleted since. */
  promptIds: (string | null)[],
): Promise<BasisById> {
  if (await isEarly()) return sampleBases();
  try {
    return await readPromptBasis(await createClient(), brandId, promptIds);
  } catch (error) {
    console.error('Reading what the prompts are based on failed:', error);
    return {};
  }
}

/** The steps of these questions and the tracked ones' latest results in one country. Throws when they can't be read. */
export async function getSimulationJourney(
  brandId: string,
  texts: string[],
  promptIds: string[],
  region: string,
): Promise<JourneySide> {
  const read = await callApi<JourneySide>(
    brandId,
    `journey?${journeyQuery(texts, promptIds, region)}`,
    'GET',
  );
  if (!read.ok) throw new Error(`simulation journey: ${read.failure}`);
  return read.data;
}

/** The simulated prompts from `from` on. Throws when they can't be read. */
export async function getSimulationHistory(
  brandId: string,
  { search, topic }: HistoryAsk,
  from = 0,
  limit?: number,
): Promise<HistoryPage> {
  const early = await sampleIfEarly();
  if (early) return sampleHistory({ search, topic }, early.w, early.now);
  const query = new URLSearchParams({
    from: String(from),
    ...(search && { search: search.slice(0, 200) }),
    ...(topic && { topic }),
    ...(limit && { limit: String(limit) }),
  });
  const read = await callApi<HistoryPage>(brandId, `history?${query}`, 'GET');
  if (!read.ok) throw new Error(`simulation history: ${read.failure}`);
  const bases = await getSimulationBasis(
    brandId,
    read.data.rows.map((r) => r.promptId),
  );
  return { ...read.data, bases };
}

/** Every simulated prompt to switch between, by topic. Throws when they can't be read. */
export async function getSimulatedPrompts(brandId: string): Promise<TriedPrompt[]> {
  const early = await sampleIfEarly();
  if (early) return sampleTried(early.w, early.now);
  const read = await callApi<TriedPrompt[]>(brandId, 'history/prompts', 'GET');
  if (!read.ok) throw new Error(`simulated prompts: ${read.failure}`);
  return read.data;
}

export type PredictionRead = { ok: true; prediction: PredictionDetail } | { ok: false };

/** One question on one platform in detail. */
export async function getSimulationPrediction(
  brandId: string,
  id: string,
): Promise<PredictionRead> {
  const early = await sampleIfEarly();
  if (early) {
    const prediction = samplePrediction(id, early.w, early.now);
    return prediction ? { ok: true, prediction } : { ok: false };
  }
  const path = `predictions/${encodeURIComponent(id)}` as const;
  const read = await callApi<PredictionDetail>(brandId, path, 'GET');
  return read.ok ? { ok: true, prediction: read.data } : { ok: false };
}

/** The same customers with the answers changed; nothing is kept. Null when it can't be worked out. */
export async function getSimulationWhatIf(
  brandId: string,
  id: string,
  choice: WhatIfChoice,
): Promise<WhatIf | null> {
  const early = await sampleIfEarly();
  if (early) return sampleWhatIf(id, choice, early.w, early.now);
  const path = `predictions/${encodeURIComponent(id)}/what-if?${whatIfQuery(choice)}` as const;
  const read = await callApi<WhatIf>(brandId, path, 'GET');
  return read.ok ? read.data : null;
}

export type TryFailure = ApiFailure | TryRefusal;

/** Keeps a try; the API works its result out itself. */
export async function saveSimulationTry(
  brandId: string,
  id: string,
  choice: WhatIfChoice,
): Promise<{ ok: true; saved: SavedTry } | { ok: false; failure: TryFailure }> {
  await assertWritable({ brandId });
  const path = `predictions/${encodeURIComponent(id)}/tries` as const;
  const kept = await callApi<SavedTry, TryRefusal>(brandId, path, 'POST', choice);
  return kept.ok ? { ok: true, saved: kept.data } : { ok: false, failure: kept.failure };
}

/** Takes a saved try away. One already gone is as good. */
export async function deleteSimulationTry(
  brandId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; failure: TryFailure }> {
  await assertWritable({ brandId });
  const path = `tries/${encodeURIComponent(id)}` as const;
  const gone = await callApi<unknown, TryRefusal>(brandId, path, 'DELETE');
  return gone.ok || gone.failure === 'not_found'
    ? { ok: true }
    : { ok: false, failure: gone.failure };
}

/** One part of a finished run, for a download. Throws when it can't be read. */
export async function getSimulationDownload(
  brandId: string,
  runId: string,
  from: number,
): Promise<DownloadPart> {
  const path = `runs/${encodeURIComponent(runId)}/download?from=${from}` as const;
  const read = await callApi<DownloadPart>(brandId, path, 'GET');
  if (!read.ok) throw new Error(`simulation download: ${read.failure}`);
  return read.data;
}

/** The invented customers, for admins and managers. Throws when they can't be read. */
export async function getSimulationCustomers(brandId: string): Promise<CustomerGroups> {
  const early = await sampleIfEarly();
  if (early) return sampleCustomers(early.w);
  const read = await callApi<CustomerGroups>(brandId, 'customers', 'GET');
  if (!read.ok) throw new Error(`simulation customers: ${read.failure}`);
  return read.data;
}

export type CustomersFailure = ApiFailure | CustomersRefusal;

/** Saves one group's customers; `version` is the one they were changed from. */
export async function saveSimulationCustomers(
  brandId: string,
  groupId: string,
  change: { personas: Customer[]; version: string },
): Promise<{ ok: true; group: CustomerGroup } | { ok: false; failure: CustomersFailure }> {
  await assertWritable({ brandId });
  const path = `customers/${encodeURIComponent(groupId)}` as const;
  const saved = await callApi<CustomerGroup, CustomersRefusal>(brandId, path, 'PUT', change);
  return saved.ok ? { ok: true, group: saved.data } : { ok: false, failure: saved.failure };
}

/** Deletes one group's customers: the next simulation invents them anew. */
export async function forgetSimulationCustomers(
  brandId: string,
  groupId: string,
): Promise<{ ok: true } | { ok: false; failure: CustomersFailure }> {
  await assertWritable({ brandId });
  const path = `customers/${encodeURIComponent(groupId)}` as const;
  const gone = await callApi<unknown, CustomersRefusal>(brandId, path, 'DELETE');
  return gone.ok ? { ok: true } : { ok: false, failure: gone.failure };
}

export type StartFailure = ApiFailure | Refusal;
export type StartSimulationResult =
  | { ok: true; runId: string }
  | { ok: false; failure: StartFailure };

/** Starts a run on these choices alone: what the set-up keeps stays as it is. */
export async function startQuickSimulation(
  brandId: string,
  choice: SimulationChoice,
): Promise<StartSimulationResult> {
  await assertWritable({ brandId });
  const started = await callApi<{ runId: string }>(brandId, 'runs', 'POST', choice);
  return started.ok
    ? { ok: true, runId: started.data.runId }
    : { ok: false, failure: started.failure };
}

/** Chooses whose AI model reads the workspace's simulations. The API takes it from Admins only. */
export async function saveSimulationReader(
  brandId: string,
  choice: ReaderChoice,
): Promise<{ ok: true } | { ok: false; failure: StartFailure }> {
  await assertWritable({ brandId });
  const saved = await callApi(brandId, 'reader', 'PUT', choice);
  return saved.ok ? { ok: true } : { ok: false, failure: saved.failure };
}

/**
 * Saves the choices and starts a run on them, in the background; with `only`,
 * on that one of the prompts: a try on the workspace's own AI key.
 */
export async function startSimulation(
  brandId: string,
  choice: SimulationChoice,
  only?: string,
): Promise<StartSimulationResult> {
  await assertWritable({ brandId });
  const saved = await callApi(brandId, 'setup', 'PUT', choice);
  if (!saved.ok) return { ok: false, failure: saved.failure };
  const started = await callApi<{ runId: string }>(
    brandId,
    'runs',
    'POST',
    only ? { ...choice, prompts: [only] } : undefined,
  );
  return started.ok
    ? { ok: true, runId: started.data.runId }
    : { ok: false, failure: started.failure };
}
