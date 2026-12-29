import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Playbook's prompt fill (00785): waiting suggestions first, the rest
 * written, a new brand's ChatGPT parts after its next run, and nothing of an
 * older fill written over a newer one.
 */

const db = { fill: null, waiting: [], answers: [] };
let nextId = 0;

function table(name) {
  const filters = {};
  let op = 'select';
  let payload;
  const result = () => {
    if (name === 'prompt_fills') {
      if (op === 'upsert') db.fill = JSON.parse(JSON.stringify(payload));
      if (op === 'update') {
        if (!db.fill || db.fill.run_id !== filters.run_id) return { data: [], error: null };
        Object.assign(db.fill, JSON.parse(JSON.stringify(payload)));
        return { data: [{ brand_id: 'b1' }], error: null };
      }
      return { data: db.fill && JSON.parse(JSON.stringify(db.fill)), error: null };
    }
    if (name === 'prompt_suggestions') return { data: [...db.waiting], error: null };
    if (name === 'brands') return { data: { site_type: 'saas' }, error: null };
    return { data: db.answers, error: null };
  };
  const chain = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'then') return (ok, no) => Promise.resolve(result()).then(ok, no);
        if (prop === 'single' || prop === 'maybeSingle') return async () => result();
        return (a, b) => {
          if (prop === 'upsert' || prop === 'update') [op, payload] = [prop, a];
          if (prop === 'eq') filters[a] = b;
          return chain;
        };
      },
    },
  );
  return chain;
}

const refresh = vi.fn();
const insertRows = vi.fn();
const writePrompts = vi.fn(async ({ prompts }, write) => (await write(prompts)).value);

