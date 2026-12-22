// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Each table's answer, and every filter a query was given. */
const answers: Record<string, { data?: unknown; error?: unknown; count?: number }> = {};
const calls: { table: string; ops: [string, unknown[]][] }[] = [];
const rpc = vi.fn();

function query(table: string) {
  const call = { table, ops: [] as [string, unknown[]][] };
  calls.push(call);
  const builder: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'in', 'gte', 'lte', 'order', 'limit']) {
    builder[op] = (...args: unknown[]) => {
      call.ops.push([op, args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => void) => {
    const head = call.ops.some(
      ([op, args]) => op === 'select' && (args[1] as { head?: boolean })?.head,
    );
    const answer = answers[head ? `${table}:count` : table] ?? { data: [] };
    resolve({
      data: answer.data ?? null,
      error: answer.error ?? null,
      count: answer.count ?? null,
    });
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ from: query, rpc }),
}));

import { getThisMonthWork } from './insights-this-month';

const BRAND = '11111111-1111-4111-8111-111111111111';
const RANGE = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-18T12:00:00.000Z' };

beforeEach(() => {
  for (const key of Object.keys(answers)) delete answers[key];
  calls.length = 0;
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [], error: null });
});

describe('getThisMonthWork', () => {
  it('refuses input that is not a brand and a range', async () => {
    expect(await getThisMonthWork('nope', RANGE)).toEqual({ ok: false });
    expect(await getThisMonthWork(BRAND, { from: 'x', to: RANGE.to })).toEqual({ ok: false });
    expect(calls).toHaveLength(0);
  });

  it('reads the brand’s month and who did each action', async () => {
    answers.actions = {
      data: [
        {
          id: 'a1',
          action_no: 1,
          brand_no: 1,
          kind: 'prompt_improve',
          category: 'growth',
          payload: {},
          completed_at: '2026-12-10T10:00:00Z',
          position_outcome: null,
          validation: null,
        },
        {
          id: 'a2',
          action_no: 2,
          brand_no: 2,
          kind: 'prompt_improve',
          category: 'fix',
          payload: {},
          completed_at: '2026-12-11T10:00:00Z',
          position_outcome: null,
          validation: null,
        },
      ],
    };
    answers['actions:count'] = { count: 7 };
    answers.ship_events = { data: [{ action_id: 'a1', execution_mode: 'automated' }] };
    answers.chat_agent_runs = { data: [{ action_id: 'a2' }] };
    answers.action_tasks = {
      data: [
        { action_id: 'a1', effort: '~2h' },
        { action_id: 'a2', effort: '~30 min' },
      ],
    };

    const result = await getThisMonthWork(BRAND, RANGE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.work).toMatchObject({
      completed: 2,
      byAgents: 1,
      withYou: 1,
      savedMinutes: 150,
      open: 7,
      movedUp: { count: 0, platforms: [] },
    });
    expect(result.work.recent.map((r) => r.id)).toEqual(['a2', 'a1']);

    // Every read is kept to the brand; the month to the range asked for.
    const completed = calls.find(
      (c) => c.table === 'actions' && c.ops.some(([op]) => op === 'gte'),
    )!;
    expect(completed.ops).toContainEqual(['eq', ['brand_id', BRAND]]);
    expect(completed.ops).toContainEqual(['eq', ['status', 'completed']]);
    expect(completed.ops).toContainEqual(['gte', ['completed_at', RANGE.from]]);
    expect(completed.ops).toContainEqual(['lte', ['completed_at', RANGE.to]]);
    for (const table of ['ship_events', 'chat_agent_runs']) {
      expect(calls.find((c) => c.table === table)!.ops).toContainEqual(['eq', ['brand_id', BRAND]]);
    }
    // This month against the same number of days before.
    expect(rpc).toHaveBeenCalledWith('prompt_position_summaries_json', {
      p_brand_id: BRAND,
      p_date_from: RANGE.from,
      p_date_to: RANGE.to,
    });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('still answers without the position tile when that read fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await getThisMonthWork(BRAND, RANGE);
    expect(result).toMatchObject({ ok: true, work: { completed: 0, movedUp: null } });
  });

  it('answers a failed read as a value', async () => {
    answers.actions = { error: { message: 'boom' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getThisMonthWork(BRAND, RANGE)).toEqual({ ok: false });
  });
});
