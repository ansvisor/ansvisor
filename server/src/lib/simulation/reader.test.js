import { APICallError } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDb } from './memory-db.test-util.js';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() };
  return { logger, default: logger };
});
vi.mock('../plan-guard.js', () => ({ quotaPeriodStart: async () => new Date('2026-12-01') }));
vi.mock('../chat-notices/simulation-stopped.js', () => ({ notifySimulationStopped: vi.fn() }));
const keys = vi.hoisted(() => ({ can: true }));
vi.mock('../own-ai-key.js', async (original) => ({
  ...(await original()),
  canReadOwnKeys: () => keys.can,
  ownKeyInPlan: (org) => org?.plan === 'enterprise' && !org.contract_plan,
  readOwnKey: async (_org, provider) =>
    provider === 'openai' ? { apiKey: 'sk-1', settings: {} } : null,
}));
vi.mock('../chat-notices/own-key.js', () => ({ notifyOwnKeyFailure: vi.fn() }));
const { chooseReader, openReader, readReader, saveReader } = await import('./reader.js');
const { ownModel, ownCostUsd, modelsOf } = await import('./own-models.js');

const NOW = Date.now();
const ID = 'openai:openai/gpt-6.1-terra';
let db;
let spent;
const run = (over = {}, setup = {}) => ({
  id: 'r0',
  brand_id: 'b1',
  status: 'done',
  finished_at: new Date(NOW - 60_000).toISOString(),
  answers_read: 4,
  setup: { prompts: ['p1@TR'], reader: ID, trial: true, ...setup },
  ...over,
});
beforeEach(() => {
  keys.can = true;
  spent = 0;
  const memory = memoryDb({
    organizations: [{ id: 'o1', plan: 'enterprise', contract_plan: null }],
    simulation_readers: [
      {
        organization_id: 'o1',
        own_key: true,
        provider: 'openai',
        model: 'openai/gpt-6.1-terra',
        deployment: null,
        monthly_usd: 10,
      },
    ],
    organization_ai_keys: [
      { organization_id: 'o1', provider: 'openai', key_last4: 'abcd', active: false, settings: {} },
    ],
    simulation_runs: [],
    simulation_usage: [
      {
        run_id: 'r0',
        own_usd: 0.05,
        own_use: {
          readUsd: 0.04,
          writeUsd: 0.01,
          reads: 4,
          written: 2,
          answers: 4,
          results: 2,
          inputTokens: 900,
          outputTokens: 100,
        },
      },
    ],
  });
  // `setup->>reader` looks into the set-up, as PostgREST does.
  db = {
    ...memory,
    from: (name) => {
      const query = memory.from(name);
      const { eq } = query;
      query.eq = (column, value) => eq(column.replace('->>', '.'), value);
      return query;
    },
    rpc: async () => ({ data: spent }),
  };
});
const choose = (prompts) => chooseReader({ orgId: 'o1', brandId: 'b1', prompts }, { db });

