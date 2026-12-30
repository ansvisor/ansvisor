'use server';

import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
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
import type { PredictionDetail, SimulationResults } from '@/lib/simulation/results';

/**
 * Customer simulation (00813): its set-up through the API, which alone
 * writes it, and its latest run read as the person, under row-level security.
 */

type Refusal = 'running' | 'invalid' | 'not_set_up';
const REFUSALS = new Set<unknown>(['running', 'invalid', 'not_set_up'] satisfies Refusal[]);

type ApiResult<T> = { ok: true; data: T } | ReadFailure | { ok: false; failure: Refusal };

/** Calls the API as the person; a failure comes back as a value. */
async function callApi<T>(
  brandId: string,
  path: 'setup' | 'runs' | 'results' | `predictions/${string}`,
  method: 'GET' | 'PUT' | 'POST',
  body?: unknown,
): Promise<ApiResult<T>> {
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
    if (REFUSALS.has(data.code)) return { ok: false, failure: data.code as Refusal };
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
  return read.ok ? { ok: true, setup: read.data } : { ok: false, failure: read.failure };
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

export type StartFailure = ApiFailure | Refusal;
export type StartSimulationResult =
  | { ok: true; runId: string }
  | { ok: false; failure: StartFailure };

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
