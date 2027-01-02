import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /analyze-new with the prompt ids a bulk import sends (up to 1,000).
 * One PostgREST `in` filter over that many ids fails, and the route used to
 * read the failure as "nothing new", so a large import never got its first
 * analysis. These pin that every `in` filter stays at 100 ids and that a
 * failed lookup is an error, not `newCount: 0`.
 */

const createJob = vi.fn();
const runTrackingJob = vi.fn();
const assertBrandAccess = vi.fn();

let inSizes = [];
let failTable = null;
// Answers the brand's prompts have, each with the day it came: a prompt's read
// embeds those on or after its `gte` day, if any, up to its `limit`.
let answers = [];
let resultsSince = [];
// How many of a prompt's answers each read may bring.
let answersRead = [];

function builder(table) {
  const filters = {};
  let since = null;
  let embeds = false;
  let embedded = Infinity;
  const chain = {
    select: (columns) => {
      embeds = table === 'prompts' && /prompt_results\(/.test(columns ?? '');
      return chain;
    },
    limit: (n, { referencedTable } = {}) => {
      if (referencedTable === 'prompt_results') embedded = n;
      return chain;
    },
    eq: () => chain,
    gte: (column, value) => {
      if (embeds && column === 'prompt_results.created_at') {
        since = value;
        resultsSince.push(value);
      }
      return chain;
    },
    in: (column, values) => {
      inSizes.push({ table, column, size: values.length });
      filters[column] = values;
      return chain;
    },
    single: async () => {
      if (table === 'brands') {
        return { data: { id: 'b1', organization_id: 'org-1', is_active: true }, error: null };
      }
      if (table === 'profiles') return { data: { organization_id: 'org-1' }, error: null };
      return { data: null, error: null };
    },
    then: (resolve) => {
      if (table === failTable || (embeds && failTable === 'prompt_results'))
        return resolve({ data: null, error: new Error('URI too long') });
      if (table === 'prompt_sets') return resolve({ data: [{ id: 'set-1' }], error: null });
      if (table === 'prompts') {
        // By default no prompt has results yet: every imported prompt is new.
        const rows = (filters.id ?? []).map((id) => {
          if (!embeds) return { id };
          answersRead.push(embedded);
          const own = answers.filter((a) => a.promptId === id && (!since || a.at >= since));
          return {
            id,
            prompt_results: own.slice(0, embedded).map((_, i) => ({ id: `${id}-${i}` })),
          };
        });
        return resolve({ data: rows, error: null });
      }
      return resolve({ data: [], error: null });
    },
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (table) => builder(table) } }));
vi.mock('../lib/job-manager.js', () => ({ createJob, getJob: vi.fn(), cancelJob: vi.fn() }));
const readActivePrompts = vi.hoisted(() => vi.fn());
vi.mock('../lib/active-prompts.js', () => ({ readActivePrompts }));
vi.mock('../lib/job-runner.js', () => ({ runTrackingJob }));
const enforceOnDemandTrackingQuota = vi.hoisted(() => vi.fn());
vi.mock('../lib/tracking-quota.js', () => {
  class TrackingQuotaError extends Error {
    statusCode = 429;
    body = { success: false, code: 'daily_ceiling' };
  }
  return {
    enforceOnDemandTrackingQuota,
    TrackingQuotaError,
    askedEnoughToday: () => new TrackingQuotaError(),
  };
});
// The caller reaches the brand; the route reads whether it is paused from it.
vi.mock('../lib/access.js', () => ({
  assertBrandAccess,
  // The caller may (the role rule's own tests: run-roles.test.js).
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(async () => true),
  assertRole: vi.fn(async () => 'manager'),
}));

const { default: router } = await import('./tracking.js');

const handler = router.stack.find((layer) => layer.route?.path === '/analyze-new').route.stack[0]
  .handle;

const checkHandler = router.stack.find((layer) => layer.route?.path === '/check').route.stack[0]
  .handle;

const analyzeNew = (body) => call(handler, body);
const check = (body) => call(checkHandler, body);

async function call(route, body) {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  const req = {
    body,
    user: { id: 'u1' },
    log: { error: vi.fn() },
    app: { get: () => null },
  };
  await route(req, res);
  return res;
}

