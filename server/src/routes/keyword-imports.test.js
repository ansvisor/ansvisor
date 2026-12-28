import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/keyword-imports (#3645): an import started, its keywords sent in
 * chunks, grouped, its rounds started in the background and stopped. Every
 * import id is read within the caller's brand and organization; admins and
 * managers start, write and stop; a brand starts ten rounds a day. The
 * whole way, on tables kept in memory: keyword-imports-flow.test.js.
 */

let db;

function table(name) {
  let op = 'select';
  let payload = null;
  const filters = {};
  const result = (single = false) => {
    if (op === 'insert' || op === 'upsert' || op === 'update') {
      db.writes.push({ table: name, op, payload, filters: { ...filters } });
      if (op === 'insert') return { data: { id: `new-${name}` }, error: null };
      if (name === 'keyword_imports') return { data: [{ id: filters.id }], error: null };
      return { data: null, error: null };
    }
    if (name === 'keyword_imports') {
      const row = db.imports.find((r) => r.id === filters.id) ?? null;
      return { data: single ? row : row ? [row] : [], count: db.importsToday, error: null };
    }
    if (name === 'keyword_import_rounds') return { count: db.roundsToday, error: null };
    if (name === 'keyword_import_groups') return { data: [], error: null };
    return { data: [], error: null };
  };
  const chain = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
        }
        if (prop === 'single' || prop === 'maybeSingle') return async () => result(true);
        if (prop === 'insert' || prop === 'upsert' || prop === 'update') {
          return (r) => {
            op = prop;
            payload = r;
            return chain;
          };
        }
        if (prop === 'eq') {
          return (column, value) => {
            filters[column] = value;
            return chain;
          };
        }
        return () => chain;
      },
    },
  );
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (name) => table(name) } }));
vi.mock('../lib/plan-guard.js', () => ({
  requireFeature: () => (req, res, next) => next(),
}));
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: vi.fn(async (brandId) => {
    const brand = db.brands[brandId];
    // The caller is in organization o1: another's brand is not found.
    if (!brand || brand.org !== 'o1') {
      throw Object.assign(new Error('Brand not found'), { status: 404 });
    }
    return { orgId: brand.org };
  }),
  // A custom role (00670) on a built-in role may lack the permission asked for.
  assertRole: vi.fn(async (_user, roles, message, permission) => {
    if (!roles.includes(db.role) || (permission && db.lacks.includes(permission))) {
      throw Object.assign(new Error(message), { status: 403 });
    }
  }),
}));
const job = vi.hoisted(() => ({
  groupImport: vi.fn(),
  writeRound: vi.fn(),
  readOffer: vi.fn(),
  countWaiting: vi.fn(),
  dropUnwritten: vi.fn(),
}));
vi.mock('../lib/keyword-import-job.js', async (original) => ({ ...(await original()), ...job }));

const { default: router } = await import('./keyword-imports.js');

const MINE = '11111111-1111-4111-8111-111111111111';
const THEIRS = '22222222-2222-4222-8222-222222222222';
const BRAND = '33333333-3333-4333-8333-333333333333';
const G1 = '44444444-4444-4444-8444-444444444441';
const G2 = '44444444-4444-4444-8444-444444444442';
const offered = (id) => ({ id, stage: 'learn', ticked: true, keywords: [] });
let server;
let baseUrl;

const call = (method, path, body) =>
  fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const imp = (over = {}) => ({
  id: MINE,
  organization_id: 'o1',
  brand_id: BRAND,
  status: 'uploading',
  stop_reason: null,
  work_started_at: null,
  prompts_per_group: 5,
  ...over,
});

