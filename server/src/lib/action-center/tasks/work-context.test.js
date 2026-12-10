import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { MAX_WORK_PROMPTS, readWorkContext, workPromptIds } from './work-context.js';

/**
 * What an action's tasks can name beyond its payload (AC maturity plan,
 * PR 2), read with the admin client: its kept prompts are read back as the
 * brand's own, so an id on the payload never reaches another brand's rows.
 */

const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const P3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

let queries;
let rows;
let errors;

/** A stand-in for the admin client that records each query's calls. */
const db = {
  from: (table) => {
    const query = { table, calls: [] };
    queries.push(query);
    const chain = {};
    for (const method of ['select', 'eq', 'in', 'order', 'limit']) {
      chain[method] = (...args) => {
        query.calls.push([method, ...args]);
        return chain;
      };
    }
    const result = () => ({
      data: errors[table] ? null : (rows[table] ?? []),
      error: errors[table] ?? null,
    });
    chain.then = (resolve) => resolve(result());
    chain.maybeSingle = async () => {
      const { data, error } = result();
      return { data: data?.[0] ?? null, error };
    };
    return chain;
  },
};

const callsOf = (table, method) =>
  (queries.find((q) => q.table === table)?.calls ?? []).filter((call) => call[0] === method);

beforeEach(() => {
  queries = [];
  errors = {};
  rows = {
    prompts: [
      { id: P1, text: ' First prompt ' },
      { id: P2, text: 'Second prompt' },
    ],
    brands: [{ site_type: null, industry: null, shopping_mode_enabled: false }],
    site_pages: [{ url: 'https://site.example/guides/a', title: 'A', h1: null, description: null }],
  };
});

describe('workPromptIds', () => {
  it('keeps valid ids once, at most as many as the action keeps', () => {
    const many = Array.from(
      { length: 60 },
      (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`,
    );
    expect(workPromptIds({ promptIds: [P1, P1, 'nope', 7, P2] })).toEqual([P1, P2]);
    expect(workPromptIds({ promptIds: many })).toHaveLength(MAX_WORK_PROMPTS);
    expect(workPromptIds({})).toEqual([]);
  });
});

describe('readWorkContext', () => {
  it("reads its prompts back as the brand's own, in the payload's order", async () => {
    const out = await readWorkContext(BRAND, { promptIds: [P3, P2, P1] }, { db });
    expect(callsOf('prompts', 'eq')).toEqual([['eq', 'prompt_sets.brand_id', BRAND]]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P3, P2, P1]]]);
    expect(callsOf('prompts', 'select')[0][1]).toContain('prompt_sets!inner(brand_id)');
    expect(callsOf('brands', 'eq')).toEqual([['eq', 'id', BRAND]]);
    // P3 isn't the brand's: it isn't named.
    expect(out.prompts).toEqual([
      { id: P2, text: 'Second prompt' },
      { id: P1, text: 'First prompt' },
    ]);
  });

  it('reads no prompts for an action that keeps none', async () => {
    const out = await readWorkContext(BRAND, {}, { db });
    expect(queries.some((q) => q.table === 'prompts')).toBe(false);
    expect(out.prompts).toEqual([]);
  });

  it("reads the brand's pages only when the work writes a new page", async () => {
    const out = await readWorkContext(BRAND, { contentExists: false }, { db });
    expect(callsOf('site_pages', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(callsOf('site_pages', 'limit')).toEqual([['limit', 500]]);
    expect(out.pages).toHaveLength(1);

    queries = [];
    const update = await readWorkContext(BRAND, { pages: ['https://site.example/a'] }, { db });
    expect(queries.some((q) => q.table === 'site_pages')).toBe(false);
    expect(update.pages).toEqual([]);
  });

  it('says the kind of site only when something does', async () => {
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBeNull();

    rows.brands = [{ site_type: 'app', industry: null, shopping_mode_enabled: true }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('app');

    rows.brands = [{ site_type: null, industry: 'SaaS', shopping_mode_enabled: true }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('ecommerce');

    rows.brands = [{ site_type: null, industry: 'Travel & Hospitality' }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('b2c');
  });

  it('throws on a failed read, so the caller plans without it', async () => {
    errors.site_pages = { message: 'boom' };
    await expect(readWorkContext(BRAND, { contentExists: false }, { db })).rejects.toThrow(
      'site_pages read: boom',
    );
  });
});