describe('chooseReader', () => {
  it('leaves our model where none is chosen, and on every other plan', async () => {
    db.tables.simulation_readers[0].own_key = false;
    expect(await choose(['p1@TR', 'p2@TR'])).toBeNull();
    db.tables.simulation_readers[0].own_key = true;
    db.tables.organizations[0].contract_plan = 'agency_10';
    expect(await choose(['p1@TR', 'p2@TR'])).toBeNull();
  });

  it('wants one prompt first, for each model', async () => {
    await expect(choose(['p1@TR', 'p2@TR'])).rejects.toMatchObject({ code: 'try_first' });
    expect(await choose(['p1@TR'])).toEqual({ keep: { reader: ID, trial: true }, counted: null });
    db.tables.simulation_runs = [run()];
    expect(await choose(['p1@TR', 'p2@TR'])).toEqual({ keep: { reader: ID }, counted: 'p1@TR' });
    db.tables.simulation_readers[0].model = 'openai/gpt-6.1-sol';
    await expect(choose(['p1@TR', 'p2@TR'])).rejects.toMatchObject({ code: 'try_first' });
  });

  it('counts the tried prompt again a day later, after a whole run, or when it isn’t picked', async () => {
    db.tables.simulation_runs = [run({ finished_at: new Date(NOW - 25 * 3600_000).toISOString() })];
    expect((await choose(['p1@TR', 'p2@TR'])).counted).toBeNull();
    db.tables.simulation_runs = [run()];
    expect((await choose(['p2@TR', 'p3@TR'])).counted).toBeNull();
    db.tables.simulation_runs = [run({}, { trial: undefined })];
    expect((await choose(['p1@TR', 'p2@TR'])).counted).toBeNull();
  });

  it('refuses a key that is gone, failing or unreadable, and a month that is spent', async () => {
    db.tables.organization_ai_keys[0].failing_since = '2026-12-30';
    await expect(choose(['p1@TR'])).rejects.toMatchObject({ code: 'own_key', status: 409 });
    db.tables.organization_ai_keys[0].failing_since = null;
    keys.can = false;
    await expect(choose(['p1@TR'])).rejects.toMatchObject({ code: 'own_key' });
    keys.can = true;
    spent = 10;
    await expect(choose(['p1@TR'])).rejects.toMatchObject({ code: 'spending_limit', status: 403 });
    db.tables.organization_ai_keys = [];
    await expect(choose(['p1@TR'])).rejects.toMatchObject({ code: 'own_key' });
  });
});

describe('readReader', () => {
  const read = (role) => readReader({ orgId: 'o1', brandId: 'b1', role }, { db });

  it('tells Admins what a result cost, and managers no amounts', async () => {
    db.tables.simulation_runs = [run()];
    spent = 2;
    const admin = await read('admin');
    expect(admin).toMatchObject({ own: true, spentUsd: 2, monthlyUsd: 10, canChange: true });
    expect(admin.last).toEqual({ runId: 'r0', unit: 'p1@TR', answers: 4, tokens: 1000, usd: 0.05 });
    expect(admin.measured).toEqual({
      perAnswerUsd: 0.01,
      perResultUsd: 0.02,
      perTopicUsd: 0.005,
    });
    expect(admin.toRead).toEqual({});
    const manager = await read('manager');
    expect(manager).toMatchObject({
      spentUsd: null,
      monthlyUsd: null,
      measured: null,
      toRead: null,
      canChange: false,
    });
    expect(manager.last.usd).toBeNull();
  });

  it('knows what an answer costs from the last run that read one', async () => {
    const reads = (id, hour, reads) => {
      db.tables.simulation_runs.push(run({ id, finished_at: `2026-12-30T${hour}:00:00Z` }));
      db.tables.simulation_usage.push({ run_id: id, own_usd: 0, own_use: { ...reads } });
    };
    reads('r1', '10', { readUsd: 0.5, reads: 2, answers: 6, results: 2 });
    reads('r2', '11', { readUsd: 0, reads: 0, answers: 6, results: 2 });
    expect((await read('admin')).measured).toMatchObject({ perAnswerUsd: 0.25 });
    db.tables.simulation_runs.shift();
    expect((await read('admin')).measured).toBeNull();
  });

  it('is not there on other plans, or where the server can’t read keys and none is chosen', async () => {
    keys.can = false;
    expect(await read('admin')).not.toBeNull();
    db.tables.simulation_readers = [];
    expect(await read('admin')).toBeNull();
    keys.can = true;
    expect(await read('admin')).toMatchObject({ own: false, model: null });
    db.tables.organizations[0].plan = 'growth';
    expect(await read('admin')).toBeNull();
  });
});