vi.mock('../config/supabase.js', () => ({ default: { from: table } }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('../config/plans.js', () => ({
  hasFeature: () => true,
  isSubscriptionActive: (s) => s === 'active',
}));
vi.mock('./catalog-suggestions.js', () => ({ getCatalogSuggestionCandidates: async () => [] }));
vi.mock('./fanout-suggestions.js', () => ({ allBrandPromptTexts: async () => ['Tracked one'] }));
vi.mock('./keyword-import-start.js', () => ({}));
vi.mock('./keyword-import-job.js', () => ({
  brandImports: async () => [],
  brandTopics: async () => [{ id: 't1', name: 'Coffee grinders' }],
  isRunning: () => false,
}));
vi.mock('./kept-topic-prompts.js', () => ({ insertSuggestionRows: (rows) => insertRows(rows) }));
vi.mock('./prompt-suggestion-refresh.js', () => ({
  FANOUT_SOURCE: 'fanout',
  KEYWORDS_SOURCE: 'keywords',
  LIST_FULL: 'list_full',
  MAX_WAITING_SUGGESTIONS: 500,
  NO_CATALOG: 'no_catalog',
  NO_SOURCE_DATA: 'no_source_data',
  refreshBrandSuggestions: (...args) => refresh(...args),
  suggestionCountMax: () => 100,
}));
vi.mock('./prompt-writing.js', () => ({
  WRITING_LIMIT: 'writing_limit',
  WRITING_OFF: 'writing_off',
  writePrompts: (...args) => writePrompts(...args),
}));
vi.mock('./suggestion-source-counts.js', () => ({
  suggestionSourceCounts: async () => ({ gsc: 0, fanout: 0, followUp: 0 }),
}));

const { isWriting, readFillPlan, reviewFill, startFill, writeLaterParts } =
  await import('./prompt-fill.js');

const log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
const suggestion = (source, extra = {}) => {
  const row = {
    id: `s${++nextId}`,
    source,
    source_data: null,
    suggested_text: `${nextId}`,
    ...extra,
  };
  db.waiting.unshift(row);
  return row;
};
const start = async (mix, extra = {}) => {
  const { fill, written } = await startFill('b1', {
    orgId: 'o1',
    userId: 'u1',
    plan: {},
    mix,
    log,
    ...extra,
  });
  await written;
  return fill;
};
const part = (source) => db.fill.parts.find((p) => p.source === source);

beforeEach(() => {
  Object.assign(db, { fill: null, waiting: [], answers: [] });
  vi.clearAllMocks();
  refresh.mockImplementation(async (_brand, { count, source }) => {
    const as = { keywords: 'llm', follow_up: 'chatgpt' }[source] ?? source;
    for (let i = 0; i < count; i++) suggestion(as);
    return [...db.waiting];
  });
  insertRows.mockImplementation(async (rows) => rows.map((r) => suggestion('llm', r)));
});

describe('startFill', () => {
  it('uses the waiting suggestions first and writes only the rest', async () => {
    for (let i = 0; i < 6; i++) suggestion('llm');
    await start({ keywords: 10 });
    expect(part('keywords')).toMatchObject({ want: 10, state: 'ready' });
    expect(new Set(part('keywords').ids).size).toBe(10);
    const asked = refresh.mock.calls.reduce((sum, [, o]) => sum + o.count, 0);
    expect(asked).toBe(4);
    expect(db.fill.status).toBe('ready');
  });

  it('writes no more than what is waiting covers', async () => {
    for (let i = 0; i < 20; i++) suggestion('gsc');
    await start({ gsc: 10 });
    expect(refresh).not.toHaveBeenCalled();
    expect(part('gsc').ids).toHaveLength(10);
  });

  it("keeps the person's own prompts, without the ones tracked or repeated", async () => {
    await start(
      { own: 5 },
      { own: ['Best coffee grinder', 'tracked one', 'Best coffee grinder?'] },
    );
    expect(insertRows.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        suggested_text: 'Best coffee grinder',
        source_data: { own: true },
        topic_id: 't1',
      }),
    ]);
    expect(part('own').ids).toHaveLength(1);
  });

  it('leaves slots free when a source runs out', async () => {
    refresh.mockRejectedValue(Object.assign(new Error('none'), { code: 'no_source_data' }));
    await start({ gsc: 10 });
    expect(part('gsc')).toMatchObject({ state: 'empty', ids: [] });
    expect(db.fill.status).toBe('done');
    expect(log.error).not.toHaveBeenCalled();
  });

  it("says when the month's allowance is used up", async () => {
    writePrompts.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'writing_limit' }));
    await start({ keywords: 10 });
    expect(part('keywords').state).toBe('limit');
  });

  it('refuses a second fill while one is written', async () => {
    db.fill = { status: 'writing', updated_at: new Date().toISOString(), run_id: 'r0', parts: [] };
    await expect(start({ keywords: 5 })).rejects.toMatchObject({ status: 409, code: 'writing' });
  });

  it('stops when a newer fill took its place', async () => {
    refresh.mockImplementationOnce(async () => {
      db.fill = { ...db.fill, run_id: 'newer', parts: [] };
      return [suggestion('llm')];
    });
    await start({ keywords: 10 });
    expect(db.fill).toMatchObject({ run_id: 'newer', parts: [] });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('writeLaterParts', () => {
  const options = { orgId: 'o1', plan: {}, subscriptionStatus: 'active', log };

  it("writes a new brand's ChatGPT parts after its next run, once reviewed too", async () => {
    const fill = await start({ keywords: 5, fanout: 4 }, { later: ['fanout'] });
    expect(part('fanout')).toMatchObject({ state: 'tomorrow', ids: [] });
    expect(await reviewFill('b1', fill.run_id)).toBe(true);
    expect(db.fill.status).toBe('done');
    expect(await writeLaterParts('b1', options)).toEqual({ written: 4 });
    expect(part('fanout').state).toBe('ready');
    expect(part('keywords')).toMatchObject({ state: 'reviewed', ids: [] });
    expect(db.fill.status).toBe('ready');
    // Once written, the next run writes nothing.
    expect(await writeLaterParts('b1', options)).toEqual({ written: 0 });
  });

  it('tries an empty source again on the next runs, not forever', async () => {
    await start({ fanout: 4 }, { later: ['fanout'] });
    refresh.mockRejectedValue(Object.assign(new Error('none'), { code: 'no_source_data' }));
    await writeLaterParts('b1', options);
    expect(part('fanout').state).toBe('tomorrow');
    await writeLaterParts('b1', { ...options, now: Date.now() + 5 * 86_400_000 });
    expect(part('fanout').state).toBe('empty');
  });

  it('waits for the next run while the writing is held back', async () => {
    await start({ fanout: 4 }, { later: ['fanout'] });
    await writeLaterParts('b1', { ...options, stopped: async () => true });
    expect(part('fanout').state).toBe('tomorrow');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('writes nothing for a workspace whose plan is not active', async () => {
    await start({ fanout: 4 }, { later: ['fanout'] });
    await writeLaterParts('b1', { ...options, subscriptionStatus: 'canceled' });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('the rest', () => {
  it('counts waiting suggestions as what a source has, and a brand without answers as new', async () => {
    for (let i = 0; i < 3; i++) suggestion('gsc');
    const plan = await readFillPlan('b1', { free: 250, plan: {} });
    const of = (source) => plan.sources.find((s) => s.source === source);
    expect(of('gsc')).toMatchObject({ count: 3, state: 'ready' });
    expect(of('fanout').state).toBe('tomorrow');
  });

  it('takes a fill cut off long ago as not writing, and reviews only its own run', async () => {
    const old = new Date(Date.now() - 16 * 60_000).toISOString();
    expect(isWriting({ status: 'writing', updated_at: old })).toBe(false);
    await start({ keywords: 2 });
    expect(await reviewFill('b1', 'another')).toBe(false);
  });
});