const ids = Array.from(
  { length: 1000 },
  (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
);

describe('POST /analyze-new', () => {
  beforeEach(() => {
    inSizes = [];
    failTable = null;
    answers = [];
    resultsSince = [];
    createJob.mockReset().mockResolvedValue({ id: 'job-1' });
    runTrackingJob.mockReset();
    assertBrandAccess.mockReset().mockResolvedValue({
      brand: { id: 'b1', organization_id: 'org-1', is_demo: false, is_active: true },
      orgId: 'org-1',
      role: 'manager',
    });
  });

  it('submits all 1,000 imported prompts with no `in` filter over 100 ids', async () => {
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids });

    expect(res.body).toMatchObject({ success: true, jobId: 'job-1', newCount: 1000 });
    expect(createJob.mock.calls[0][0].data.promptIds).toHaveLength(1000);
    const idFilters = inSizes.filter((f) => f.column !== 'prompt_set_id');
    expect(idFilters.length).toBeGreaterThanOrEqual(20);
    expect(Math.max(...idFilters.map((f) => f.size))).toBeLessThanOrEqual(100);
  });

  it('reads one answer a prompt, so many answers never push a prompt out of the read', async () => {
    answersRead = [];
    answers = ids
      .slice(0, 100)
      .flatMap((promptId) =>
        Array.from({ length: 30 }, () => ({ promptId, at: '2026-12-01T00:00:00.000Z' })),
      );

    const res = await analyzeNew({ brandId: 'b1', promptIds: ids.slice(0, 101) });

    expect(res.body).toMatchObject({ newCount: 1 });
    expect(new Set(answersRead)).toEqual(new Set([1]));
  });

  it('fails instead of reporting nothing new when a lookup errors', async () => {
    failTable = 'prompt_results';

    const res = await analyzeNew({ brandId: 'b1', promptIds: ids });

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false });
    expect(createJob).not.toHaveBeenCalled();
  });
});

describe('POST /analyze-new for prompts just resumed', () => {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const startOfToday = today.toISOString();
  const lastWeek = new Date(today.getTime() - 7 * 86_400_000).toISOString();
  const [older, fresh, never] = ids;

  beforeEach(() => {
    inSizes = [];
    failTable = null;
    resultsSince = [];
    // One answered before its pause, one already today, one never.
    answers = [
      { promptId: older, at: lastWeek },
      { promptId: fresh, at: new Date(today.getTime() + 3_600_000).toISOString() },
    ];
    createJob.mockReset().mockResolvedValue({ id: 'job-1' });
    assertBrandAccess.mockReset().mockResolvedValue({
      brand: { id: 'b1', organization_id: 'org-1', is_demo: false, is_active: true },
      orgId: 'org-1',
      role: 'manager',
    });
  });

  it('tracks a resumed prompt answered before its pause, and leaves out one answered today', async () => {
    const res = await analyzeNew({
      brandId: 'b1',
      promptIds: [older, fresh, never],
      resumed: true,
    });

    expect(res.body).toMatchObject({ success: true, jobId: 'job-1', newCount: 2 });
    expect(createJob.mock.calls[0][0].data.promptIds).toEqual([older, never]);
    expect(resultsSince).toEqual([startOfToday]);
  });

  it('still tracks only prompts never answered without the flag', async () => {
    const res = await analyzeNew({ brandId: 'b1', promptIds: [older, fresh, never] });

    expect(res.body).toMatchObject({ success: true, newCount: 1 });
    expect(createJob.mock.calls[0][0].data.promptIds).toEqual([never]);
    expect(resultsSince).toEqual([]);
  });

  it('ignores the flag without prompt ids: a whole brand is never re-asked this way', async () => {
    await analyzeNew({ brandId: 'b1', resumed: true });

    expect(resultsSince).toEqual([]);
  });

  it('starts nothing when every resumed prompt was answered today', async () => {
    const res = await analyzeNew({ brandId: 'b1', promptIds: [fresh], resumed: true });

    expect(res.body).toMatchObject({ success: true, newCount: 0 });
    expect(createJob).not.toHaveBeenCalled();
  });
});