beforeEach(async () => {
  db = {
    role: 'manager',
    lacks: [],
    brands: { [BRAND]: { org: 'o1' }, b2: { org: 'o2' } },
    imports: [imp(), imp({ id: THEIRS, organization_id: 'o2', brand_id: 'b2' })],
    roundsToday: 0,
    importsToday: 0,
    writes: [],
  };
  job.groupImport.mockReset().mockResolvedValue(undefined);
  job.writeRound.mockReset().mockResolvedValue(undefined);
  job.dropUnwritten.mockReset().mockResolvedValue(undefined);
  job.countWaiting.mockReset().mockResolvedValue(0);
  job.readOffer
    .mockReset()
    .mockResolvedValue({ max: 10, prompts: 50, groups: [offered(G1), offered(G2)] });
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('POST /', () => {
  it("starts an import for a manager, in the brand's organization", async () => {
    const res = await call('POST', '/', { brandId: BRAND, fileName: 'kw.csv', promptsPerGroup: 3 });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'new-keyword_imports' });
    expect(db.writes[0].payload).toEqual(
      expect.objectContaining({ organization_id: 'o1', brand_id: BRAND, prompts_per_group: 3 }),
    );
  });

  it('refuses an analyst, and a count other than 3 or 5', async () => {
    expect((await call('POST', '/', { brandId: BRAND, promptsPerGroup: 4 })).status).toBe(400);
    db.role = 'analyst';
    expect((await call('POST', '/', { brandId: BRAND })).status).toBe(403);
  });

  it('refuses a custom role without the Prompts permission', async () => {
    db.lacks = ['prompts'];
    expect((await call('POST', '/', { brandId: BRAND })).status).toBe(403);
    expect(db.writes).toEqual([]);
  });
});

describe('PUT /:id/chunks/:seq', () => {
  const keywords = [{ text: 'hiking boots', volume: 1200 }];

  it('stores a chunk of its own import', async () => {
    const res = await call('PUT', `/${MINE}/chunks/0`, { keywords });
    expect(res.status).toBe(200);
    expect(db.writes[0]).toEqual(
      expect.objectContaining({ table: 'keyword_import_chunks', op: 'upsert' }),
    );
  });

  it("treats another organization's import as not found", async () => {
    expect((await call('PUT', `/${THEIRS}/chunks/0`, { keywords })).status).toBe(404);
    expect((await call('GET', `/${THEIRS}`)).status).toBe(404);
    expect((await call('GET', '/not-an-id')).status).toBe(404);
  });

  it('refuses a chunk past the twentieth and one once the import has started', async () => {
    expect((await call('PUT', `/${MINE}/chunks/20`, { keywords })).status).toBe(400);
    db.imports[0].status = 'writing';
    expect((await call('PUT', `/${MINE}/chunks/1`, { keywords })).status).toBe(409);
  });
});

describe('POST / — stages and the day', () => {
  it('keeps the stages ticked, in order, and refuses none or an unknown one', async () => {
    await call('POST', '/', { brandId: BRAND, stages: ['choose', 'learn'] });
    expect(db.writes[0].payload).toEqual(
      expect.objectContaining({ stages: ['learn', 'choose'], stage: null }),
    );
    expect((await call('POST', '/', { brandId: BRAND, stages: [] })).status).toBe(400);
    expect((await call('POST', '/', { brandId: BRAND, stages: ['buy'] })).status).toBe(400);
  });

  it('takes one stage, as the web before sent it', async () => {
    await call('POST', '/', { brandId: BRAND, stage: 'balanced' });
    expect(db.writes[0].payload).toEqual(
      expect.objectContaining({ stages: null, stage: 'balanced' }),
    );
  });

  it('holds a brand to ten lists a day', async () => {
    db.importsToday = 10;
    const res = await call('POST', '/', { brandId: BRAND });
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe('imports_per_day');
    expect(db.writes).toEqual([]);
  });
});

describe('grouping', () => {
  it('groups in the background, writes nothing and counts no round', async () => {
    db.roundsToday = 3;
    const res = await call('POST', `/${MINE}/start`);
    expect(res.status).toBe(202);
    expect(job.groupImport).toHaveBeenCalledWith(
      expect.objectContaining({ id: MINE, status: 'grouping' }),
    );
    expect(job.writeRound).not.toHaveBeenCalled();
    expect(db.writes.some((w) => w.table === 'keyword_import_rounds')).toBe(false);
  });

  it('starts once, for a manager only', async () => {
    db.role = 'analyst';
    expect((await call('POST', `/${MINE}/start`)).status).toBe(403);
    db.role = 'manager';
    db.imports[0].status = 'grouping';
    expect((await call('POST', `/${MINE}/start`)).status).toBe(409);
    expect(job.groupImport).not.toHaveBeenCalled();
  });
});

