import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/prompts/suggestions/:brandId/keep (owner, 2026-12-14): the
 * prompts By topic wrote that weren't ticked, kept as suggestions once Add
 * selected added the rest. A topic id counts only when the topic is the
 * brand's; a prompt the brand tracks, or one suggested already, is left out.
 */

let db;

function table(name) {
  let op = 'select';
  let row = null;
  const filters = {};
  const result = (single = false) => {
    if (op === 'insert') {
      const rows = Array.isArray(row) ? row : [row];
      db.inserts.push(...rows);
      if (db.insertConflict && Array.isArray(row)) {
        return { data: null, error: { code: '23505', message: 'duplicate key' } };
      }
      if (db.insertConflict && rows[0].suggested_text === db.insertConflict) {
        return { data: null, error: { code: '23505', message: 'duplicate key' } };
      }
      const data = rows.map((r, i) => ({ id: `new-${db.inserts.length}-${i}`, ...r }));
      return { data: single ? data[0] : data, error: null };
    }
    if (name === 'brands') {
      return { data: { id: 'b1', name: 'Acme', organization_id: 'o1' }, error: null };
    }
    if (name === 'profiles') {
      return { data: { organization_id: db.profileOrg, role: db.role }, error: null };
    }
    if (name === 'topics') {
      // Held to the brand and its organization, as the route asks.
      const rows = db.topics.filter(
        (t) =>
          t.brand_id === filters.brand_id &&
          t.org === filters['brands.organization_id'] &&
          (!filters.id || filters.id.includes(t.id)),
      );
      return { data: rows, error: null };
    }
    if (name === 'prompts') return { data: db.tracked.map((text) => ({ text })), error: null };
    if (name === 'prompt_suggestions') {
      return { data: db.waiting.map((text) => ({ suggested_text: text })), error: null };
    }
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
        if (prop === 'insert') {
          return (r) => {
            op = 'insert';
            row = r;
            return chain;
          };
        }
        if (prop === 'eq' || prop === 'in') {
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
  PlanLimitError: class extends Error {},
  enforceFeature: vi.fn(),
  reserveAiBudget: vi.fn(),
  getImproveQuotaStatus: vi.fn(),
  requireFeature: () => (req, res, next) => next(),
  reserveRelevanceAllowance: vi.fn(),
  settleRelevanceUsage: vi.fn(),
}));

const { default: router } = await import('./prompts.js');

const BRAND = 'b1';
const MINE = '11111111-1111-4111-8111-111111111111';
const THEIRS = '22222222-2222-4222-8222-222222222222';
let server;
let baseUrl;

const keep = (prompts) =>
  fetch(`${baseUrl}/suggestions/${BRAND}/keep`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompts }),
  });

beforeEach(async () => {
  db = {
    inserts: [],
    insertConflict: null,
    profileOrg: 'o1',
    role: 'admin',
    topics: [
      { id: MINE, name: 'Espresso', brand_id: 'b1', org: 'o1' },
      { id: THEIRS, name: 'Their topic', brand_id: 'b2', org: 'o2' },
    ],
    tracked: [],
    waiting: [],
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/api/prompts', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/prompts`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('POST /api/prompts/suggestions/:brandId/keep', () => {
  it('keeps each prompt as a suggestion, under its topic, with its stage', async () => {
    const res = await keep([
      { text: 'Best espresso beans for milk drinks?', topicId: MINE, stage: 'compare' },
      { text: 'How do I descale an espresso machine?', topicId: MINE, topic: 'Espresso' },
    ]);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ added: 2, alreadyTracked: 0, alreadySuggested: 0 });
    expect(db.inserts).toEqual([
      {
        brand_id: 'b1',
        suggested_text: 'Best espresso beans for milk drinks?',
        topic_name: 'Espresso',
        topic_id: MINE,
        source: 'llm',
        status: 'new',
        funnel_stage: 'compare',
      },
      {
        brand_id: 'b1',
        suggested_text: 'How do I descale an espresso machine?',
        topic_name: 'Espresso',
        topic_id: MINE,
        source: 'llm',
        status: 'new',
      },
    ]);
    expect(body.suggestions).toHaveLength(2);
  });

  it("never files one under another brand's topic", async () => {
    const res = await keep([{ text: 'Best grinder?', topicId: THEIRS, topic: 'Grinders' }]);

    expect(res.status).toBe(200);
    expect(db.inserts).toEqual([
      expect.objectContaining({ topic_id: null, topic_name: 'Grinders' }),
    ]);
  });

  it('leaves out a prompt the brand tracks or has suggested, Turkish letters and case aside', async () => {
    db.tracked = ['Best espresso beans?'];
    db.waiting = ['İyi bir kahve makinesi hangisi?'];

    const res = await keep([
      { text: 'best ESPRESSO beans', topicId: MINE },
      { text: 'iyi bir kahve makinesi hangisi', topicId: MINE },
      { text: 'Which milk froths best?', topicId: MINE },
      { text: 'Which milk froths best', topicId: MINE },
    ]);

    expect(await res.json()).toMatchObject({ added: 1, alreadyTracked: 1, alreadySuggested: 2 });
    expect(db.inserts.map((r) => r.suggested_text)).toEqual(['Which milk froths best?']);
  });

  it('still keeps the rest when a refresh suggested one of them meanwhile', async () => {
    db.insertConflict = 'Best grinder?';

    const res = await keep([
      { text: 'Best grinder?', topicId: MINE },
      { text: 'Best scale for pour over?', topicId: MINE },
    ]);

    expect(await res.json()).toMatchObject({ added: 1, alreadySuggested: 1 });
  });

  it('refuses a body it cannot read, before writing anything', async () => {
    expect((await keep([])).status).toBe(400);
    expect((await keep([{ text: '   ' }])).status).toBe(400);
    expect((await keep([{ text: 'Best grinder?', topicId: 'not-an-id' }])).status).toBe(400);
    expect((await keep([{ text: 'Best grinder?', stage: 'balanced' }])).status).toBe(400);
    expect((await keep(Array.from({ length: 201 }, (_, i) => ({ text: `q ${i}` })))).status).toBe(
      400,
    );
    expect(db.inserts).toEqual([]);
  });

  it('refuses an analyst, and a caller outside the brand’s organization', async () => {
    db.role = 'analyst';
    expect((await keep([{ text: 'Best grinder?' }])).status).toBe(403);
    db.role = 'admin';
    db.profileOrg = 'o2';
    expect((await keep([{ text: 'Best grinder?' }])).status).toBe(403);
    expect(db.inserts).toEqual([]);
  });
});
