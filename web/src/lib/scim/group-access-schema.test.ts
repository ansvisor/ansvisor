// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SCIM group access (00676, #3483 part 7), read from the SQL as the other
 * migration tests do: a mapping's team and role reach only the workspace's
 * people, never move its last Admin off Admin, and only the service role
 * applies them.
 */

const sql = readFileSync(
  join(__dirname, '../../../../supabase/migrations/00676_scim_group_access.sql'),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

describe('00676 SCIM group access', () => {
  it.each(['scim_apply_access(uuid, uuid[])', 'scim_identity_at_sign_in(uuid, uuid, boolean)'])(
    '%s: the service role only',
    (fn) => {
      expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated`);
      expect(sql).toContain(`grant execute on function public.${fn} to service_role`);
    },
  );

  it('runs its functions as definer with an empty search path, under the people lock', () => {
    expect(sql.match(/security definer set search_path = ''/g)).toHaveLength(2);
    expect(sql).toContain(
      "pg_advisory_xact_lock(hashtext('scim_member:' || p_organization_id::text))",
    );
  });

  it('keeps to the workspace and its active identities', () => {
    expect(sql).toContain('where i.organization_id = p_organization_id');
    expect(sql).toContain('and i.active');
    expect(sql).toContain('where p.organization_id = p_organization_id');
  });

  it('never moves the last Admin off Admin', () => {
    expect(sql).toContain("'last_admin'");
  });

  it('writes no rows outside its functions: schema and functions only', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, "''");
    expect(outside).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/i);
  });
});
