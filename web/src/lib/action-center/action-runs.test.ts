import { describe, expect, it } from 'vitest';
import { ACTION_RUNS_SHOWN, actionRunsFrom } from './action-runs';

const run = (id: string, at: string, status = 'done', name: string | null = 'Win-back') => ({
  id,
  status,
  queued_at: at,
  chat_agents: name ? { name } : null,
});
const start = (id: string, at: string, conversation: string | null) => ({
  id,
  created_at: at,
  data: conversation ? { conversation_id: conversation } : {},
});

describe('actionRunsFrom', () => {
  it('lists agent runs and Run with Chat starts, newest first', () => {
    const runs = actionRunsFrom(
      [run('r1', '2026-11-20T10:00:00Z'), run('r2', '2026-11-22T10:00:00Z', 'queued')],
      [start('e1', '2026-11-21T10:00:00Z', 'c-chat')],
      [{ id: 'c-chat', agent_run_id: null }],
    );
    expect(runs.map((r) => [r.id, r.kind, r.status])).toEqual([
      ['r2', 'agent', 'queued'],
      ['e1', 'chat', 'started'],
      ['r1', 'agent', 'done'],
    ]);
  });

  it('links a run to its chat only when the reader can read that chat', () => {
    const runs = actionRunsFrom(
      [run('r1', '2026-11-20T10:00:00Z'), run('r2', '2026-11-21T10:00:00Z')],
      [start('e1', '2026-11-22T10:00:00Z', 'c-other')],
      [{ id: 'c1', agent_run_id: 'r1' }],
    );
    const byId = Object.fromEntries(runs.map((r) => [r.id, r.href]));
    expect(byId).toEqual({ r1: '/dashboard/chat/c1', r2: null, e1: null });
  });

  it('keeps a deleted agent’s run, without a name, and an unknown status as queued', () => {
    const [only] = actionRunsFrom([run('r1', '2026-11-20T10:00:00Z', 'weird', null)], [], []);
    expect(only).toMatchObject({ agent: null, status: 'queued', kind: 'agent' });
  });

  it('reads an embedded agent given as a list', () => {
    const [only] = actionRunsFrom(
      [{ ...run('r1', '2026-11-20T10:00:00Z'), chat_agents: [{ name: 'Gap filler' }] }],
      [],
      [],
    );
    expect(only.agent).toBe('Gap filler');
  });

  it('shows at most the newest few', () => {
    const many = Array.from({ length: ACTION_RUNS_SHOWN + 3 }, (_, i) =>
      run(`r${i}`, new Date(Date.UTC(2026, 10, 1 + i)).toISOString()),
    );
    const runs = actionRunsFrom(many, [], []);
    expect(runs).toHaveLength(ACTION_RUNS_SHOWN);
    expect(runs[0].id).toBe(`r${ACTION_RUNS_SHOWN + 2}`);
  });
});
