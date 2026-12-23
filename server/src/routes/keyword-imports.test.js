import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * /api/keyword-imports (#3645): an import started, its keywords sent in
 * chunks, its rounds started in the background and stopped. Every import
 * id is read within the caller's brand and organization; admins and
 * managers start, write and stop; a brand starts three rounds a day.
 */

let db;

function table(name) {
  let op = 'select';
  let payload = null;
  const filters = {};
  const result = (single = false) => {
    if (op === 'insert' || op === 'upsert' || op === 'update') {
      db.writes.push({ table: name, op, payload, filters: { ...filters } });
      if (name === 'keyword_imports' && op === 'insert') {
        return { data: { id: 'new-import' }, error: null };
      }
      return { data: null, error: null };
    }
    if (name === 'keyword_imports') {
      const row = db.imports.find((r) => r.id === filters.id) ?? null;
      return { data: single ? row : row ? [row] : [], error: null };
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
const job = vi.hoisted(() => ({ groupImport: vi.fn(), writeRound: vi.fn() }));
vi.mock('../lib/keyword-import-job.js', () => ({
  STALE_WORK_MS: 15 * 60 * 1000,
  groupImport: job.groupImport,
  writeRound: job.writeRound,
}));

const { default: router } = await import('./keyword-imports.js');

const MINE = '11111111-1111-4111-8111-111111111111';
const THEIRS = '22222222-2222-4222-8222-222222222222';
const BRAND = '33333333-3333-4333-8333-333333333333';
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
    writes: [],
  };
  job.groupImport.mockReset().mockResolvedValue(undefined);
  job.writeRound.mockReset().mockResolvedValue(undefined);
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
    expect(await res.json()).toEqual({ id: 'new-import' });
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

describe('rounds', () => {
  it('groups and writes in the background, answering at once', async () => {
    const res = await call('POST', `/${MINE}/start`);
    expect(res.status).toBe(202);
    expect(job.groupImport).toHaveBeenCalledWith(
      expect.objectContaining({ id: MINE, status: 'grouping' }),
    );
    expect(db.writes.some((w) => w.table === 'keyword_import_rounds' && w.op === 'insert')).toBe(
      true,
    );
  });

  it('holds a brand to three rounds a day', async () => {
    db.roundsToday = 3;
    const res = await call('POST', `/${MINE}/start`);
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe('rounds_per_day');
    expect(job.groupImport).not.toHaveBeenCalled();
  });

  it('starts no second round while one runs', async () => {
    db.imports[0] = imp({ status: 'ready', work_started_at: new Date().toISOString() });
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
