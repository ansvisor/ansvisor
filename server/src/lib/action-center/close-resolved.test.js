import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IN_FILTER_CHUNK } from '../chunked-in.js';

// An action nobody touched closes by itself once every signal behind it has
// been resolved for closeResolvedAfterDays: dismissed as `signals_resolved`.

let db;
let reads;
/** Runs just before the closing update, as a person acting at that moment. */
let beforeUpdate;

const TOUCHED_FILTER = /^actor_id\.not\.is\.null,event\.not\.in\.\(([a-z_,]+)\)$/;

function table(name) {
  const q = { op: 'select', filters: [], payload: null, order: null, limit: Infinity, range: null };
  const source = () =>
    name === 'action_signals'
      ? db.action_signals.map((link) => {
          const signal = db.signals.find((s) => s.id === link.signal_id);
          return {
            ...link,
            signals: { ...signal, superseded_by: signal.payload?.supersededBy ?? null },
          };
        })
      : (db[name] ?? []);
  const run = () => {
    if (q.op === 'insert') {
      db[name].push(...q.payload.map((row) => ({ actor_id: null, ...row })));
      return { data: null, error: null };
    }
    if (q.op === 'update') beforeUpdate?.();
    let rows = source().filter((row) => q.filters.every((test) => test(row)));
    if (q.op === 'update') {
      for (const row of rows) Object.assign(row, q.payload);
      return { data: rows.map(({ id }) => ({ id })), error: null };
    }
    if (q.order) rows = [...rows].sort((a, b) => (a[q.order] < b[q.order] ? -1 : 1));
    rows = rows.slice(0, q.limit);
    if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
    reads.push({ table: name, range: q.range });
    return { data: rows, error: null };
  };
  const chain = {
    select: () => chain,
    eq: (c, value) => (q.filters.push((row) => (row[c] ?? null) === value), chain),
    is: (c, value) => (q.filters.push((row) => (row[c] ?? null) === value), chain),
    lte: (c, value) => (q.filters.push((row) => row[c] <= value), chain),
    in: (c, values) => {
      expect(values.length).toBeLessThanOrEqual(IN_FILTER_CHUNK);
      q.filters.push((row) => values.includes(row[c]));
      return chain;
    },
    or: (filter) => {
      const engine = TOUCHED_FILTER.exec(filter)[1].split(',');
      q.filters.push((row) => row.actor_id !== null || !engine.includes(row.event));
      return chain;
    },
    order: (by) => ((q.order ??= by), chain),
    limit: (n) => ((q.limit = n), chain),
    range: (from, to) => ((q.range = [from, to]), chain),
    update: (payload) => ((q.op = 'update'), (q.payload = payload), chain),
    insert: (payload) => ((q.op = 'insert'), (q.payload = payload), chain),
    maybeSingle: () => Promise.resolve({ data: run().data[0] ?? null, error: null }),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../../config/supabase.js', () => ({ default: { from: (name) => table(name) } }));

const { closeResolvedActions, resolvedAt, RESOLVED_CHECKS_PER_BRAND } =
  await import('./close-resolved.js');

const NOW = new Date('2026-12-28T03:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const action = (id, over = {}) => ({
  id,
  brand_id: 'b1',
  kind: 'recover_visibility',
  status: 'new',
  assignee_id: null,
  accepted_at: null,
  due_date: null,
  deleted_at: null,
  dismiss_reason: null,
  stale_at: null,
  created_at: daysAgo(60),
  updated_at: daysAgo(40),
  ...over,
});
const signal = (id, over = {}) => ({
  id,
  brand_id: 'b1',
  kind: 'topic_slipping',
  dedup_key: `topic_slipping:${id}`,
  status: 'resolved',
  resolved_at: daysAgo(10),
  updated_at: daysAgo(10),
  payload: {},
  ...over,
});
const link = (actionId, ...signals) => {
  for (const s of signals) {
    db.signals.push(s);
    db.action_signals.push({ action_id: actionId, signal_id: s.id });
  }
};
const close = () => closeResolvedActions('b1', { now: NOW });
const a1 = () => db.actions.find((a) => a.id === 'a1');
const expectOpen = async () => {
  expect(await close()).toEqual({ closed: 0 });
  expect(a1()).toMatchObject({ status: 'new', dismiss_reason: null });
  expect(db.action_events.filter((e) => e.event === 'signals_resolved')).toEqual([]);
};

beforeEach(() => {
  reads = [];
  beforeUpdate = null;
  db = {
    brands: [
      { id: 'b1', is_demo: false },
      { id: 'demo', is_demo: true },
    ],
    actions: [action('a1')],
    signals: [],
    action_signals: [],
    action_events: [
      { id: 'e1', action_id: 'a1', event: 'created', actor_id: null },
      { id: 'e2', action_id: 'a1', event: 'signals_linked', actor_id: null },
    ],
    action_tasks: [{ id: 't1', action_id: 'a1', status: 'todo', approved_by: null }],
    action_task_runs: [],
    content_drafts: [],
    chat_agent_runs: [],
  };
});

describe('closeResolvedActions', () => {
  it('closes an untouched New action, with its own reason and a History line', async () => {
    link('a1', signal('s1'), signal('s2', { resolved_at: daysAgo(3) }));
    a1().stale_at = daysAgo(5);
    expect(await close()).toEqual({ closed: 1 });
    // Dismissed, never completed: no completed_at, so nothing measures it.
    expect(a1()).toMatchObject({
      status: 'dismissed',
      dismiss_reason: 'signals_resolved',
      completed_at: null,
      stale_at: null,
      updated_at: NOW.toISOString(),
    });
    expect(db.action_events.at(-1)).toEqual({
      action_id: 'a1',
      event: 'signals_resolved',
      data: {},
      actor_id: null,
    });
    // Once: the next night finds nothing.
    expect(await close()).toEqual({ closed: 0 });
  });

  it('waits until the last signal has been resolved for the days set', async () => {
    link('a1', signal('s1'), signal('s2', { resolved_at: daysAgo(2) }));
    await expectOpen();
  });

  it.each(['new', 'acknowledged'])('keeps one with a signal still %s', async (status) => {
    link('a1', signal('s1'), signal('s2', { status, resolved_at: null }));
    await expectOpen();
  });

  it('keeps one no signal was ever linked to', expectOpen);

  it('keeps one whose signals a person dismissed, none resolved', async () => {
    link('a1', signal('s1', { status: 'dismissed', resolved_at: null }));
    await expectOpen();
  });

  it.each(['chat_finding', 'content_opportunity', 'audit_page', 'business_hub_setup'])(
    'never closes a %s action, which no definition raises',
    async (kind) => {
      a1().kind = kind;
      link('a1', signal('s1'));
      await expectOpen();
    },
  );

  it.each([
    ['assigned', () => (a1().assignee_id = 'u1')],
    ['accepted from Suggested', () => (a1().accepted_at = daysAgo(20))],
    ['given a due date', () => (a1().due_date = '2027-01-10')],
    ["touched by someone's event, however old", () => pushEvent('still_relevant', 'u1')],
    ['touched by a member deleted since', () => pushEvent('task_added', null)],
    ['worked on in Chat', () => pushEvent('chat_started', null)],
    ['with a task in progress', () => (db.action_tasks[0].status = 'in_progress')],
    ['with a task skipped', () => (db.action_tasks[0].status = 'skipped')],
    ['with a task done by hand', () => (db.action_tasks[0].status = 'completed')],
    ['with a task approved', () => (db.action_tasks[0].approved_by = 'u1')],
    ['with a draft made from it', () => db.content_drafts.push({ id: 'd1', action_id: 'a1' })],
    [
      'with an agent run queued on it',
      () => db.chat_agent_runs.push({ id: 'r1', action_id: 'a1', status: 'queued' }),
    ],
  ])('keeps one %s', async (_name, touch) => {
    link('a1', signal('s1'));
    touch();
    expect(await close()).toEqual({ closed: 0 });
    expect(a1().status).toBe('new');
  });

  function pushEvent(event, actorId) {
    db.action_events.push({ id: `e-${event}`, action_id: 'a1', event, actor_id: actorId });
  }

  it("doesn't take a task the engine carried out itself for someone's work", async () => {
    link('a1', signal('s1'));
    db.action_tasks[0].status = 'completed';
    db.action_task_runs.push({ id: 'r1', task_id: 't1', action_id: 'a1', status: 'succeeded' });
    pushEvent('task_ran', null);
    expect(await close()).toEqual({ closed: 1 });
  });

  it.each(['in_progress', 'on_hold', 'completed'])('leaves a %s action alone', async (status) => {
    a1().status = status;
    link('a1', signal('s1'));
    expect(await close()).toEqual({ closed: 0 });
    expect(a1().status).toBe(status);
  });

  it('lets a person who starts it at the same moment win', async () => {
    link('a1', signal('s1'));
    beforeUpdate = () => (a1().status = 'in_progress');
    expect(await close()).toEqual({ closed: 0 });
    expect(a1()).toMatchObject({ status: 'in_progress', dismiss_reason: null });
    expect(db.action_events.some((e) => e.event === 'signals_resolved')).toBe(false);
  });

  it('keeps one changed in any other way since it was read', async () => {
    link('a1', signal('s1'));
    beforeUpdate = () => (a1().updated_at = new Date(Date.now() + 60_000).toISOString());
    expect(await close()).toEqual({ closed: 0 });
  });

  describe('a signal that turned into another kind of its subject', () => {
    const superseded = (over) =>
      signal('s1', {
        dedup_key: 'topic_slipping:t9',
        payload: { supersededBy: 'topic_drop' },
        ...over,
      });
    const successor = (over) =>
      signal('s9', { kind: 'topic_drop', dedup_key: 'topic_drop:t9', ...over });

    it('is not solved while the new one is open, linked to the action or not', async () => {
      link('a1', superseded());
      db.signals.push(successor({ status: 'new', resolved_at: null }));
      await expectOpen();
    });

    it('is not solved while a later one in the chain is open', async () => {
      link('a1', superseded());
      db.signals.push(successor({ payload: { supersededBy: 'topic_uncovered' } }));
      db.signals.push(
        signal('s10', {
          kind: 'topic_uncovered',
          dedup_key: 'topic_uncovered:t9',
          status: 'new',
          resolved_at: null,
        }),
      );
      await expectOpen();
    });

    it('waits for the new one to have been resolved as long', async () => {
      link('a1', superseded());
      db.signals.push(successor({ resolved_at: daysAgo(1) }));
      await expectOpen();
    });

    it('closes once the new one is over too', async () => {
      link('a1', superseded());
      db.signals.push(successor());
      expect(await close()).toEqual({ closed: 1 });
    });

    it("is kept when the new one can't be found, or is another brand's", async () => {
      link('a1', superseded());
      db.signals.push(successor({ brand_id: 'b2' }));
      await expectOpen();
    });
  });

  describe('a signal a newer action has taken over', () => {
    const newer = (over) =>
      db.actions.push(action('a9', { created_at: daysAgo(5), assignee_id: 'u1', ...over }));
    const open = (id, over) => signal(id, { status: 'new', resolved_at: null, ...over });

    it('no longer keeps the older action open', async () => {
      newer();
      link('a1', signal('s1'), open('s2', { action_id: 'a9' }));
      expect(await close()).toEqual({ closed: 1 });
      expect(a1()).toMatchObject({ status: 'dismissed', dismiss_reason: 'signals_resolved' });
    });

    it('nor does one that came back under another kind in that action', async () => {
      newer();
      link(
        'a1',
        signal('s1', { dedup_key: 'topic_slipping:t9', payload: { supersededBy: 'topic_drop' } }),
      );
      db.signals.push(
        open('s9', { kind: 'topic_drop', dedup_key: 'topic_drop:t9', action_id: 'a9' }),
      );
      expect(await close()).toEqual({ closed: 1 });
    });

    it('waits the same days from when the newer action opened', async () => {
      newer({ created_at: daysAgo(1) });
      link('a1', open('s2', { action_id: 'a9' }));
      await expectOpen();
    });

    it('keeps the action that holds it, and one whose newer action is closed', async () => {
      link('a1', signal('s1'), open('s2', { action_id: 'a1' }));
      await expectOpen();
      newer({ status: 'completed' });
      db.signals.find((s) => s.id === 's2').action_id = 'a9';
      await expectOpen();
    });
  });

  it('never touches a demo brand', async () => {
    a1().brand_id = 'demo';
    link('a1', signal('s1'));
    expect(await closeResolvedActions('demo', { now: NOW })).toEqual({
      closed: 0,
      skipped: 'demo_brand',
    });
    expect(a1().status).toBe('new');
  });

  it("leaves another brand's actions and deleted ones", async () => {
    db.actions.push(action('other', { brand_id: 'b2' }), action('gone', { deleted_at: NOW }));
    link('other', signal('s1'));
    link('gone', signal('s2'));
    expect(await close()).toEqual({ closed: 0 });
  });

  it('looks at a bounded number a night, in chunks, and reads every page of signals', async () => {
    const n = RESOLVED_CHECKS_PER_BRAND + 20;
    db.actions = Array.from({ length: n }, (_, i) =>
      action(`x${String(i).padStart(4, '0')}`, {
        created_at: new Date(Date.parse(daysAgo(60)) + i * 60_000).toISOString(),
      }),
    );
    db.actions.forEach((a, i) =>
      link(a.id, ...Array.from({ length: 6 }, (_, j) => signal(`s${i}-${j}`))),
    );
    // Open, on the last row of the first chunk: past the first page.
    db.signals.find((s) => s.id === 's99-5').status = 'new';
    expect(await close()).toEqual({ closed: RESOLVED_CHECKS_PER_BRAND - 1 });
    expect(db.actions[99].status).toBe('new');
    expect(reads.some((r) => r.table === 'action_signals' && r.range[0] > 0)).toBe(true);
    // The rest the next night.
    expect(await close()).toEqual({ closed: 20 });
  });
});

describe('resolvedAt', () => {
  it('is null for a resolved signal with no date to go by', () => {
    expect(resolvedAt([signal('s1', { resolved_at: null, updated_at: null })])).toBeNull();
  });
});
