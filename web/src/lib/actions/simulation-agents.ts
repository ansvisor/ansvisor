'use server';

import { getSimulationBasis } from '@/lib/actions/simulation';
import type { ApiFailure } from '@/lib/api-failure';
import type { StoppedCode } from '@/lib/simulation/access';
import { MAX_TASK } from '@/lib/simulation/agents';
import type {
  AgentRun,
  AgentSetup,
  AgentTask,
  ChosenBehaviours,
  NewBehaviour,
  OwnBehaviour,
  TaskKind,
  WordedTask,
} from '@/lib/simulation/agents';
import type {
  AgentPageResult,
  AgentResult,
  AgentResults,
  AgentWhatIf,
  TryKey,
} from '@/lib/simulation/agent-results';
import { callSimulationApi, type ApiMethod } from '@/lib/simulation/call-api';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';

/**
 * Customer simulation's AI agents (00836), all through the API: it alone reads
 * and writes their tables, and checks the brand, the role and the switch.
 */

type Refusal =
  | 'running'
  | 'invalid'
  | 'limit'
  // No search is set up on this server.
  | 'search'
  // Too many tasks without a result today.
  | 'no_model'
  | 'daily_limit'
  // Or in 30 days (the set-up's pausedUntil).
  | 'monthly_limit'
  | 'own_key'
  | 'spending_limit'
  // As many own behaviours as a brand keeps.
  | 'full'
  | StoppedCode;
const REFUSALS = new Set<unknown>([
  'running',
  'invalid',
  'limit',
  'search',
  'no_model',
  'daily_limit',
  'monthly_limit',
  'own_key',
  'spending_limit',
  'full',
  'not_open',
  'free_ended',
  'used_up',
] satisfies Refusal[]);

const callApi = <T>(
  brandId: string,
  path:
    | 'setup'
    | `kind?${string}`
    | 'tasks'
    | 'behaviours'
    | `behaviours/${string}`
    | 'runs'
    | 'run'
    | `results${string}`
    | `page?${string}`,
  method: ApiMethod,
  body?: unknown,
) => callSimulationApi<T, Refusal>('simulation-agents', REFUSALS, brandId, path, method, body);

export type AgentFailure = ApiFailure | Refusal;
type Result<T> = ({ ok: true } & T) | { ok: false; failure: AgentFailure };

/** What the set-up screen shows. For admins and managers. */
export async function getAgentSetup(brandId: string): Promise<Result<{ setup: AgentSetup }>> {
  const read = await callApi<AgentSetup>(brandId, 'setup', 'GET');
  if (!read.ok) return { ok: false, failure: read.failure };
  const { prompts } = read.data;
  const bases = await getSimulationBasis(
    brandId,
    prompts.map((p) => p.id),
  );
  return {
    ok: true,
    setup: { ...read.data, prompts: prompts.map((p) => ({ ...p, basis: bases[p.id] })) },
  };
}

/** How the brand's latest run stands; null before the first. Throws when it can't be read. */
export async function getAgentRun(brandId: string): Promise<AgentRun | null> {
  const read = await callApi<{ run: AgentRun | null }>(brandId, 'run', 'GET');
  if (!read.ok) throw new Error(read.failure);
  return read.data.run;
}

/** What a task written by hand looks like, for a first pick. Null when it can't be told. */
export async function getTaskKind(brandId: string, text: string): Promise<TaskKind | null> {
  const query = new URLSearchParams({ text: text.slice(0, MAX_TASK) });
  const read = await callApi<{ kind: TaskKind }>(brandId, `kind?${query}`, 'GET');
  return read.ok ? read.data.kind : null;
}

/** These tracked prompts worded as tasks; in their own words where that fails. */
export async function wordAgentTasks(
  brandId: string,
  prompts: string[],
): Promise<Result<{ tasks: WordedTask[] }>> {
  await assertWritable({ brandId });
  const worded = await callApi<{ tasks: WordedTask[] }>(brandId, 'tasks', 'POST', { prompts });
  return worded.ok
    ? { ok: true, tasks: worded.data.tasks }
    : { ok: false, failure: worded.failure };
}

