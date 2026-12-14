// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00623: what each workspace and brand used, for the staff Accounts page.
 * The repository has no database tests, so the SQL is read, as for the other
 * migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00623_'));
if (!file) throw new Error('no migration 00623');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(RAW);
const BODY = SQL.slice(SQL.indexOf('as $$'), SQL.lastIndexOf('$$')).trim();

describe('00623 applies in seconds: schema only', () => {
  it('fills, rewrites and indexes nothing, and adds no column', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).not.toMatch(/\b(?:create (?:unique )?index|add column|alter table)\b/);
  });

  it('adds one function that only reads', () => {
    expect(SQL.match(/create or replace function/g)).toHaveLength(1);
    expect(SQL).toContain(
      'create or replace function public.staff_account_usage(p_org_ids uuid[], p_since timestamptz)',
    );
    expect(SQL).toMatch(/language sql stable security definer set search_path = ''/);
    expect(BODY).not.toMatch(/\b(?:insert|update|delete)\b/);
  });
});

describe('00623 staff only', () => {
  it('is the service role’s alone, like the staff search', () => {
    expect(SQL).toContain(
      'revoke all on function public.staff_account_usage(uuid[], timestamptz) from public, anon, authenticated',
    );
    expect(SQL).toContain(
      'grant execute on function public.staff_account_usage(uuid[], timestamptz) to service_role',
    );
  });
});

describe('00623 what it counts', () => {
  it('reads only the workspaces asked for, since the time asked, never the demo brand', () => {
    expect(BODY).toContain('where b.organization_id = any (p_org_ids) and b.is_demo = false');
    for (const since of [
      'r.created_at >= p_since',
      'u.used_at >= p_since',
      's.used_at >= p_since',
      'd.created_at >= p_since',
      'o.created_at >= p_since',
      'su.used_at >= p_since',
    ]) {
      expect(BODY).toContain(since);
    }
  });

  it('charges us nothing for an AI call on the customer’s own key', () => {
    expect(BODY).toContain('coalesce(sum(u.cost_usd) filter (where not u.own_key), 0)');
  });

  it('ties an AI call to a brand only when it is one of the workspace’s own', () => {
    expect(BODY).toContain(
      'left join org_brands ob on ob.b_id = coalesce(ps.brand_id, a.brand_id, d.brand_id) and ob.org_id = u.organization_id',
    );
  });

  it('adds every source up by workspace and brand', () => {
    expect(BODY).toMatch(/from usage_rows ur group by ur\.org_id, ur\.b_id$/);
  });
});