describe('saveReader', () => {
  const choice = { own: true, provider: 'openai', model: 'openai/gpt-6.1-sol', monthlyUsd: 50 };
  const save = (over) => saveReader({ orgId: 'o1', userId: 'u1' }, { ...choice, ...over }, { db });

  it('keeps the choice alone, no key', async () => {
    await save();
    expect(JSON.stringify(db.tables.simulation_readers)).not.toContain('sk-');
    expect(db.tables.simulation_readers.at(-1)).toMatchObject({
      own_key: true,
      model: 'openai/gpt-6.1-sol',
      monthly_usd: 50,
    });
  });

  it('refuses what the key can’t run, a provider without a key, and other plans', async () => {
    await expect(save({ model: 'google/gemini-4-argon' })).rejects.toMatchObject({ status: 400 });
    await expect(
      save({ provider: 'google', model: 'google/gemini-4-argon' }),
    ).rejects.toMatchObject({ code: 'own_key' });
    await expect(save({ provider: 'azure' })).rejects.toMatchObject({ code: 'invalid' });
    db.tables.organizations[0].plan = 'growth';
    await expect(save()).rejects.toMatchObject({ status: 403 });
  });
});

describe('openReader', () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 0 };
  const job = { text: 'Quiet rooms.', cut: false, needs: [] };
  const open = (over = {}) =>
    openReader({ id: 'r1', setup: { reader: ID } }, 'o1', {
      db,
      ask: async () => ({ object: null, usage }),
      ...over,
    });

  it('has nothing to do on our model', async () => {
    const ours = await openReader({ id: 'r1', setup: {} }, 'o1', { db });
    expect([ours.reader, ours.used()]).toEqual([undefined, null]);
  });

  it('stops when another model was chosen meanwhile', async () => {
    db.tables.simulation_readers[0].own_key = false;
    await expect(open()).rejects.toMatchObject({ code: 'own_key' });
  });

  it('adds up what it spends and stops before the limit is passed', async () => {
    spent = 6;
    const ask = vi.fn(async () => ({ object: null, usage }));
    const reader = await open({ ask });
    await reader.page(job);
    await reader.page(job);
    expect(ask).toHaveBeenCalledTimes(2);
    await expect(reader.page(job)).rejects.toMatchObject({ code: 'spending_limit' });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(reader.used({ results: 1 })).toMatchObject({ own_usd: 4, own_use: { results: 1 } });
  });

  it('stops for good on a key that is turned down, marks it and tells the Admins', async () => {
    const ask = vi.fn(async () => {
      throw new APICallError({
        message: 'No',
        url: 'x',
        requestBodyValues: {},
        statusCode: 401,
      });
    });
    const mark = vi.fn(async () => false);
    const notify = vi.fn(async () => {});
    const reader = await open({ ask, mark, notify });
    const stop = await reader.page(job).catch((err) => err);
    expect(stop).toMatchObject({ code: 'own_key', failure: { class: 'invalid' } });
    await expect(reader.page(job)).rejects.toBe(stop);
    expect(ask).toHaveBeenCalledTimes(1);
    await reader.told(stop);
    expect(mark).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      orgId: 'o1',
      runId: 'r1',
      provider: 'openai',
      reason: 'invalid',
    });
    // Chat's own notice says it already.
    mark.mockResolvedValue(true);
    await reader.told(stop);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('goes on after an error that isn’t the key’s', async () => {
    const reader = await open({
      ask: async () => {
        throw new Error('timeout');
      },
    });
    await expect(reader.page(job)).rejects.toThrow('timeout');
  });
});

it('prices a call at the list price, and offers each provider its own models', () => {
  const terra = ownModel('openai', 'openai/gpt-6.1-terra');
  expect(ownCostUsd(terra, { inputTokens: 100_000, outputTokens: 10_000 })).toBeCloseTo(0.15);
  expect(ownCostUsd(terra, { inputTokens: 300_000, outputTokens: 0 })).toBeCloseTo(0.6);
  expect(ownModel('anthropic', 'openai/gpt-6.1-terra')).toBeNull();
  expect(modelsOf('azure')).toEqual(modelsOf('openai'));
  for (const provider of ['anthropic', 'openai', 'google', 'azure', 'openrouter'])
    expect(modelsOf(provider).length).toBeGreaterThan(1);
});
