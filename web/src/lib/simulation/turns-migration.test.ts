// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** The line of the simulations' model calls (00838), read from the SQL. */
const sql = readFileSync(
  new URL('../../../../supabase/migrations/00838_simulation_turns.sql', import.meta.url),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');
const outside = sql.replace(/\$\$.*?\$\$/g, '');

it('is for the servers only', () => {
  expect(sql).toContain('alter table public.simulation_turns enable row level security');
  expect(sql).toContain(
    'revoke all on table public.simulation_turns from public, anon, authenticated;',
  );
  expect(sql).toContain(
    'revoke all on function public.take_simulation_turns(uuid, jsonb, integer, integer) from public, anon, authenticated;',
  );
  expect(sql).not.toMatch(/create policy|to (anon|authenticated);/);
});

it('gives turns to one process at a time', () => {
  expect(sql).toMatch(/begin perform pg_advisory_xact_lock\(/);
});

it('adds only columns with a constant default, and writes no row', () => {
  expect(
    outside.match(/add column if not exists \w+ \w+ not null default (false|0)/g),
  ).toHaveLength(4);
  expect(outside).not.toMatch(/\b(insert into|update public\.|delete from) /);
});
