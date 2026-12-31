'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import type { DemandLevel } from '@/lib/prompt-demand';
import { readPromptDemandLevels } from '@/lib/action-center/prompt-demand';
import { assertWritable } from '@/lib/subscription-guard';
import {
  NO_ANSWER,
  apiFailure,
  isTransientStatus,
  type ApiFailure,
  type ReadFailure,
} from '@/lib/api-failure';
import type {
  RunStatus,
  SimulationChoice,
  SimulationRun,
  SimulationSetup,
} from '@/lib/simulation/setup';
import type { Customer, CustomerGroup, CustomerGroups } from '@/lib/simulation/customers';
import type { HistoryAsk, HistoryPage } from '@/lib/simulation/history';
import type { FunnelStage } from '@/lib/funnel-stages';
import type { Journey, JourneyResult } from '@/lib/simulation/journey';
import type { DownloadPart } from '@/lib/simulation/download';
import type {
  Comparison,
  PredictionDetail,
  SavedTry,
  SimulationResults,
  TriedPrompt,
} from '@/lib/simulation/results';
import { whatIfQuery, type WhatIf, type WhatIfChoice } from '@/lib/simulation/what-if';

/**
 * Customer simulation (00813): its set-up through the API, which alone
 * writes it, and its latest run read as the person, under row-level security.
 */

type Refusal = 'running' | 'invalid' | 'not_set_up' | 'limit';
/** Why customers aren't saved: someone else changed them, or they are gone. */
type CustomersRefusal = 'invalid' | 'changed' | 'not_found';
/** Why a try isn't kept: the result has as many as it can. */
type TryRefusal = 'invalid' | 'not_found' | 'full';
const REFUSALS = new Set<unknown>([
  'running',
  'invalid',
  'not_set_up',
  'limit',
  'changed',
  'not_found',
  'full',
] satisfies (Refusal | CustomersRefusal | TryRefusal)[]);

type ApiResult<T, R> = { ok: true; data: T } | ReadFailure | { ok: false; failure: R };

/** Calls the API as the person; a failure comes back as a value. */
async function callApi<T, R extends Refusal | CustomersRefusal | TryRefusal = Refusal>(
  brandId: string,
  path:
    | 'setup'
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
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  body?: unknown,
): Promise<ApiResult<T, R>> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/simulations/${encodeURIComponent(brandId)}/${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: data as T };
    if (REFUSALS.has(data.code)) return { ok: false, failure: data.code as R };
    return {
      ok: false,
      failure: apiFailure(res.status, data),
      retryable: isTransientStatus(res.status),
    };
  } catch {
    return NO_ANSWER;
  }
}

export type SetupRead = { ok: true; setup: SimulationSetup } | { ok: false; failure: string };

/** What the set-up screen shows. For admins and managers. */
export async function getSimulationSetup(brandId: string): Promise<SetupRead> {
  const read = await callApi<SimulationSetup>(brandId, 'setup', 'GET');
  if (!read.ok) return { ok: false, failure: read.failure };
  const { prompts } = read.data;
  // Demand only helps to choose: without it the set-up still works.
  const levels = await createClient()
    .then((supabase) =>
      readPromptDemandLevels(
        supabase,
        brandId,
        prompts.map((p) => p.id),
      ),
    )
    .catch(() => null);
  return {
    ok: true,
    setup: { ...read.data, prompts: prompts.map((p) => ({ ...p, demand: levels?.get(p.id) })) },
  };
}

/** The brand's latest run; null before the first. Throws when it can't be read. */
export async function getSimulationRun(brandId: string): Promise<SimulationRun | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('simulation_runs')
    .select('id, status, error, answers_total, answers_read, finished_at')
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
        finishedAt: data.finished_at,
      }
    : null;
}

/** The latest finished run's results. Throws when they can't be read. */
export async function getSimulationResults(brandId: string): Promise<SimulationResults> {
  const read = await callApi<SimulationResults>(brandId, 'results', 'GET');
  if (!read.ok) throw new Error(`simulation results: ${read.failure}`);
  return read.data;
}

/** The latest run against the one before it; null without one. Throws when it can't be read. */
export async function getSimulationComparison(brandId: string): Promise<Comparison | null> {
  const read = await callApi<Comparison | null>(brandId, 'results/before', 'GET');
  if (!read.ok) throw new Error(`simulation comparison: ${read.failure}`);
  return read.data;
}

/** These prompts' Demand, for a file; one without is left out. Files are made without it too. */
export async function getSimulationDemand(
  brandId: string,
  promptIds: string[],
): Promise<Record<string, DemandLevel>> {
  try {
    const supabase = await createClient();
    return Object.fromEntries(await readPromptDemandLevels(supabase, brandId, promptIds));
  } catch {
    return {};
  }
}

export interface JourneySide {
  /** One for each text. */
  steps: FunnelStage[];
  /** By the tracked prompt's id. */
  results: Record<string, JourneyResult>;
  averages: Journey['averages'];
}

/** The steps of these questions and the tracked ones' latest results. Throws when they can't be read. */
export async function getSimulationJourney(
  brandId: string,
  texts: string[],
  promptIds: string[],
): Promise<JourneySide> {
  const query = new URLSearchParams([
    // They travel in the address: the start of a question tells its step.
    ...texts.map((text) => ['text', text.slice(0, 150)]),
    ...promptIds.map((id) => ['prompt', id]),
  ]);
  const read = await callApi<JourneySide>(brandId, `journey?${query}`, 'GET');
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
  const query = new URLSearchParams({
    from: String(from),
    ...(search && { search: search.slice(0, 200) }),
    ...(topic && { topic }),
    ...(limit && { limit: String(limit) }),
  });
  const read = await callApi<HistoryPage>(brandId, `history?${query}`, 'GET');
  if (!read.ok) throw new Error(`simulation history: ${read.failure}`);
  return read.data;
}

/** Every simulated prompt to switch between, by topic. Throws when they can't be read. */
export async function getSimulatedPrompts(brandId: string): Promise<TriedPrompt[]> {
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

/** Saves the choices and starts a run on them, in the background. */
export async function startSimulation(
  brandId: string,
  choice: SimulationChoice,
): Promise<StartSimulationResult> {
  await assertWritable({ brandId });
  const saved = await callApi(brandId, 'setup', 'PUT', choice);
  if (!saved.ok) return { ok: false, failure: saved.failure };
  const started = await callApi<{ runId: string }>(brandId, 'runs', 'POST');
  return started.ok
    ? { ok: true, runId: started.data.runId }
    : { ok: false, failure: started.failure };
}
