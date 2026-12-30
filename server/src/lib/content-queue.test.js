import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Content › Plan's bulk Create (00763): its worker over an in-memory copy of
 * the tables it reads. The two database functions are played by their rules
 * (one at a time per workspace, in order); the SQL itself was tried on Postgres.
 */

const ORG = 'org-1';
const BRAND = 'brand-1';
const USER = 'user-1';
const INPUT = {
  sources: { promptIds: [], fanouts: [], pages: [], queries: [], headings: [], length: 1500 },
  buildBrief: true,
};

let tables;
let people;

/** Rows of a table under PostgREST's filters: what the worker uses of them. */
function query(table) {
  const filters = [];
  let op = 'select';
  let value;
  const cmp = (test) => (col, v) => (filters.push((row) => test(row[col], v)), chain);
  const run = () => {
    const rows = tables[table].filter((row) => filters.every((f) => f(row)));
    if (op === 'update') rows.forEach((row) => Object.assign(row, value));
    if (op === 'delete') tables[table] = tables[table].filter((row) => !rows.includes(row));
    return rows.map((row) => ({ ...row }));
  };
  const chain = {
    select: () => chain,
    update: (v) => ((op = 'update'), (value = v), chain),
    delete: () => ((op = 'delete'), chain),
    eq: cmp((a, b) => a === b),
    in: cmp((a, b) => b.includes(a)),
    lt: cmp((a, b) => a < b),
    gte: cmp((a, b) => a >= b),
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (resolve) => resolve({ data: run(), error: null }),
  };
  return chain;
}
const db = {
  from: query,
  rpc: async (name) => {
    if (name !== 'claim_queued_content_draft') throw new Error(name);
    const now = new Date().toISOString();
    const busy = tables.content_draft_queue.some(
      (q) => q.status === 'writing' || (q.status === 'waiting' && q.not_before > now),
    );
    const next = tables.content_draft_queue
      .filter((q) => q.status === 'waiting')
      .sort((a, b) => a.position - b.position)[0];
    if (busy || !next) return { data: [], error: null };
    Object.assign(next, {
      status: 'writing',
      attempts: next.attempts + 1,
      started_at: now,
      not_before: null,
    });
    return { data: [{ ...next }], error: null };
  },
};
vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: async (_brand, user) => {
    if (!people[user]) throw Object.assign(new Error('no'), { status: 403 });
    return { orgId: ORG };
  },
  assertRole: async (user) => {
    if (people[user] === 'member') throw Object.assign(new Error('no'), { status: 403 });
  },
}));
const logContentWritten = vi.hoisted(() => vi.fn(async () => true));
vi.mock('./activity-usage.js', () => ({ logContentWritten }));

const {
  MAX_ATTEMPTS,
  cancelQueued,
  isUntouched,
  outcomeOf,
  readQueue,
  runDraftQueue,
  setQueuedDraft,
} = await import('./content-queue.js');
const { PlanLimitError } = await import('./plan-guard.js');
const { requestUserId } = await import('./request-scope.js');

const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const item = (n) => tables.content_draft_queue.find((q) => q.id === `q${n}`);
const draft = (n) => tables.content_drafts.find((d) => d.id === `d${n}`);
const statuses = () => tables.content_draft_queue.map((q) => q.status);
const run = (start) => runDraftQueue({ db, start });

/** As startDraftWriting: claims the draft and answers at once. */
const started = [];
const start = vi.fn(async ({ draftId }) => {
  started.push([draftId, requestUserId()]);
  Object.assign(
    tables.content_drafts.find((d) => d.id === draftId),
    { agent_state: 'writing', agent_state_at: new Date().toISOString() },
  );
  return { started: true, kind: 'page' };
});
const finish = (n) =>
  Object.assign(draft(n), {
    agent_state: null,
    status: 'in_review',
    body_html: '<h1>T</h1><p>Written.</p>',
  });