describe("the tracking router's brand refusal", () => {
  beforeEach(() => {
    failTable = null;
    createJob.mockReset().mockResolvedValue({ id: 'job-1' });
    assertBrandAccess.mockReset();
  });

  it('answers in its own shape, with the code, and queues nothing', async () => {
    assertBrandAccess.mockRejectedValueOnce(
      Object.assign(new Error("You don't have access to this brand"), {
        status: 403,
        code: 'no_brand_access',
      }),
    );
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids.slice(0, 2) });
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      success: false,
      message: "You don't have access to this brand",
      code: 'no_brand_access',
    });
    expect(createJob).not.toHaveBeenCalled();
  });

  it('says a brand that is gone is not found, without a code', async () => {
    assertBrandAccess.mockRejectedValueOnce(
      Object.assign(new Error('Brand not found'), { status: 404 }),
    );
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids.slice(0, 2) });
    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ success: false, message: 'Brand not found' });
  });

  it('fails, not refuses, when the check itself fails', async () => {
    assertBrandAccess.mockRejectedValueOnce(new Error('connection reset'));
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids.slice(0, 2) });
    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false });
  });
});

describe('POST /analyze-new past the day’s limit for tracking now (00811)', () => {
  beforeEach(() => {
    failTable = null;
    answers = [];
    createJob.mockReset().mockResolvedValue({ id: 'job-1' });
    assertBrandAccess.mockReset().mockResolvedValue({
      brand: { id: 'b1', organization_id: 'org-1', is_demo: false, is_active: true },
      orgId: 'org-1',
      role: 'manager',
    });
  });
  afterEach(() => enforceOnDemandTrackingQuota.mockReset());

  it('tracks what fits and names those left for the daily run', async () => {
    enforceOnDemandTrackingQuota.mockResolvedValue({ room: 600, org: {} });
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids });
    expect(res.body).toMatchObject({ jobId: 'job-1', newCount: 600 });
    expect(res.body.laterIds).toEqual(ids.slice(600));
    expect(createJob.mock.calls[0][0].data.promptIds).toEqual(ids.slice(0, 600));
  });

  it('names none when all fit', async () => {
    enforceOnDemandTrackingQuota.mockResolvedValue({ room: 1000, org: {} });
    const res = await analyzeNew({ brandId: 'b1', promptIds: ids });
    expect(res.body).toMatchObject({ newCount: 1000 });
    expect(res.body).not.toHaveProperty('laterIds');
  });
  describe('POST /check, a run of the whole brand', () => {
    const active = ids.slice(0, 5).map((id) => ({ id, regions: ['TR'] }));
    beforeEach(() => {
      readActivePrompts.mockReset().mockResolvedValue({ data: active, error: null });
      // Two of the five have today's answers: three are left to ask.
      answers = active
        .slice(0, 2)
        .map(({ id }) => ({ promptId: id, at: new Date().toISOString() }));
    });

    it('goes ahead when what is left to ask fits, and keeps what it was measured on', async () => {
      enforceOnDemandTrackingQuota.mockResolvedValue({ room: 3, org: { plan: 'enterprise' } });
      const res = await check({ brandId: 'b1' });
      expect(res.statusCode).toBe(200);
      expect(createJob.mock.calls[0][0].data.counted).toEqual(ids.slice(2, 5));
    });

    it('starts nothing when it does not fit', async () => {
      enforceOnDemandTrackingQuota.mockResolvedValue({ room: 2, org: { plan: 'enterprise' } });
      const res = await check({ brandId: 'b1' });
      expect(res.statusCode).toBe(429);
      expect(res.body.code).toBe('daily_ceiling');
      expect(createJob).not.toHaveBeenCalled();
    });

    it('measures nothing without the limit, nor for one prompt', async () => {
      enforceOnDemandTrackingQuota.mockResolvedValue({ room: null, org: {} });
      await check({ brandId: 'b1' });
      enforceOnDemandTrackingQuota.mockResolvedValue({ room: 1, org: {} });
      await check({ brandId: 'b1', promptId: ids[0] });
      expect(readActivePrompts).not.toHaveBeenCalled();
      expect(createJob).toHaveBeenCalledTimes(2);
    });
  });
});
