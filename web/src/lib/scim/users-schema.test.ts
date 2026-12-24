// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SCIM Users' schema (00675, #3483 part 6), read from the SQL as the other
 * migration tests do: an identity waits for its account, and only the
 * service role may turn someone off or tie a sign-in to an identity.
 */

const sql = readFileSync(
  join(__dirname, '../../../../supabase/migrations/00675_scim_users.sql'),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

const FUNCTIONS = [
  'scim_member_for_email(uuid, text)',
  'scim_deactivate_identity(uuid, uuid, boolean)',
  'scim_identity_at_sign_in(uuid, uuid, boolean)',
];

describe('00675 SCIM Users schema', () => {
  it.each(FUNCTIONS)('%s: the service role only, security definer with no search path', (fn) => {
    expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated`);
    expect(sql).toContain(`grant execute on function public.${fn} to service_role`);
    expect(sql).not.toMatch(new RegExp(`${fn.replace(/[()]/g, '\\$&')} to [^;]*authenticated`));
  });

  it('runs every function with an empty search path', () => {
    const definers = sql.match(/security definer set search_path = ''/g) ?? [];
    expect(definers).toHaveLength(3);
  });

  it('keeps every SCIM row to its workspace', () => {
    expect(sql).toContain('where i.id = p_identity_id and i.organization_id = p_organization_id');
    expect(sql).toContain('where p.organization_id = p_organization_id');
  });

  it('never takes out the workspace’s last Admin', () => {
    expect(sql).toContain("'last_admin'");
  });

  it('writes no rows outside its functions: schema and functions only', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, "''");
    expect(outside).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/i);
  });
});
