// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00639: company sign-in (SAML SSO). The repository has no database tests,
 * so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00639_'));
if (!file) throw new Error('no migration 00639');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const body = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  return SQL.slice(start, SQL.indexOf('$$;', start));
};

describe('00639', () => {
  it('applies in seconds: two new tables, no backfill', () => {
    const outsideFunctions = SQL.replace(/\$\$.*?\$\$/g, '');
    expect(outsideFunctions).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain('create table if not exists public.sso_connections');
    expect(SQL).toContain('create table if not exists public.sso_domains');
  });

  it('gives a workspace one connection and a domain one connection', () => {
    expect(SQL).toMatch(/organization_id uuid not null unique/);
    expect(SQL).toMatch(/provider_id uuid not null unique/);
    expect(SQL).toMatch(/domain text primary key/);
  });

  it('never makes a new person an Admin', () => {
    expect(SQL).toContain("check (default_role in ('manager', 'analyst'))");
  });

  it('lets only the workspace Admins read a connection, and only the server write', () => {
    expect(SQL).toContain('grant select on table public.sso_connections to authenticated;');
    expect(SQL).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* to authenticated/);
    expect(SQL).toMatch(/"sso_connections: admin select".*p\.role = 'admin'/);
    expect(SQL).not.toMatch(/sso_domains to authenticated/);
  });

  it('joins only a person in no workspace, keeping a member’s role and brands', () => {
    const join = body('join_sso_organization');
    expect(join).toContain('if v_profile.organization_id is not null then');
    expect(join).toContain("'other_workspace'");
    expect(join).toContain('p.organization_id = v_connection.organization_id');
    expect(join).toContain('v_role := v_member.role;');
    expect(join).toContain('b.organization_id = v_connection.organization_id');
    expect(join).toContain('not b.is_demo');
    expect(SQL).toContain(
      'revoke all on function public.join_sso_organization(uuid, uuid) from public, anon, authenticated;',
    );
    expect(SQL).toContain(
      'grant execute on function public.join_sso_organization(uuid, uuid) to service_role;',
    );
  });

  it('logs the new actions, every earlier action kept', () => {
    const check = SQL.slice(SQL.indexOf('add constraint staff_account_changes_action_check'));
    for (const action of [
      'contract_plan_assigned',
      'agency_plans_turned_on',
      'brand_stopped',
      'account_stopped',
      'plan_limit_changed',
      'automation_settings_changed',
      'daily_runs_changed',
      'sso_connected',
      'sso_changed',
      'sso_disconnected',
    ]) {
      expect(check, action).toContain(`'${action}'`);
    }
    expect(SQL).toContain('validate constraint staff_account_changes_action_check;');
  });
});
