// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/**
 * 00834: whoever makes a workspace is its admin, also after leaving a team on
 * another role. No database in these tests, so the SQL is read.
 */

const SQL = readFileSync(
  new URL('../../../supabase/migrations/00834_own_workspace_admin.sql', import.meta.url),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

it('makes only the person’s own join an admin, never one by the server', () => {
  expect(SQL).toContain('old.organization_id is null and new.organization_id is not null');
  expect(SQL).toMatch(/and not \(select rolbypassrls from pg_catalog\.pg_roles/);
});

it('runs after the guard that refuses a workspace others are in', () => {
  const name = /create trigger (\w+) before update of organization_id on public\.profiles/.exec(
    SQL,
  )?.[1];
  expect(name).toBe('profiles_own_workspace_admin');
  // Triggers of one kind fire by name.
  expect(name! > 'profiles_guard_server_columns').toBe(true);
});

it('helps those already stuck only when they are alone in a workspace with no brand', () => {
  const fill = SQL.slice(SQL.indexOf('update public.profiles p'));
  expect(fill).toContain('other.organization_id = p.organization_id and other.id <> p.id');
  expect(fill).toContain('b.organization_id = p.organization_id and not b.is_demo');
});
