import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let rows = [];
let failed = null;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({
        eq: () => ({ limit: async () => ({ data: failed ? null : rows, error: failed }) }),
      }),
    }),
  },
}));

const { addKeywordSearches, keywordRule, namesKeywords } = await import('./suggestion-keywords.js');

const log = { warn: vi.fn() };
const brand = { region: 'US', language: 'en' };
const row = (source = 'llm') => ({ source, source_data: source === 'llm' ? null : { query: 'q' } });

beforeEach(() => {
  rows = [];
  failed = null;
  log.warn.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('namesKeywords', () => {
  it("is for a brand's first list, where Google's figures can be read", async () => {
    vi.stubEnv('DATAFORSEO_LOGIN', '');
    expect(await namesKeywords('b1')).toBe(false);
    vi.stubEnv('DATAFORSEO_LOGIN', 'a');
    vi.stubEnv('DATAFORSEO_PASSWORD', 'b');
    expect(await namesKeywords('b1')).toBe(true);
    // One it had before, taken or dismissed.
    rows = [{ id: 's1' }];
    expect(await namesKeywords('b1')).toBe(false);
    rows = [];
    failed = { message: 'down' };
    expect(await namesKeywords('b1')).toBe(false);
  });
});

describe('addKeywordSearches', () => {
  it("puts each keyword people search on one row, with the country's figure", async () => {
    const entries = [
      { row: row(), keyword: 'Running Shoes' },
      { row: row(), keyword: 'running shoes' },
      { row: row(), keyword: 'left handed shoe laces' },
      { row: row('gsc'), keyword: 'trail shoes' },
      { row: row(), keyword: undefined },
    ];
    const lookup = vi.fn(async () => ({
      'running shoes': { volume: 12100 },
      'left handed shoe laces': { volume: 10 },
    }));
    await addKeywordSearches(entries, { brand, log, lookup });

    // One request, each keyword once, none for a row its own data is behind.
    expect(lookup).toHaveBeenCalledOnce();
    expect(lookup).toHaveBeenCalledWith(['running shoes', 'left handed shoe laces'], {
      locationCode: 2840,
      languageCode: 'en',
    });
    expect(entries.map((e) => e.row.source_data)).toEqual([
      { keyword: 'running shoes', searches: 12100, region: 'US' },
      null,
      null,
      { query: 'q' },
      null,
    ]);
  });

  it('leaves the list as it is when the lookup fails or takes too long', async () => {
    const entries = [{ row: row(), keyword: 'running shoes' }];
    await addKeywordSearches(entries, {
      brand,
      log,
      lookup: async () => {
        throw new Error('down');
      },
    });
    await addKeywordSearches(entries, {
      brand,
      log,
      lookup: () => new Promise(() => {}),
      timeoutMs: 5,
    });
    expect(entries[0].row.source_data).toBeNull();
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it("asks nothing without the brand's country", async () => {
    const lookup = vi.fn();
    await addKeywordSearches([{ row: row(), keyword: 'shoes' }], { brand: {}, log, lookup });
    expect(lookup).not.toHaveBeenCalled();
  });
});

it('asks for the keyword in the language of the list', () => {
  expect(keywordRule('Turkish')).toContain('in Turkish');
});
