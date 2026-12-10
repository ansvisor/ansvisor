import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { auditContextOf } from '../lib/audit/context.js';
import { pageOutline } from '../lib/audit/page-outline.js';

/**
 * Route-level tests for a page's Target prompts: GET
 * /api/audits/:id/target-prompts reads the audit, checks the caller reaches
 * its brand, then reads only that brand's prompts, pages, suggestions and
 * answers.
 */

const BRAND = '11111111-1111-1111-1111-111111111111';
const PAGE = 'https://shop.example/running-shoes';

let tables;
let reads;
let server;
let baseUrl;
let brandAccess;
let noOutlineColumn;

const OUTLINE = pageOutline(
  auditContextOf({
    url: PAGE,
    statusCode: 200,
    html: `<html><head><title>Running shoes</title></head><body><main><article>
      <h1>Running shoes</h1><p>Light running shoes for road and trail.</p>
      <h2>Running shoe brands</h2><p>The brands runners ask for most, from racing flats to trainers.</p>
    </article></main><footer>Free returns within 30 days.</footer></body></html>`,
    robotsTxt: null,
    llmsTxt: null,
  }),
);

function query(table) {
  const filters = {};
  let columns = '';
  let one = false;
  const builder = {
    select: (cols) => ((columns = cols), builder),
    eq: (col, val) => ((filters[col] = val), builder),
    neq: (col, val) => ((filters[`!${col}`] = val), builder),
    in: (col, vals) => ((filters[col] = vals), builder),
    gte: (col, val) => ((filters[`>=${col}`] = val), builder),
    order: () => builder,
    limit: () => builder,
    range: (from, to) => ((filters.range = [from, to]), builder),
    maybeSingle: () => ((one = true), builder),
    single: () => ((one = true), builder),
    then: (resolve) => {
      reads.push({ table, columns, filters: { ...filters } });
      if (table === 'site_audits' && noOutlineColumn && columns.includes('page_outline')) {
        return resolve({
          data: null,
          error: { code: '42703', message: 'column site_audits.page_outline does not exist' },
        });
      }
      let rows = tables[table] ?? [];
      // That database's audits have no outline to read.
      if (table === 'site_audits' && noOutlineColumn) {
        rows = rows.map(({ page_outline: _outline, ...row }) => row);
      }
      for (const [col, val] of Object.entries(filters)) {
        if (col === 'range' || col.startsWith('!') || col.startsWith('>=')) continue;
        const valueOf = (r) => (col === 'prompt_sets.brand_id' ? r.prompt_sets?.brand_id : r[col]);
        rows = rows.filter((r) =>
          Array.isArray(val) ? val.includes(valueOf(r)) : valueOf(r) === val,
        );
      }
      if (filters.range) rows = rows.slice(filters.range[0], filters.range[1] + 1);
      return resolve({ data: one ? (rows[0] ?? null) : rows, error: null });
    },
  };
  return builder;
}

async function startApp() {
  vi.resetModules();
  vi.doMock('../config/supabase.js', () => ({ default: { from: (t) => query(t) } }));
  vi.doMock('../lib/access.js', () => ({ assertBrandAccess: (id) => brandAccess(id) }));
  vi.doMock('../lib/plan-guard.js', () => ({
    requireFeature: () => (req, res, next) => next(),
    enforceSiteAuditQuota: vi.fn(),
    getSiteAuditQuotaStatus: vi.fn(),
    getOrgIdForUser: vi.fn(),
    PlanLimitError: class PlanLimitError extends Error {},
  }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    return { default: logger, logger };
  });
  const { default: router } = await import('./audits.js');
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/audits', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/audits`;
}

