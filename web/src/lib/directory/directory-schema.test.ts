// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Google Workspace provisioning's schema (00687, #3701), read from the SQL
 * as the other migration tests do: the server's table alone, and no secret
 * in it.
 */

const sql = readFileSync(
  join(__dirname, '../../../../supabase/migrations/00687_directory_sync.sql'),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

describe('00687 directory sync schema', () => {
  it('is the server’s alone: RLS on, no policy, nothing for people', () => {
    expect(sql).toContain('alter table public.directory_connections enable row level security');
    expect(sql).toContain(
      'revoke all on table public.directory_connections from anon, authenticated, service_role',
    );
    expect(sql).toMatch(/grant [a-z, ]+ on table public\.directory_connections to service_role;/);
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/to [^;]*authenticated/);
  });

  it('keeps one connection per workspace, and no key, token or password', () => {
    expect(sql).toContain(
      'organization_id uuid primary key references public.organizations (id) on delete cascade',
    );
    expect(sql).not.toMatch(/\b(key|token|secret|password|private)\w* text\b/i);
  });

  it('writes no rows: schema only', () => {
    expect(sql).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/i);
  });
});
