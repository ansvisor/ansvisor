import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

process.env.CONNECTOR_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');

const { openToken, processStream, runLogStreams, sealToken, sendTestEvent } =
  await import('./log-stream-worker.js');
const { BATCH_MAX, BATCHES_PER_PASS } = await import('./log-stream.js');

const ORG = '22222222-2222-4222-8222-222222222222';
const STREAM_ID = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-23T14:10:00.000Z');
const START = '2026-12-23T14:00:00.000000+00:00';
const NIL = '00000000-0000-0000-0000-000000000000';

const rowAt = (i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  organization_id: ORG,
  action: 'brand.created',
  target_type: 'brand',
  target_id: null,
  details: { name: 'Acme' },
  created_at: new Date(Date.parse('2026-12-23T14:00:01Z') + i).toISOString(),
});

let SECRET;
beforeAll(() => {
  SECRET = sealToken(STREAM_ID, 'hec-token-1234');
});

function makeStream(over = {}) {
  return {
    id: STREAM_ID,
    organization_id: ORG,
    destination: 'splunk',
    url: 'https://splunk.acme.com:8088',
    options: {},
    secret: SECRET,
    sources: ['activity', 'scim'],
    status: 'streaming',
    activity_after_at: START,
    activity_after_id: NIL,
    scim_after_at: START,
    scim_after_id: NIL,
    failures: 0,
    failing_since: null,
    claim: 'claim-1',
    ...over,
  };
}

/** A database with the stream's workspace, its log rows and what was written. */
function fakeDb({ plan = 'enterprise', status = 'active', activity = [], scim = [] } = {}) {
  const writes = { updates: [], inserts: [], rpcs: [] };
  const after = (rows, at, id, timeKey) =>
    rows.filter((r) => r[timeKey] > at || (r[timeKey] === at && r.id > id));
  const db = {
    writes,
    rpc: async (fn, args) => {
      writes.rpcs.push({ fn, args });
      if (fn === 'claim_log_streams') return { data: [makeStream()], error: null };
      const rows = fn === 'log_stream_activity_rows' ? activity : scim;
      const key = fn === 'log_stream_activity_rows' ? 'created_at' : 'at';
      const atArg = args.p_after_at === START ? '' : args.p_after_at;
      return {
        data: after(rows, atArg, args.p_after_id, key)
          .filter((r) => r[key] < args.p_until)
          .slice(0, args.p_limit),
        error: null,
      };
    },
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data:
            table === 'organizations'
              ? { id: ORG, plan, plan_overrides: null, subscription_status: status }
              : null,
          error: null,
        }),
        update: (values) => {
          writes.updates.push({ table, values });
          return chain;
        },
        insert: async (values) => {
          writes.inserts.push({ table, values });
          return { error: null };
        },
        then: (resolve) => resolve({ error: null }),
      };
      return chain;
    },
  };
  return db;
}

const okPost = () => vi.fn(async () => ({ status: 200, answer: '{"text":"Success"}' }));

describe('the token', () => {
  it('is sealed for its stream and opens only there', () => {
    expect(SECRET).not.toContain('hec-token');
    expect(openToken(makeStream())).toBe('hec-token-1234');
    expect(openToken(makeStream({ id: '44444444-4444-4444-8444-444444444444' }))).toBeNull();
  });
});

