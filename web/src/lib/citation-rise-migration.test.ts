// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00782: Citations › Change › Rising's reads. The repository has no database
 * tests, so the SQL is read: functions only, the brand checked, the same
 * prompts in both weeks.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00782_'));
if (!file) throw new Error('no migration 00782');
const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

describe('00782 citation rise', () => {
  it('creates two functions and changes no table', () => {
    expect(SQL.match(/create or replace function public\.\w+/g)).toEqual([
      'create or replace function public.citation_url_rise',
      'create or replace function public.citation_url_rise_detail',
    ]);
    expect(SQL).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table|insert into)\b/,
    );
  });

  it('answers only a person who can access the brand, and never anon', () => {
    expect(SQL.match(/not public\.can_access_brand\(p_brand_id\) then return null;/g)).toHaveLength(
      2,
    );
    expect(SQL.match(/revoke execute on function [^;]* from public, anon;/g)).toHaveLength(2);
    // Page ids come from the browser: only the brand's own rows are read by them.
    expect(SQL).toMatch(/c\.url_id = any \(v_url_ids\) and c\.brand_id = p_brand_id/);
    expect(SQL.match(/where pr\.brand_id = p_brand_id/g)).toHaveLength(2);
  });

  it('counts only the prompts asked in both weeks', () => {
    expect(SQL).toMatch(/where a\.in_now and a\.in_prev \)/);
    expect(SQL).toMatch(/where a\.in_now and a\.in_prev group by/);
  });
});