beforeEach(async () => {
  reads = [];
  noOutlineColumn = false;
  brandAccess = async () => ({ id: BRAND });
  tables = {
    site_audits: [
      {
        id: 'a1',
        brand_id: BRAND,
        url: PAGE,
        final_url: PAGE,
        status: 'completed',
        page_outline: OUTLINE,
      },
    ],
    brands: [{ id: BRAND, site_type: 'ecommerce' }],
    brand_domains: [{ brand_id: BRAND, domain: 'shop.example', is_primary: true }],
    prompts: [
      {
        id: 'p1',
        text: 'best running shoe brands',
        is_active: true,
        prompt_sets: { brand_id: BRAND },
      },
      {
        id: 'p2',
        text: 'gifts for new runners',
        is_active: true,
        prompt_sets: { brand_id: BRAND },
      },
      {
        id: 'x1',
        text: 'best running shoe brands',
        is_active: true,
        prompt_sets: { brand_id: 'other-brand' },
      },
    ],
    prompt_target_urls: [{ id: 't1', prompt_id: 'p2', url: `${PAGE}/` }],
    site_pages: [
      {
        brand_id: BRAND,
        url: PAGE,
        title: 'Running shoes',
        h1: 'Running shoes',
        description: null,
      },
    ],
    prompt_suggestions: [
      {
        id: 's1',
        brand_id: BRAND,
        status: 'new',
        suggested_text: 'running shoe brands for beginners',
        est_volume: 2400,
        source: 'llm',
      },
    ],
    prompt_results: [
      { id: 'r1', brand_id: BRAND, prompt_id: 'p1', mention_count: 1 },
      { id: 'r2', brand_id: BRAND, prompt_id: 'p1', mention_count: 0 },
    ],
  };
  await startApp();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  vi.doUnmock('../config/supabase.js');
  vi.doUnmock('../lib/access.js');
  vi.doUnmock('../lib/plan-guard.js');
  vi.doUnmock('../lib/logger.js');
});

describe('GET /api/audits/:id/target-prompts', () => {
  it('lists the prompts aimed at the page, their answer and visibility, and the suggestions that fit', async () => {
    const res = await fetch(`${baseUrl}/a1/target-prompts`);
    expect(res.status).toBe(200);
    const { targetPrompts } = await res.json();
    expect(targetPrompts).toMatchObject({
      pageUrl: PAGE,
      siteType: 'ecommerce',
      answerRead: true,
      aimedTotal: 2,
      trackedTotal: 2,
      visibilityDays: 7,
    });
    expect(targetPrompts.aimed.map((r) => [r.promptId, r.source, r.answer])).toEqual([
      ['p2', 'linked', 'no'],
      ['p1', 'matched', 'yes'],
    ]);
    expect(targetPrompts.aimed[1].visibility).toEqual({ mentioned: 1, answers: 2 });
    expect(targetPrompts.suggested).toEqual([
      expect.objectContaining({ suggestionId: 's1', estVolume: 2400 }),
    ]);
    expect(targetPrompts.others).toEqual([]);
  });

  it('reads only the audit’s brand’s rows', async () => {
    await fetch(`${baseUrl}/a1/target-prompts`);
    const byTable = (t) => reads.filter((r) => r.table === t);
    expect(byTable('prompts')[0].filters['prompt_sets.brand_id']).toBe(BRAND);
    expect(byTable('site_pages')[0].filters.brand_id).toBe(BRAND);
    expect(byTable('prompt_suggestions')[0].filters.brand_id).toBe(BRAND);
    expect(byTable('prompt_results')[0].filters.brand_id).toBe(BRAND);
    // Target URLs and answers only of the brand's own prompts.
    expect(byTable('prompt_target_urls')[0].filters.prompt_id).toEqual(['p1', 'p2']);
    expect(byTable('prompt_results')[0].filters.prompt_id).toEqual(['p2', 'p1']);
  });

  it('is not found for an audit that doesn’t exist', async () => {
    const res = await fetch(`${baseUrl}/missing/target-prompts`);
    expect(res.status).toBe(404);
  });

  it('refuses a caller who can’t reach the audit’s brand, before reading anything of it', async () => {
    brandAccess = async () => {
      throw Object.assign(new Error('Brand not found'), { status: 404 });
    };
    const res = await fetch(`${baseUrl}/a1/target-prompts`);
    expect(res.status).toBe(404);
    expect(reads.map((r) => r.table)).toEqual(['site_audits']);
  });

  it('still lists the prompts on a database without the outline, with no answer', async () => {
    noOutlineColumn = true;
    const res = await fetch(`${baseUrl}/a1/target-prompts`);
    expect(res.status).toBe(200);
    const { targetPrompts } = await res.json();
    expect(targetPrompts.answerRead).toBe(false);
    expect(targetPrompts.aimed.map((r) => [r.promptId, r.answer])).toEqual([
      ['p2', null],
      ['p1', null],
    ]);
  });
});
