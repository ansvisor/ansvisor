import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * New action from the Actions list: shaped as a finding from Chat with
 * source `manual`, at the picked level's fixed score, with its own dedup and
 * idempotency keys, the person's tasks done by hand, and an assignee who can
 * open the brand.
 */

let db;

function table(name) {
  const state = { op: 'select', row: null, filters: {} };
  const result = () => {
    if (state.op === 'insert') {
      db.inserts.push({ table: name, row: state.row });
      if (name === 'actions')
        return { data: { id: 'act-new', action_no: 97, brand_no: 12 }, error: null };
      if (name === 'action_tasks' && db.tasksError) return { data: null, error: db.tasksError };
      return { data: null, error: null };
    }
    if (state.op === 'delete') {
      db.deletes.push({ table: name, filters: state.filters });
      return { data: null, error: null };
    }
    const key = state.filters['payload->>idempotencyKey'];
    return { data: (key && db.made[key]) || null, error: null };
  };
  const chain = {
    select: () => chain,
    insert: (row) => {
      state.op = 'insert';
      state.row = row;
      return chain;
    },
    delete: () => {
      state.op = 'delete';
      return chain;
    },
    eq: (col, val) => {
      state.filters[col] = val;
      return chain;
    },
    limit: () => chain,
    maybeSingle: async () => result(),
    single: async () => result(),
    then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../../config/supabase.js', () => ({ default: { from: (name) => table(name) } }));
const assertBrandAccess = vi.fn(async () => ({}));
vi.mock('../access.js', () => ({ assertBrandAccess: (...a) => assertBrandAccess(...a) }));
vi.mock('../core-loop-events.js', () => ({ captureWorkspaceEvent: vi.fn() }));
const brandPrompts = vi.fn();
const readBaseline = vi.fn(async () => ({ metrics: { mentions: 3 } }));
vi.mock('./from-chat.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandPrompts: (...a) => brandPrompts(...a),
  brandHosts: async () => ['example.com'],
  readBaseline: (...a) => readBaseline(...a),
}));

const { createManualAction, manualActionSchema } = await import('./from-manual.js');
const { scorePriority } = await import('./priority.js');

const BRAND = '33333333-3333-3333-3333-333333333333';
const ME = '11111111-1111-1111-1111-111111111111';
const TEAMMATE = '22222222-2222-2222-2222-222222222222';
const PROMPT = 'aaaaaaaa-0000-0000-0000-000000000001';

const send = (body = {}) => {
  const { brandId, ...opts } = manualActionSchema.parse({
    brandId: BRAND,
    title: 'Publish the agency pricing comparison page',
    category: 'growth',
    priority: 'high',
    idempotencyKey: 'manual-key-0001',
    ...body,
  });
  return createManualAction(brandId, {
    ...opts,
    userId: ME,
    now: new Date('2026-12-07T10:00:00Z'),
  });
};
const inserted = (name) => db.inserts.filter((i) => i.table === name).map((i) => i.row);

beforeEach(() => {
  db = { inserts: [], deletes: [], made: {}, tasksError: null };
  assertBrandAccess.mockReset().mockResolvedValue({});
  brandPrompts
    .mockReset()
    .mockImplementation(async (_b, ids) =>
      ids.filter((id) => id === PROMPT).map((id) => ({ id, text: 'best crm for agencies' })),
    );
  readBaseline.mockClear();
});