beforeEach(() => {
  people = { [USER]: 'admin' };
  started.length = 0;
  start.mockClear();
  logContentWritten.mockClear();
  tables = {
    brands: [{ id: BRAND, organization_id: ORG }],
    content_agent_runs: [],
    content_opportunities: [1, 2, 3].map((n) => ({ id: `o${n}`, brand_id: BRAND, status: 'new' })),
    content_drafts: [1, 2, 3].map((n) => ({
      id: `d${n}`,
      brand_id: BRAND,
      opportunity_id: `o${n}`,
      title: 'T',
      body_html: '<h1>T</h1>',
      status: 'draft',
      agent_state: null,
      agent_state_at: null,
      archived_at: null,
      updated_at: 'u1',
    })),
    content_draft_queue: [1, 2, 3].map((n) => ({
      id: `q${n}`,
      brand_id: BRAND,
      opportunity_id: `o${n}`,
      draft_id: `d${n}`,
      status: 'waiting',
      error: null,
      position: n,
      input: INPUT,
      attempts: 0,
      not_before: null,
      requested_by: USER,
      started_at: null,
      created_at: minutesAgo(1),
      updated_at: minutesAgo(1),
    })),
  };
});

describe('the draft queue', () => {
  it('writes the drafts in order, one at a time, for the person who asked', async () => {
    expect(await run(start)).toBe(true);
    expect(statuses()).toEqual(['writing', 'waiting', 'waiting']);
    // Still being written: the next one waits.
    await run(start);
    expect(start).toHaveBeenCalledTimes(1);
    finish(1);
    await run(start);
    expect(statuses()).toEqual(['done', 'writing', 'waiting']);
    finish(2);
    await run(start);
    finish(3);
    expect(await run(start)).toBe(false);
    expect(statuses()).toEqual(['done', 'done', 'done']);
    expect(started).toEqual([
      ['d1', USER],
      ['d2', USER],
      ['d3', USER],
    ]);
    expect(logContentWritten).toHaveBeenCalledTimes(3);
  });

  it('goes on past one that fails, at the start or while it is written', async () => {
    const failing = vi.fn(async (args) => {
      if (args.draftId === 'd1') throw new Error('provider down');
      return start(args);
    });
    await run(failing);
    expect(statuses()).toEqual(['failed', 'writing', 'waiting']);
    draft(2).agent_state = 'failed';
    await run(failing);
    expect(statuses()).toEqual(['failed', 'failed', 'writing']);
    // Their drafts stay, to open and start again.
    expect(tables.content_drafts).toHaveLength(3);
  });

  it('stops the rest with a reason when the AI usage ends, starting and keeping nothing of them', async () => {
    const limited = vi.fn(async (args) => {
      if (args.draftId === 'd2') throw new PlanLimitError('used up', 429);
      return start(args);
    });
    await run(limited);
    finish(1);
    expect(await run(limited)).toBe(false);
    expect(statuses()).toEqual(['done', 'stopped', 'stopped']);
    expect(item(3).error).toBe('ai_budget');
    expect(limited).toHaveBeenCalledTimes(2);
    expect(tables.content_drafts.map((d) => d.id)).toEqual(['d1']);
  });

  it('says a plan that ended, and stops only the person’s own for their team’s share', async () => {
    item(3).requested_by = 'user-2';
    people['user-2'] = 'manager';
    await run(async () => {
      throw Object.assign(new PlanLimitError('share', 429), { code: 'team_ai_share' });
    });
    // user-2's own turn came next, and met the same answer.
    expect(tables.content_draft_queue.map((q) => q.error)).toEqual(Array(3).fill('team_ai_share'));
    item(1).status = 'waiting';
    tables.content_drafts.push({ ...finishable('d1') });
    await run(async () => {
      throw new PlanLimitError('no plan', 402);
    });
    expect(item(1).error).toBe('no_subscription');
  });

  it('keeps its place while the agent is on a draft started by hand', async () => {
    const busy = vi.fn(async () => {
      throw Object.assign(new Error('busy'), { status: 409, code: 'org_writing' });
    });
    expect(await run(busy)).toBe(true);
    expect(statuses()).toEqual(['waiting', 'waiting', 'waiting']);
    expect(item(1).attempts).toBe(0);
    expect(busy).toHaveBeenCalledTimes(1);
    item(1).not_before = null;
    await run(start);
    expect(started[0][0]).toBe('d1');
  });

  it('takes up after a restart what was being written, once, and writes nothing twice', async () => {
    await run(start);
    // The server stopped: the draft stays claimed, with no run behind it.
    expect(await run(start)).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    draft(1).agent_state_at = minutesAgo(11);
    await run(start);
    expect(started.map(([id]) => id)).toEqual(['d1', 'd1']);
    expect(item(1).attempts).toBe(MAX_ATTEMPTS);
    // A second time it fails, and the next goes on.
    draft(1).agent_state_at = minutesAgo(11);
    await run(start);
    expect(item(1)).toMatchObject({ status: 'failed', error: 'interrupted' });
    expect(item(2).status).toBe('writing');
    // One that ended while no server looked is done, not written again.
    finish(2);
    await run(start);
    expect(item(2).status).toBe('done');
    expect(started.map(([id]) => id)).toEqual(['d1', 'd1', 'd2', 'd3']);
  });

  it('cancels what waits and drops its empty drafts, never the one being written', async () => {
    await run(start);
    draft(3).body_html = '<h1>T</h1><p>Mine</p>';
    expect(await cancelQueued({ brandId: BRAND }, db)).toBe(2);
    expect(statuses()).toEqual(['writing', 'cancelled', 'cancelled']);
    // A draft someone wrote on stays.
    expect(tables.content_drafts.map((d) => d.id)).toEqual(['d1', 'd3']);
    expect(await cancelQueued({ brandId: 'brand-2' }, db)).toBe(0);
  });

  it('never writes over a draft a person began, nor one whose row was hidden', async () => {
    draft(1).body_html = '<h1>T</h1><p>Mine</p>';
    tables.content_opportunities[1].status = 'dismissed';
    await run(start);
    expect(statuses()).toEqual(['cancelled', 'cancelled', 'writing']);
    expect(draft(1).body_html).toContain('Mine');
    expect(started.map(([id]) => id)).toEqual(['d3']);
  });

  it('starts nothing for a person who lost the brand or the role', async () => {
    people[USER] = 'member';
    await run(start);
    expect(tables.content_draft_queue.map((q) => [q.status, q.error])).toEqual(
      Array(3).fill(['stopped', 'no_access']),
    );
    expect(start).not.toHaveBeenCalled();
  });

  it('fails an item whose draft was never made', async () => {
    Object.assign(item(1), { status: 'preparing', draft_id: null, created_at: minutesAgo(11) });
    await run(start);
    expect(item(1)).toMatchObject({ status: 'failed', error: 'prepare' });
    expect(item(2).status).toBe('writing');
  });

  it('takes a draft only for its own brand and opportunity, and not once cancelled', async () => {
    Object.assign(item(1), { status: 'preparing', draft_id: null });
    const ready = (over) =>
      setQueuedDraft({ brandId: BRAND, id: 'q1', draftId: 'd1', input: INPUT, ...over }, db);
    expect(await ready({ brandId: 'brand-2' })).toBe(false);
    expect(await ready({ draftId: 'd2' })).toBe(false);
    expect(await ready({})).toBe(true);
    expect(item(1)).toMatchObject({ status: 'waiting', draft_id: 'd1' });
    item(1).status = 'cancelled';
    expect(await ready({})).toBe(false);
  });

  it('shows each opportunity once, one being made as waiting, and none cancelled', async () => {
    item(1).status = 'preparing';
    item(2).status = 'cancelled';
    expect((await readQueue(BRAND, db)).map((i) => [i.opportunityId, i.status])).toEqual([
      ['o1', 'waiting'],
      ['o3', 'waiting'],
    ]);
  });
});

