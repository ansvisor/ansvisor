// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROMPT_ORIGIN_IDS } from './prompt-origin';

/**
 * 00751: prompts.added_from. The repository has no database tests, so the
 * SQL is read: nothing is backfilled, the read checks brand access, and every
 * name the app writes passes the column's check.
 */

const sql = readFileSync(
  fileURLToPath(
    new URL('../../../supabase/migrations/00751_prompt_added_from.sql', import.meta.url),
  ),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

const body = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$$;', start));
};

describe('00751', () => {
  it('backfills nothing and builds no index', () => {
    expect(sql).not.toMatch(/update public\.prompts\b/);
    expect(sql).not.toContain('create index');
    expect(sql).toContain('add column if not exists added_from jsonb;');
  });

  it("reads a brand's sources only for a person who can access it", () => {
    expect(body('brand_prompt_sources')).toContain('security definer');
    expect(body('brand_prompt_sources')).toContain('public.can_access_brand(p_brand_id)');
    expect(sql).toMatch(
      /revoke (all|execute) on function public\.brand_prompt_sources\(uuid\) from public, anon/,
    );
  });

  it('accepts every source the app writes', () => {
    const check = new RegExp(/added_from ->> 'source' ~ '([^']+)'/.exec(sql)![1]);
    for (const id of PROMPT_ORIGIN_IDS) expect(id).toMatch(check);
  });
});
