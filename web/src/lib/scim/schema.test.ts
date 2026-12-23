// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SCIM's schema (00674, #3483 part 5), read from the SQL as the other
 * migration tests do: the repository has no database tests. Every table is
 * the server's alone, the token is kept only as a hash, and only the service
 * role may replace or revoke it.
 */

const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/00674_scim.sql'), 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

const TABLES = [
  'scim_tokens',
  'scim_identities',
  'scim_groups',
  'scim_group_members',
  'scim_group_mappings',
  'scim_events',
];

describe('00674 SCIM schema', () => {
  it.each(TABLES)('%s: RLS on, nothing for people, the service role only', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(
      `revoke all on table public.${table} from anon, authenticated, service_role`,
    );
    expect(sql).toMatch(new RegExp(`grant [a-z, ]+ on table public\\.${table} to service_role;`));
    expect(sql).not.toMatch(new RegExp(`on (table )?public\\.${table}[^;]* to [^;]*authenticated`));
  });

  it('has no policy: people never read or write SCIM rows', () => {
    expect(sql).not.toMatch(/create policy/i);
  });

  it('keeps a token only as its SHA-256 and last four, one in use per workspace', () => {
    expect(sql).toMatch(
      /token_hash text not null unique check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/,
    );
    expect(sql).not.toMatch(/\btoken text\b/);
    expect(sql).toContain(
      'create unique index if not exists scim_tokens_one_active_key on public.scim_tokens (organization_id) where revoked_at is null',
    );
  });

  it('lets only the service role replace or revoke a token', () => {
    for (const fn of [
      'replace_scim_token(uuid, text, text, uuid)',
      'revoke_scim_token(uuid, uuid)',
    ]) {
      expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated`);
      expect(sql).toContain(`grant execute on function public.${fn} to service_role`);
    }
  });

  it('keeps group members and mappings in their own workspace', () => {
    expect(sql).toContain(
      'foreign key (group_id, organization_id) references public.scim_groups (id, organization_id) on delete cascade',
    );
    expect(sql).toContain(
      'foreign key (identity_id, organization_id) references public.scim_identities (id, organization_id) on delete cascade',
    );
    expect(sql).toContain('create trigger scim_group_mappings_check');
  });

  it('writes no rows: schema and functions only', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, "''");
    expect(outside).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/i);
  });
});
