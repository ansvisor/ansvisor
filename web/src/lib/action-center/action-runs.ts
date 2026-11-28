import type { createClient } from '@/lib/supabase/server';

type Client = Awaited<ReturnType<typeof createClient>>;

/** The newest runs an action's Overview lists; older ones stay in its History. */
export const ACTION_RUNS_SHOWN = 5;

/** An agent run's states (chat_agent_runs.status); `started` is a Run with Chat. */
export type ActionRunStatus =
  | 'queued'
  | 'running'
  | 'needs_you'
  | 'done'
  | 'failed'
  | 'stopped'
  | 'skipped'
  | 'paused_cap'
  | 'started';

/**
 * A run on an action (UX audit UX-13): Run agent's, or Run with Chat's, so
 * what a click started stays on the action after its toast has gone.
 */
export interface ActionRun {
  id: string;
  kind: 'agent' | 'chat';
  /** The agent's name; null for Run with Chat or a deleted agent. */
  agent: string | null;
  status: ActionRunStatus;
  /** When it was asked for. */
  at: string;
  /** Its chat, when the reader may open it; null while it waits or when it isn't theirs. */
  href: string | null;
}

interface AgentRunRow {
  id: string;
  status: string;
  queued_at: string;
  chat_agents: { name: string } | { name: string }[] | null;
}

interface ChatStartRow {
  id: string;
  created_at: string;
  data: { conversation_id?: unknown } | null;
}

const STATUSES: ActionRunStatus[] = [
  'queued',
  'running',
  'needs_you',
  'done',
  'failed',
  'stopped',
  'skipped',
  'paused_cap',
];

function agentName(row: AgentRunRow): string | null {
  const agent = Array.isArray(row.chat_agents) ? row.chat_agents[0] : row.chat_agents;
  return agent?.name ?? null;
}

/**
 * The action's runs, newest first and at most ACTION_RUNS_SHOWN: agent
 * runs and Run with Chat's starts, each with its chat where the reader may
 * open it. `chats` maps a chat's id to the agent run it belongs to (null
 * for Run with Chat's), only for the chats the reader can read.
 */
export function actionRunsFrom(
  agentRuns: AgentRunRow[],
  chatStarts: ChatStartRow[],
  chats: { id: string; agent_run_id: string | null }[],
): ActionRun[] {
  const chatOfRun = new Map<string, string>();
  const readable = new Set<string>();
  for (const chat of chats) {
    readable.add(chat.id);
    if (chat.agent_run_id) chatOfRun.set(chat.agent_run_id, chat.id);
  }
  const runs: ActionRun[] = [
    ...agentRuns.map((row): ActionRun => {
      const chat = chatOfRun.get(row.id);
      return {
        id: row.id,
        kind: 'agent',
        agent: agentName(row),
        status: STATUSES.includes(row.status as ActionRunStatus)
          ? (row.status as ActionRunStatus)
          : 'queued',
        at: row.queued_at,
        href: chat ? `/dashboard/chat/${chat}` : null,
      };
    }),
    ...chatStarts.map((row): ActionRun => {
      const chat = row.data?.conversation_id;
      return {
        id: row.id,
        kind: 'chat',
        agent: null,
        status: 'started',
        at: row.created_at,
        href: typeof chat === 'string' && readable.has(chat) ? `/dashboard/chat/${chat}` : null,
      };
    }),
  ];
  return runs.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, ACTION_RUNS_SHOWN);
}

/**
 * Reads an action's runs as the person: their agents' runs on it (the
 * runs' own policy keeps them to the agents they can see) and its Run with
 * Chat starts, then which of their chats they can open. Best effort: a
 * read that fails lists nothing rather than failing the drawer.
 */
export async function readActionRuns(
  supabase: Client,
  brandId: string,
  actionId: string,
): Promise<ActionRun[]> {
  try {
    const [runsRes, startsRes] = await Promise.all([
      supabase
        .from('chat_agent_runs')
        .select('id, status, queued_at, chat_agents(name)')
        .eq('brand_id', brandId)
        .eq('action_id', actionId)
        .order('queued_at', { ascending: false })
        .limit(ACTION_RUNS_SHOWN),
      supabase
        .from('action_events')
        .select('id, created_at, data')
        .eq('action_id', actionId)
        .eq('event', 'chat_started')
        .order('created_at', { ascending: false })
        .limit(ACTION_RUNS_SHOWN),
    ]);
    if (runsRes.error || startsRes.error) {
      console.error(
        '[actions] could not read the action’s runs:',
        runsRes.error?.message ?? startsRes.error?.message,
      );
      return [];
    }
    const agentRuns = (runsRes.data ?? []) as unknown as AgentRunRow[];
    const chatStarts = (startsRes.data ?? []) as ChatStartRow[];
    const runIds = agentRuns.map((run) => run.id);
    const chatIds = chatStarts
      .map((start) => start.data?.conversation_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    const [byRun, byId] = await Promise.all([
      runIds.length
        ? supabase
            .from('chat_conversations')
            .select('id, agent_run_id')
            .in('agent_run_id', runIds)
            .is('deleted_at', null)
        : Promise.resolve({ data: [], error: null }),
      chatIds.length
        ? supabase
            .from('chat_conversations')
            .select('id, agent_run_id')
            .in('id', chatIds)
            .is('deleted_at', null)
        : Promise.resolve({ data: [], error: null }),
    ]);
    // Without the chats, the runs still list, only without their links.
    const chats = [
      ...((byRun.error ? [] : (byRun.data ?? [])) as { id: string; agent_run_id: string | null }[]),
      ...((byId.error ? [] : (byId.data ?? [])) as { id: string; agent_run_id: string | null }[]),
    ];
    return actionRunsFrom(agentRuns, chatStarts, chats);
  } catch (err) {
    console.error('[actions] could not read the action’s runs:', err);
    return [];
  }
}