describe('createManualAction', () => {
  it('adds a finding-shaped action marked manual, at the picked level’s fixed score', async () => {
    const result = await send({ why: 'Sales asked for it.', dueDate: '2026-12-19' });
    expect(result).toEqual({ actionId: 'act-new', actionNo: 97, brandNo: 12, created: true });
    const [action] = inserted('actions');
    expect(action).toMatchObject({
      brand_id: BRAND,
      kind: 'chat_finding',
      category: 'growth',
      impact: 'high',
      priority_score: 80,
      priority_level: 'high',
      due_date: '2026-12-19',
      assignee_id: null,
      dedup_key: 'manual:manual-key-0001',
      kpi_keys: [],
    });
    expect(action.payload).toMatchObject({
      source: 'manual',
      title: 'Publish the agency pricing comparison page',
      why: 'Sales asked for it.',
      priority: 'high',
    });
    expect(action.payload.targetEntity).toBeUndefined();
    // Nothing to measure: no baseline read.
    expect(readBaseline).not.toHaveBeenCalled();
    expect(inserted('action_tasks')).toEqual([]);
    expect(inserted('action_events')[0]).toMatchObject({
      action_id: 'act-new',
      event: 'created',
      actor_id: ME,
      data: { source: 'manual', taskCount: 0 },
    });
  });

  it('keeps the tasks as written, done by hand, and the prompts it is about as targets', async () => {
    await send({ tasks: ['Draft the comparison', 'Publish and link it'], promptIds: [PROMPT] });
    const tasks = inserted('action_tasks')[0];
    expect(tasks.map((t) => [t.position, t.title, t.mode, t.details.check])).toEqual([
      [1, 'Draft the comparison', 'human', 'manual'],
      [2, 'Publish and link it', 'human', 'manual'],
    ]);
    const [action] = inserted('actions');
    expect(action.payload).toMatchObject({
      targetEntity: 'prompts',
      targetCount: 1,
      promptIds: [PROMPT],
    });
    expect(action.kpi_keys).toEqual(['ai_visibility', 'citations', 'mentions']);
    expect(action.baseline).toEqual({ metrics: { mentions: 3 } });
  });

  it('keeps a page path on the brand’s host', async () => {
    await send({ pages: ['/pricing/agencies'] });
    expect(inserted('actions')[0].payload).toMatchObject({
      targetEntity: 'pages',
      pages: ['https://example.com/pricing/agencies'],
    });
  });

  it('refuses a prompt that is not the brand’s, adding nothing', async () => {
    await expect(
      send({ promptIds: ['bbbbbbbb-0000-0000-0000-000000000009'] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(inserted('actions')).toEqual([]);
  });

  it('assigns only someone who can open the brand', async () => {
    await send({ assigneeId: TEAMMATE });
    expect(assertBrandAccess).toHaveBeenCalledWith(BRAND, TEAMMATE);
    expect(inserted('actions')[0].assignee_id).toBe(TEAMMATE);

    db.inserts = [];
    assertBrandAccess.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403 }));
    await expect(
      send({ assigneeId: TEAMMATE, idempotencyKey: 'manual-key-0002' }),
    ).rejects.toMatchObject({
      status: 400,
    });
    expect(inserted('actions')).toEqual([]);
  });

  it('returns what the same key made, adding nothing again', async () => {
    db.made['manual-key-0001'] = { id: 'act-old', action_no: 90, brand_no: 5 };
    expect(await send()).toEqual({ actionId: 'act-old', actionNo: 90, brandNo: 5, created: false });
    expect(inserted('actions')).toEqual([]);
  });

  it('takes the action back when its tasks cannot be kept', async () => {
    db.tasksError = { message: 'boom' };
    await expect(send({ tasks: ['Draft the comparison'] })).rejects.toThrow(
      /tasks couldn't be kept/,
    );
    expect(db.deletes).toEqual([{ table: 'actions', filters: { id: 'act-new' } }]);
  });

  it('asks for a title, a category and a level', () => {
    expect(
      manualActionSchema.safeParse({ brandId: BRAND, idempotencyKey: 'manual-key-0001' }).success,
    ).toBe(false);
    expect(
      manualActionSchema.safeParse({
        brandId: BRAND,
        title: 'Ok title',
        category: 'growth',
        priority: 'urgent',
        idempotencyKey: 'manual-key-0001',
      }).success,
    ).toBe(false);
  });
});

describe('scorePriority on a hand-made action', () => {
  it('keeps the picked level, as the nightly pass rescores', () => {
    for (const [level, score] of [
      ['low', 30],
      ['medium', 60],
      ['high', 80],
      ['critical', 92],
    ]) {
      const priority = scorePriority({
        action: {
          kind: 'chat_finding',
          category: 'growth',
          impact: 'high',
          payload: { source: 'manual', priority: level },
        },
      });
      expect([priority.score, priority.level, priority.reason.manual]).toEqual([
        score,
        level,
        true,
      ]);
    }
  });
});