describe('a pass over one stream', () => {
  it('sends the new rows in one request and moves the place past them', async () => {
    const db = fakeDb({ activity: [rowAt(1), rowAt(2), rowAt(3)] });
    const post = okPost();
    const stats = await processStream(makeStream(), { now: NOW, db, post });
    expect(stats).toEqual({ sent: 3, batches: 1, error: null });
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, opts] = post.mock.calls[0];
    expect(url).toBe('https://splunk.acme.com:8088/services/collector/event');
    expect(body.split('\n')).toHaveLength(3);
    expect(opts.headers.authorization).toBe('Splunk hec-token-1234');
    const release = db.writes.updates.at(-1).values;
    expect(release).toMatchObject({
      activity_after_id: rowAt(3).id,
      activity_after_at: rowAt(3).created_at,
      status: 'streaming',
      failures: 0,
      last_success_at: NOW.toISOString(),
      claim: null,
    });
    expect(release).not.toHaveProperty('scim_after_id');
    expect(db.writes.inserts[0]).toMatchObject({
      table: 'log_stream_deliveries',
      values: { kind: 'batch', events: 3, ok: true, http_status: 200 },
    });
  });

  it('reads only rows settled before the pass, never one just written', async () => {
    const db = fakeDb({ activity: [rowAt(1)] });
    await processStream(makeStream(), { now: NOW, db, post: okPost() });
    const read = db.writes.rpcs.find((r) => r.fn === 'log_stream_activity_rows');
    expect(read.args.p_until).toBe('2026-12-23T14:09:30.000Z');
    expect(read.args.p_organization).toBe(ORG);
  });

  it('sends nothing, and keeps the place, when there is nothing new', async () => {
    const db = fakeDb();
    const post = okPost();
    expect(await processStream(makeStream(), { now: NOW, db, post })).toEqual({
      sent: 0,
      batches: 0,
      error: null,
    });
    expect(post).not.toHaveBeenCalled();
    expect(db.writes.updates.at(-1).values).not.toHaveProperty('activity_after_at');
  });

  it('catches up in full batches, at most a few requests a pass', async () => {
    const rows = Array.from({ length: BATCH_MAX * (BATCHES_PER_PASS + 1) }, (_, i) => rowAt(i));
    const db = fakeDb({ activity: rows });
    const post = okPost();
    const stats = await processStream(makeStream(), { now: NOW, db, post });
    expect(post).toHaveBeenCalledTimes(BATCHES_PER_PASS);
    expect(stats.sent).toBe(BATCH_MAX * BATCHES_PER_PASS);
    expect(db.writes.updates.at(-1).values.activity_after_id).toBe(
      rows[BATCH_MAX * BATCHES_PER_PASS - 1].id,
    );
  });

  it('on a refusal keeps the place, marks it retrying and waits before trying again', async () => {
    const db = fakeDb({ activity: [rowAt(1)] });
    const post = vi.fn(async () => ({ status: 401, answer: 'Invalid token' }));
    const stats = await processStream(makeStream({ failures: 2 }), { now: NOW, db, post });
    expect(stats.error).toBe('unauthorized');
    const release = db.writes.updates.at(-1).values;
    expect(release).toMatchObject({
      status: 'retrying',
      failures: 3,
      last_error: 'unauthorized',
      last_error_status: 401,
      failing_since: NOW.toISOString(),
      next_attempt_at: new Date(NOW.getTime() + 4 * 60_000).toISOString(),
    });
    expect(release).not.toHaveProperty('activity_after_id');
    expect(db.writes.inserts[0].values).toMatchObject({ ok: false, error: 'unauthorized' });
  });

  it('on an unreachable SIEM records the code, never the address or token', async () => {
    const db = fakeDb({ activity: [rowAt(1)] });
    const err = Object.assign(new Error('The webhook took too long to answer'), {
      code: 'timeout',
    });
    const post = vi.fn(async () => {
      throw err;
    });
    await processStream(makeStream(), { now: NOW, db, post });
    expect(db.writes.updates.at(-1).values).toMatchObject({ last_error: 'timeout', failures: 1 });
    expect(JSON.stringify(db.writes)).not.toContain('hec-token-1234');
  });

  it('after a failure, keeps what went before it', async () => {
    const rows = Array.from({ length: BATCH_MAX + 1 }, (_, i) => rowAt(i));
    const db = fakeDb({ activity: rows });
    let n = 0;
    const post = vi.fn(async () => ({ status: (n += 1) === 1 ? 200 : 503, answer: '' }));
    await processStream(makeStream(), { now: NOW, db, post });
    expect(db.writes.updates.at(-1).values).toMatchObject({
      status: 'retrying',
      last_error: 'server_error',
      activity_after_id: rows[BATCH_MAX - 1].id,
    });
  });

  it('waits, its place kept, while the plan has no stream or the subscription is off', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    for (const org of [{ plan: 'growth' }, { status: 'canceled' }]) {
      const db = fakeDb({ ...org, activity: [rowAt(1)] });
      const post = okPost();
      await processStream(makeStream(), { now: NOW, db, post });
      expect(post).not.toHaveBeenCalled();
      expect(db.writes.updates.at(-1).values).toEqual({
        next_attempt_at: new Date(NOW.getTime() + 3_600_000).toISOString(),
        claim: null,
        claimed_until: null,
      });
    }
    vi.unstubAllEnvs();
  });

  it('marks a token it can’t open, without sending', async () => {
    const db = fakeDb({ activity: [rowAt(1)] });
    const post = okPost();
    const stats = await processStream(makeStream({ secret: '{"v":1}' }), { now: NOW, db, post });
    expect(stats.error).toBe('token_unreadable');
    expect(post).not.toHaveBeenCalled();
  });
});

describe('a test event', () => {
  it('posts one stream.test event and records it on the saved stream', async () => {
    const db = fakeDb();
    const post = okPost();
    const result = await sendTestEvent(
      { organizationId: ORG, stream: makeStream(), token: 'hec-token-1234', saved: makeStream() },
      { now: NOW, db, post },
    );
    expect(result).toMatchObject({ ok: true, status: 200, error: null });
    expect(JSON.parse(post.mock.calls[0][1]).event).toMatchObject({ action: 'stream.test' });
    expect(db.writes.inserts[0].values).toMatchObject({ kind: 'test', events: 1, ok: true });
  });

  it('records nothing for a stream that is only being typed', async () => {
    const db = fakeDb();
    const post = vi.fn(async () => ({ status: 403, answer: '' }));
    const result = await sendTestEvent(
      { organizationId: ORG, stream: makeStream(), token: 'typed-token' },
      { now: NOW, db, post },
    );
    expect(result).toMatchObject({ ok: false, error: 'unauthorized', status: 403 });
    expect(db.writes.inserts).toEqual([]);
  });
});

describe('runLogStreams', () => {
  it('claims the due streams and survives one that crashes', async () => {
    const db = fakeDb({ activity: [rowAt(1)] });
    db.from = () => {
      throw new Error('boom');
    };
    const totals = await runLogStreams({ now: NOW, db });
    expect(totals).toEqual({ streams: 1, sent: 0, failed: 1 });
    expect(db.writes.rpcs[0]).toMatchObject({ fn: 'claim_log_streams' });
  });
});
