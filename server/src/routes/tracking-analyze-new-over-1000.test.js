import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /analyze-new and GET /unanalyzed for a brand with more than 1,000
 * active prompts.
 *
 * Both read "every active prompt of the brand" in one PostgREST select,
 * which answers at most max_rows (1,000) rows: prompts past the first 1,000
 * were never candidates, so Analyze new prompts never asked them and the
 * unanalyzed list never showed them (the worker's own read was fixed the
 * same way: lib/active-prompts.js). The fake client here answers like
 * PostgREST: at most 1,000 rows a request, and the rest only when the caller
 * pages with `range`.
 */

const createJob = vi.fn();
const runTrackingJob = vi.fn();
const assertBrandAccess = vi.fn();

/** PostgREST's max_rows: what one request answers. */
const MAX_ROWS = 1000;
const PROMPT_COUNT = 1500;

const prompts = Array.from({ length: PROMPT_COUNT }, (_, i) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  text: `prompt ${i}`,
  category: 'branded',
  is_active: true,
  prompt_set_id: 'set-1',
}));

/** Every `in` filter the route sends, to keep one under PostgREST's URL limit. */
let inSizes = [];
/** The ranges the route asked for on the prompts table. */
let promptRanges = [];

function builder(table) {
  const filters = {};
  let range = null;
  let order = null;
  const chain = {
    select: () => chain,
    eq: (column, value) => {
      filters[column] = value;
      return chain;
    },
    in: (column, values) => {
      inSizes.push({ table, column, size: values.length });
      filters[column] = values;
      return chain;
    },
    gte: () => chain,
    limit: (n) => {
      filters.limit = n;
      return chain;
    },
    order: (column) => {
      order = column;
      return chain;
    },
    range: (from, to) => {
      if (table === 'prompts') promptRanges.push({ from, to, order });
      range = { from, to };
      return chain;
    },
    single: async () => {
      if (table === 'brands') {
        return { data: { id: 'b1', organization_id: 'org-1', is_active: true }, error: null };
      }
      return { data: null, error: null };
    },
    then: (resolve) => {
      if (table === 'prompt_sets') return resolve({ data: [{ id: 'set-1' }], error: null });
      if (table === 'prompts') {
        const setIds = filters.prompt_set_id ?? [];
        const asked = filters.id ? new Set(filters.id) : null;
        let rows = prompts.filter(
          (p) =>
            setIds.includes(p.prompt_set_id) &&
            (!asked || asked.has(p.id)) &&
            (filters.is_active === undefined || p.is_active === filters.is_active),
        );
        if (filters.limit) rows = rows.slice(0, filters.limit);
        // PostgREST answers max_rows a request: `range` says which, else the first.
        const from = range ? range.from : 0;
        const to = Math.min(range ? range.to : MAX_ROWS - 1, from + MAX_ROWS - 1);
        return resolve({ data: rows.slice(from, to + 1), error: null });
      }
      // No prompt has an answer yet: every prompt is new.
      return resolve({ data: [], error: null });
    },
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (table) => builder(table) } }));
vi.mock('../lib/job-manager.js', () => ({ createJob, getJob: vi.fn(), cancelJob: vi.fn() }));
vi.mock('../lib/job-runner.js', () => ({ runTrackingJob }));
vi.mock('../lib/tracking-quota.js', () => ({
  enforceOnDemandTrackingQuota: vi.fn(),
  TrackingQuotaError: class TrackingQuotaError extends Error {},
}));
vi.mock('../lib/access.js', () => ({
  assertBrandAccess,
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(async () => true),
  assertRole: vi.fn(async () => 'manager'),
}));

const { default: router } = await import('./tracking.js');

function handlerOf(path) {
  return router.stack.find((layer) => layer.route?.path === path).route.stack[0].handle;
}

async function call(handler, { body = {}, params = {} } = {}) {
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
    params,
    user: { id: 'u1' },
    log: { error: vi.fn() },
    app: { get: () => null },
  };
  await handler(req, res);
  return res;
}

describe('a brand with more than 1,000 active prompts', () => {
  beforeEach(() => {
    inSizes = [];
    promptRanges = [];
    createJob.mockReset().mockResolvedValue({ id: 'job-1' });
    runTrackingJob.mockReset();
    assertBrandAccess.mockReset().mockResolvedValue({
      brand: { id: 'b1', organization_id: 'org-1', is_demo: false, is_active: true },
      orgId: 'org-1',
      role: 'manager',
    });
  });

  it('analyze-new asks every active prompt, not the first 1,000', async () => {
    const res = await call(handlerOf('/analyze-new'), { body: { brandId: 'b1' } });

    expect(res.body).toMatchObject({ success: true, jobId: 'job-1', newCount: PROMPT_COUNT });
    expect(createJob.mock.calls[0][0].data.promptIds).toHaveLength(PROMPT_COUNT);
  });

  it('unanalyzed lists every active prompt, and keeps its id filter at 100', async () => {
    const res = await call(handlerOf('/unanalyzed/:brandId'), { params: { brandId: 'b1' } });

    expect(res.body.count).toBe(PROMPT_COUNT);
    expect(res.body.prompts).toHaveLength(PROMPT_COUNT);
    const idFilters = inSizes.filter((f) => f.column === 'prompt_id');
    expect(idFilters.length).toBeGreaterThan(0);
    expect(Math.max(...idFilters.map((f) => f.size))).toBeLessThanOrEqual(100);
  });
});