/** An untouched draft again, for one dropped. */
function finishable(id) {
  return {
    id,
    brand_id: BRAND,
    opportunity_id: 'o1',
    body_html: '<h1>T</h1>',
    status: 'draft',
    agent_state: null,
    archived_at: null,
    updated_at: 'u1',
  };
}

describe('how an item being written stands', () => {
  const being = { attempts: 1, started_at: minutesAgo(1) };
  it('reads a Stop as cancelled, and a start that never came as another try', () => {
    const empty = finishable('d1');
    expect(outcomeOf(being, empty, { stopped_at: minutesAgo(0) })).toEqual({
      status: 'cancelled',
      error: 'stopped',
    });
    expect(outcomeOf(being, empty, null)).toBeNull();
    expect(outcomeOf({ ...being, started_at: minutesAgo(3) }, empty, null).status).toBe('waiting');
    expect(outcomeOf(being, undefined, null).status).toBe('cancelled');
  });

  it('knows an untouched draft by its body', () => {
    expect(isUntouched(finishable('d1'))).toBe(true);
    expect(isUntouched({ ...finishable('d1'), body_html: '' })).toBe(true);
    expect(isUntouched({ ...finishable('d1'), body_html: '<h1>T</h1><p>x</p>' })).toBe(false);
    expect(isUntouched({ ...finishable('d1'), agent_state: 'writing' })).toBe(false);
  });
});