describe('rounds', () => {
  const pick = (id, stage = null) => ({ id, stage });
  beforeEach(() => {
    db.imports[0] = imp({ status: 'ready', stages: ['learn', 'compare'] });
  });

  it('writes the groups picked at their stages, and passes over the others', async () => {
    const res = await call('POST', `/${MINE}/next`, { groups: [pick(G2, 'compare')] });
    expect(res.status).toBe(202);
    expect(job.writeRound).toHaveBeenCalledWith(expect.objectContaining({ id: MINE }), {
      groups: [expect.objectContaining({ id: G2, stage: 'compare' })],
      skipped: [expect.objectContaining({ id: G1 })],
      most: expect.any(Number),
    });
  });

  it('writes every ticked group without a body, as the web before asked', async () => {
    expect((await call('POST', `/${MINE}/next`)).status).toBe(202);
    expect(job.writeRound.mock.calls[0][1].groups.map((g) => g.id)).toEqual([G1, G2]);
  });

  it('refuses a group it did not offer, a stage not ticked, and none at all', async () => {
    const next = (groups) => call('POST', `/${MINE}/next`, { groups });
    expect((await next([pick(THEIRS)])).status).toBe(409);
    expect((await next([pick(G1, 'choose')])).status).toBe(400);
    expect((await next([])).status).toBe(400);
    expect(job.writeRound).not.toHaveBeenCalled();
    expect(db.writes).toEqual([]);
  });

  it('refuses an analyst', async () => {
    db.role = 'analyst';
    expect((await call('POST', `/${MINE}/next`, { groups: [pick(G1)] })).status).toBe(403);
    expect(job.writeRound).not.toHaveBeenCalled();
  });

  it('holds a brand to ten rounds a day', async () => {
    db.roundsToday = 9;
    expect((await call('POST', `/${MINE}/next`)).status).toBe(202);
    job.writeRound.mockClear();
    db.roundsToday = 10;
    const res = await call('POST', `/${MINE}/next`);
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe('rounds_per_day');
    expect(job.writeRound).not.toHaveBeenCalled();
  });

  it('starts no second round while one runs', async () => {
    db.imports[0].work_started_at = new Date().toISOString();
    expect((await call('POST', `/${MINE}/next`)).status).toBe(409);
    db.imports[0].work_started_at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect((await call('POST', `/${MINE}/next`)).status).toBe(202);
    expect(job.writeRound).toHaveBeenCalled();
  });

  it('stops a running round', async () => {
    db.imports[0] = imp({ status: 'writing', work_started_at: new Date().toISOString() });
    expect((await call('POST', `/${MINE}/stop`)).status).toBe(200);
    expect(db.writes.at(-1).payload).toEqual(expect.objectContaining({ stop_reason: 'stopped' }));
  });
});

describe("the brand's list", () => {
  it("is not found for another organization's brand, read or changed", async () => {
    db.brands[THEIRS] = { org: 'o2' };
    expect((await call('GET', `/list?brandId=${THEIRS}`)).status).toBe(404);
    const body = { brandId: THEIRS, keywords: ['tents'] };
    expect((await call('POST', '/remove', body)).status).toBe(404);
    expect(db.writes).toEqual([]);
  });

  it('loses keywords by a manager only, a hundred at a time', async () => {
    const body = (n) => ({ brandId: BRAND, keywords: Array(n).fill('tents') });
    expect((await call('POST', '/remove', body(101))).status).toBe(400);
    expect((await call('POST', '/remove', body(0))).status).toBe(400);
    db.role = 'analyst';
    expect((await call('POST', '/remove', body(1))).status).toBe(403);
    expect(db.writes).toEqual([]);
  });
});
