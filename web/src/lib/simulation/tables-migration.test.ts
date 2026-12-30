import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

/** Customer simulation's tables (00813), read from the SQL. */
const sql = readFileSync(
  join(process.cwd(), '../supabase/migrations/00813_customer_simulation.sql'),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

const TABLES = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);

describe('the customer simulation tables', () => {
  it('are the five of them', () => {
    expect(TABLES).toEqual([
      'simulation_settings',
      'simulation_prompts',
      'simulation_audiences',
      'simulation_readings',
      'simulation_runs',
    ]);
  });

  it.each(TABLES)('%s: read by the people of its brand, written by the API only', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(
      `on public.${table} for select to authenticated using (brand_id in (select public.user_brand_ids()))`,
    );
  });

  it('gives a signed-in person no right but reading', () => {
    expect(sql).toMatch(/revoke all on table [^;]+ from public, anon, authenticated;/);
    const grants = [...sql.matchAll(/grant (\w+) on table ([^;]+?) to authenticated;/g)];
    expect(grants.map((m) => m[1])).toEqual(['select']);
    expect(sql).not.toMatch(/create policy "[^"]+" on \S+ for (?!select)/);
  });

  it('changes no row, so it applies in seconds', () => {
    expect(sql).not.toMatch(/\b(insert into|update public|delete from)\b/i);
  });
});
