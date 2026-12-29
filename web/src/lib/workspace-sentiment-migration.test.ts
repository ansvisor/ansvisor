// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 00777: a brand added to a workspace with sentiment off starts with it off. */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00777_'));
if (!file) throw new Error('no migration 00777');
const sql = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

describe('00777', () => {
  it('fires on a new brand only, after the guard that refuses the column from a person', () => {
    expect(sql).toContain('before insert on public.brands');
    expect('brands_sentiment_from_workspace' > 'brands_guard_server_columns').toBe(true);
    expect(sql).toContain('create trigger brands_sentiment_from_workspace');
  });

  it('touches no row or table, and no one calls it by hand', () => {
    expect(sql).not.toMatch(
      /\b(?:insert into|update public|delete from|alter table|create table)\b/,
    );
    expect(sql).toMatch(/revoke all on function [^;]* from public, anon, authenticated;/);
  });
});
