import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * Route-level tests for the Content Opportunities list's order, filters and
 * counts.
 *
 * One generation writes many opportunities at the same moment, often with
 * the same score, so the chosen order alone leaves ties the database may
 * break differently on each page. What's checked here is that every order
 * ends on the row's id, so paging never repeats or skips a row.
 */

let orders;
let ins;
let ors;
let maturity;
let listed;
let steadiness;
let server;
let baseUrl;

async function startApp() {
  vi.resetModules();
  vi.doMock('../lib/plan-guard.js', () => ({
    PlanLimitError: class PlanLimitError extends Error {},
    requireFeature: () => (req, res, next) => next(),
    enforceBriefQuota: vi.fn(),
    getBriefQuotaStatus: vi.fn(),
    getContentUsage: vi.fn(),
    getOpportunityRequestAllowance: vi.fn(),
    getOrgIdForUser: vi.fn(),
  }));
  vi.doMock('../lib/access.js', () => ({
    assertBrandAccess: vi.fn(),
    assertOpportunitiesAccess: vi.fn(),
    assertOpportunityAccess: vi.fn(),
    assertPromptAccess: vi.fn(),
  }));
  vi.doMock('../lib/job-manager.js', () => ({ createJob: vi.fn(), getJob: vi.fn() }));
  vi.doMock('../lib/job-runner.js', () => ({ runContentJob: vi.fn() }));
  // Every query resolves to an empty page; only the order() calls are kept.
  vi.doMock('../config/supabase.js', () => {
    const chain = new Proxy(
      {},
      {
        get: (_t, op) => {
          if (op === 'then') return (resolve) => resolve({ data: listed, error: null, count: 7 });
          if (op === 'in') {
            return (column, values) => {
              ins.push([column, values]);
              return chain;
            };
          }
          if (op === 'or') {
            return (filter) => {
              ors.push(filter);
              return chain;
            };
          }
          if (op === 'order') {
            return (column, options) => {
              orders.push([column, options?.ascending]);
              return chain;
            };
          }
          return () => chain;
        },
      },
    );
    return {
      default: {
        from: () => chain,
        rpc: async (fn) => (fn === 'cluster_steadiness' ? steadiness : { data: [], error: null }),
      },
    };
  });
  vi.doMock('../lib/prompt-clusters.js', () => ({ loadClusters: vi.fn() }));
  vi.doMock('../lib/opportunity-preview.js', () => ({
    loadOpportunityMaturity: vi.fn(async (brandId) => {
      if (maturity instanceof Error) throw maturity;
      return maturity ? { ...maturity, brandId } : null;
    }),
  }));
  vi.doMock('../lib/action-center/from-opportunity.js', () => ({ sendToActionCenter: vi.fn() }));
  vi.doMock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn() }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
    return { default: logger, logger };
  });

  const { default: router } = await import('./content.js');
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/api/content', router);

  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/content`;
}

const list = (query = '') => fetch(`${baseUrl}/brand/b1${query}`);

beforeEach(async () => {
  orders = [];
  ins = [];
  ors = [];
  maturity = null;
  listed = [];
  steadiness = { data: [], error: null };
  await startApp();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('GET /brand/:brandId order', () => {
  it('lists the newest first, ties in id order', async () => {
    const res = await list('?sort=newest');

    expect(res.status).toBe(200);
    expect(orders).toEqual([
      ['created_at', false],
      ['id', true],
    ]);
  });

  it('lists the oldest first, ties in id order', async () => {
    await list('?sort=oldest');

    expect(orders).toEqual([
      ['created_at', true],
      ['id', true],
    ]);
  });

  it('keeps the highest score first when no order is asked for, ties in id order', async () => {
    await list();

    expect(orders).toEqual([
      ['opportunity_score', false],
      ['id', true],
    ]);
  });
});

describe('GET /brand/:brandId open count (Content test 2026-11-19, item 10)', () => {
  it('counts the open ones apart from all statuses, for "Available"', async () => {
    const res = await list();
    expect(ins).toContainEqual(['status', ['new', 'reviewed', 'sent', 'in_progress']]);
    await expect(res.json()).resolves.toMatchObject({ total: 7, open: 7 });
  });

  it('counts a status picked as its own list', async () => {
    const res = await list('?status=done');
    expect(ins.some(([column]) => column === 'status')).toBe(false);
    await expect(res.json()).resolves.toMatchObject({ total: 7, open: 7 });
  });
});

describe('GET /brand/:brandId hide topics my site has', () => {
  const ON_SITE = 'source_data->consideredPages.is.null,decision.neq.create';

  it('leaves out new pages the site has pages like, on the list and its open count', async () => {
    const res = await list('?hide_on_site=1');

    expect(res.status).toBe(200);
    expect(ors).toEqual([ON_SITE, ON_SITE]);
  });

  it('lists them all when not asked', async () => {
    await list();

    expect(ors).toEqual([]);
  });
});

describe('GET /brand/:brandId funnel stage (owner, 2026-12-12)', () => {
  const INTENT = 'source_data->>intent';
  const NONE =
    'source_data->>intent.is.null,source_data->>intent.not.in.(how-to,what-is,problem-solving,comparison,vs-review,best-top,recommendation)';
  const intents = () => ins.filter(([column]) => column === INTENT).map(([, values]) => values);

  it("keeps a stage's opportunities by their question's intent, on the list and its open count", async () => {
    const res = await list('?stage=compare');

    expect(res.status).toBe(200);
    expect(intents()).toEqual([
      ['comparison', 'vs-review'],
      ['comparison', 'vs-review'],
    ]);
    await expect(res.json()).resolves.not.toHaveProperty('stages');
  });

  it('keeps the ones without a stage, a missing intent included', async () => {
    await list('?stage=none');

    expect(ors).toEqual([NONE, NONE]);
  });

  it('lists them all for a stage it does not know', async () => {
    await list('?stage=buy');

    expect(intents()).toEqual([]);
    expect(ors).toEqual([]);
  });

  it('counts each stage under the other filters when asked, its own stage aside', async () => {
    const res = await list('?stage=learn&with_stages=1');

    await expect(res.json()).resolves.toMatchObject({
      stages: { learn: 7, compare: 7, choose: 7, none: 7 },
    });
    // The list and its open count keep Learn; then one count per stage.
    expect(intents()).toEqual([
      ['how-to', 'what-is', 'problem-solving'],
      ['how-to', 'what-is', 'problem-solving'],
      ['how-to', 'what-is', 'problem-solving'],
      ['comparison', 'vs-review'],
      ['best-top', 'recommendation'],
    ]);
    expect(ors).toEqual([NONE]);
  });
});

describe('GET /brand/:brandId maturity (Preview → Firm)', () => {
  it('comes with the list, so its notice comes in with the rows', async () => {
    maturity = { state: 'preview', days: 2, need: 7 };
    const res = await list();
    await expect(res.json()).resolves.toMatchObject({
      maturity: { state: 'preview', days: 2, need: 7, brandId: 'b1' },
    });
  });

  it('is null when there is nothing to say', async () => {
    const res = await list();
    await expect(res.json()).resolves.toMatchObject({ maturity: null });
  });

  it('never fails the list when it cannot be read', async () => {
    maturity = new Error('boom');
    const res = await list();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ total: 7, maturity: null });
  });
});

describe('GET /brand/:brandId/maturity', () => {
  it("answers the brand's notice", async () => {
    maturity = { state: 'firm', need: 7, firmedAt: '2026-12-09T00:00:00.000Z', moves: [] };
    const res = await fetch(`${baseUrl}/brand/b1/maturity`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      notice: { state: 'firm', moves: [], brandId: 'b1' },
    });
  });
});

describe('GET /brand/:brandId by how steadily AI names the brand', () => {
  const opp = (id, over = {}) => ({
    id,
    status: 'new',
    cluster_id: 'c1',
    opportunity_score: 50,
    title: id,
    intent: 'best-top',
    ...over,
  });
  const unsteady = {
    data: [
      { cluster_id: 'c1', prompts: 2, answers: Array(30).fill(2), named: Array(30).fill(1) },
      { cluster_id: 'c2', steady: true },
    ],
    error: null,
  };

  it('labels and counts them beside the whole list', async () => {
    listed = [
      opp('a'),
      opp('b', { cluster_id: 'c2', status: 'in_progress' }),
      opp('c', { cluster_id: 'c9' }),
    ];
    steadiness = unsteady;
    const body = await (await list('?with_unsteady=1')).json();

    expect(body.total).toBe(7);
    expect(body.unsteadyCount).toBe(1);
    expect(body.opportunities[0].unsteady).toMatchObject({ prompts: 2, week: 0.5, month: 0.5 });
    expect(body.opportunities[1]).toMatchObject({ steady: true });
    expect(body.opportunities[2]).not.toHaveProperty('unsteady');
  });

  it('shows only them, paged, with every count theirs', async () => {
    listed = [
      opp('a'),
      opp('done', { status: 'done' }),
      opp('b', { intent: null }),
      opp('c', { cluster_id: 'c9' }),
    ];
    steadiness = unsteady;
    const body = await (await list('?unsteady=1&with_stages=1&limit=1&offset=1')).json();

    expect(body.opportunities.map((o) => o.id)).toEqual(['b']);
    expect(body).toMatchObject({ total: 2, open: 2, stages: { choose: 1, none: 1, learn: 0 } });
  });

  it('keeps the list when they are unread, but not the filter', async () => {
    listed = [opp('a')];
    steadiness = { data: null, error: { message: 'down' } };

    const plain = await list('?with_unsteady=1');
    expect(plain.status).toBe(200);
    expect(await plain.json()).toMatchObject({ unsteadyCount: null, total: 7 });
    expect((await list('?unsteady=1')).status).toBe(500);
  });
});
