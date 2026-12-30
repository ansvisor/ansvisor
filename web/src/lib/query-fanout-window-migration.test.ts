// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** 00746: Fan-outs' range added up in the database, a window at a time. */
const sql = readFileSync(
  resolve(process.cwd(), '../supabase/migrations/00746_query_fanout_window.sql'),
  'utf8',
);

describe('query_fanout_window (00746)', () => {
  it('refuses a brand the caller cannot open, before anything is read', () => {
    const guard = sql.indexOf('not public.can_access_brand(p_brand_id)');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(sql.indexOf('from public.prompt_results'));
    expect(sql).toContain('where pr.brand_id = p_brand_id');
  });

  it('is closed to signed-out callers', () => {
    expect(sql).toMatch(
      /revoke all on function public\.query_fanout_window[^;]*from public, anon;/,
    );
  });

  it('adds a function and nothing else', () => {
    expect(sql).not.toMatch(
      /^\s*(create\s+(unique\s+)?(index|table)|alter|insert|update|delete)\b/im,
    );
  });
});
