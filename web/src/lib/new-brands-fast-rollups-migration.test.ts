// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00725: a brand added from now on reads the summed Topics and Perception
 * rollups at once. That holds only while the refreshes write those rows for
 * every brand, so the schema's current refreshes are read too.
 */

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../supabase/${path}`, import.meta.url)), 'utf8');
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(read('migrations/00725_new_brands_fast_rollups.sql'));
const SCHEMA = read('schema.sql');

/** The function's body as the schema last defines it. */
function lastBody(name: string): string {
  const start = SCHEMA.toLowerCase().lastIndexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  return oneLine(SCHEMA.slice(start).match(/\$(\w*)\$([\s\S]*?)\$\1\$/)![2]);
}

describe('a new brand reads the summed rollups from its first day', () => {
  it('lists it in both ready tables as it is added, and no demo brand', () => {
    expect(SQL).toContain('after insert on public.brands for each row');
    expect(SQL).toContain('if new.is_demo then return null');
    expect(SQL).toContain('insert into public.fast_rollups_ready (brand_id) values (new.id)');
    expect(SQL).toContain(
      'insert into public.mentions_terms_packed_ready (brand_id) values (new.id)',
    );
    expect(SQL.match(/on conflict \(brand_id\) do nothing/g)).toHaveLength(2);
  });

  it('fills nothing', () => {
    expect(SQL).not.toMatch(/\bselect\b/);
    expect(SQL).not.toContain('perform');
  });

  it('is only called by the trigger', () => {
    expect(SQL).toContain(
      'revoke all on function public.fast_rollups_new_brand() from public, anon, authenticated',
    );
  });

  it('holds because the refreshes write the summed rows for every brand', () => {
    const insights = lastBody('refresh_insights_daily');
    expect(insights).toContain('insert into public.topics_prompt_daily');
    expect(insights).toContain('insert into public.topics_competitor_daily');
    const terms = lastBody('refresh_mention_terms_daily');
    expect(terms).toContain('insert into public.mentions_terms_daily_all');
    expect(terms).toContain('perform public.pack_mention_terms_daily(');
    for (const body of [insights, terms]) {
      expect(body).not.toContain('fast_rollups_ready');
      expect(body).not.toContain('mentions_terms_packed_ready');
    }
  });
});