/** Adds a behaviour of the brand's own. */
export async function addAgentBehaviour(
  brandId: string,
  behaviour: NewBehaviour,
): Promise<Result<{ behaviour: OwnBehaviour }>> {
  await assertWritable({ brandId });
  const added = await callApi<OwnBehaviour>(brandId, 'behaviours', 'POST', behaviour);
  return added.ok ? { ok: true, behaviour: added.data } : { ok: false, failure: added.failure };
}

/** Takes an own behaviour away; results it is in keep it. */
export async function deleteAgentBehaviour(brandId: string, id: string): Promise<Result<object>> {
  await assertWritable({ brandId });
  const gone = await callApi(brandId, `behaviours/${encodeURIComponent(id)}`, 'DELETE');
  return gone.ok ? { ok: true } : { ok: false, failure: gone.failure };
}

/** Keeps which behaviours are on, and starts a run of these tasks with them in the background. */
export async function startAgents(
  brandId: string,
  behaviours: ChosenBehaviours,
  tasks: AgentTask[],
): Promise<Result<{ runId: string }>> {
  await assertWritable({ brandId });
  const saved = await callApi(brandId, 'behaviours', 'PUT', behaviours);
  if (!saved.ok) return { ok: false, failure: saved.failure };
  const started = await callApi<{ runId: string }>(brandId, 'runs', 'POST', { tasks });
  return started.ok
    ? { ok: true, runId: started.data.runId }
    : { ok: false, failure: started.failure };
}

/**
 * The tasks of the latest finished run, or of the one asked for; null before
 * the first. Throws when it can't be read.
 */
export async function getAgentResults(
  brandId: string,
  runId?: string,
): Promise<AgentResults | null> {
  const query = runId ? `?run=${encodeURIComponent(runId)}` : '';
  const read = await callApi<{ results: AgentResults | null }>(brandId, `results${query}`, 'GET');
  if (!read.ok) throw new Error(read.failure);
  const { results } = read.data;
  if (!results) return null;
  const [bases, made] = await Promise.all([
    getSimulationBasis(
      brandId,
      results.tasks.map((task) => task.promptId),
    ),
    madeActions(brandId),
  ]);
  return { ...results, bases, made };
}

/** The actions made of suggestions so far, by `actionKey`; none when they can't be read. */
async function madeActions(brandId: string): Promise<Record<string, string>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('actions')
    .select('id, dedup_key')
    .eq('brand_id', brandId)
    .like('dedup_key', 'manual:simulation:%')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) console.error('Reading the actions made of suggestions failed:', error.message);
  return Object.fromEntries(
    (data ?? []).map(({ id, dedup_key: key }) => [key.slice('manual:'.length), id]),
  );
}

/** One page over its prompts' latest results. Throws when it can't be read. */
export async function getAgentPage(brandId: string, url: string): Promise<AgentPageResult> {
  const read = await callApi<AgentPageResult>(
    brandId,
    `page?${new URLSearchParams({ url })}`,
    'GET',
  );
  if (!read.ok) throw new Error(read.failure);
  const bases = await getSimulationBasis(
    brandId,
    read.data.tasks.map((task) => task.promptId),
  );
  return { ...read.data, bases };
}

/** One task's result. Throws when it can't be read. */
export async function getAgentResult(brandId: string, id: string): Promise<AgentResult> {
  const read = await callApi<AgentResult>(brandId, `results/${encodeURIComponent(id)}`, 'GET');
  if (!read.ok) throw new Error(read.failure);
  return read.data;
}

/**
 * The same tries with these changes made on the brand's side. Nothing is
 * searched or used. Throws when it can't be worked out.
 */
export async function tryAgentChanges(
  brandId: string,
  id: string,
  changes: TryKey[],
): Promise<AgentWhatIf> {
  const read = await callApi<AgentWhatIf>(
    brandId,
    `results/${encodeURIComponent(id)}/what-if?on=${encodeURIComponent(changes.join(','))}`,
    'GET',
  );
  if (!read.ok) throw new Error(read.failure);
  return read.data;
}
