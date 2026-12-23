// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_ROLE_BASES,
  MAX_CUSTOM_ROLES,
  MAX_TEAMS,
  PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  allowedPermissionsFor,
  customRolePermissions,
  isCustomRoleBase,
  isPermission,
  permissionsOf,
} from './permissions';

/**
 * 00670: custom roles and teams. The repository has no database tests, so
 * the SQL is read, as for the other migrations, and compared with the web's
 * copy of the permissions (permissions.ts).
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00670_'));
if (!file) throw new Error('no migration 00670');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const body = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  if (start === -1) throw new Error(`no function ${name}`);
  return SQL.slice(start, SQL.indexOf('$$;', start));
};

/** The quoted words of the first `array[...]` after `after` in a function's body. */
const arrayAfter = (fn: string, after: string) => {
  const text = body(fn);
  const from = text.indexOf(after);
  const start = text.indexOf('array[', from);
  return [...text.slice(start, text.indexOf(']', start)).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
};

describe('00670', () => {
  it('applies in seconds: new tables and one nullable column, no backfill', () => {
    const outsideFunctions = SQL.replace(/\$\$.*?\$\$/g, '');
    expect(outsideFunctions).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    for (const table of ['custom_roles', 'teams', 'team_members', 'team_brands']) {
      expect(SQL).toContain(`create table if not exists public.${table} (`);
    }
    expect(SQL).toContain(
      'alter table public.profiles add column if not exists custom_role_id uuid references public.custom_roles (id) on delete set null;',
    );
  });

  it('has the same permissions as the web, in the same order', () => {
    expect(arrayAfter('permission_catalogue', 'select')).toEqual([...PERMISSIONS]);
    expect(arrayAfter('role_default_permissions', "when 'manager'")).toEqual([
      ...ROLE_DEFAULT_PERMISSIONS.manager,
    ]);
    expect(arrayAfter('role_default_permissions', "when 'analyst'")).toEqual([
      ...ROLE_DEFAULT_PERMISSIONS.analyst,
    ]);
    expect(arrayAfter('role_default_permissions', "when 'agency_partner'")).toEqual([
      ...ROLE_DEFAULT_PERMISSIONS.agency_partner,
    ]);
    expect(body('role_default_permissions')).toContain(
      "when 'admin' then public.permission_catalogue()",
    );
    expect(arrayAfter('custom_role_allowed_permissions', "when 'manager'")).toEqual([
      'members',
      'billing',
    ]);
    expect(SQL).toContain(`count(*) from public.custom_roles r`);
    expect(SQL).toContain(`) >= ${MAX_CUSTOM_ROLES} then`);
    expect(SQL).toContain(`) >= ${MAX_TEAMS} then`);
  });

  it('builds a custom role on Manager or Analyst only, never more than its base', () => {
    expect(SQL).toContain(
      `base_role public.user_role not null check (base_role in ('${CUSTOM_ROLE_BASES.join("', '")}'))`,
    );
    expect(SQL).toContain(
      'check (permissions <@ public.custom_role_allowed_permissions(base_role))',
    );
    expect(SQL).toContain("check ('view' = any (permissions))");
    expect(body('guard_custom_role_update')).toContain(
      'if new.base_role is distinct from old.base_role then',
    );
  });

  it('lets only the server set a person’s custom role, on their role in their workspace', () => {
    const guard = body('guard_profile_server_columns');
    expect(guard).toContain('if new.custom_role_id is distinct from old.custom_role_id then');
    // 00388's checks stay.
    expect(guard).toContain('if new.role is distinct from old.role then');
    expect(guard).toContain('if new.brand_scope is distinct from old.brand_scope then');
    expect(guard).toContain('if new.menu_shown is distinct from old.menu_shown');
    const check = body('check_profile_custom_role');
    expect(check).toContain('r.organization_id = new.organization_id');
    expect(check).toContain('and r.base_role = new.role');
    expect(body('reset_profile_custom_role')).toContain('new.custom_role_id := null;');
  });

  it('asks about someone else only with the service role, as can_access_brand', () => {
    const rule = body('has_permission');
    expect(rule).toContain('security definer');
    expect(rule).toContain(
      "when p_user_id is distinct from auth.uid() and coalesce(auth.role(), '') <> 'service_role' then false",
    );
    expect(rule).toContain("when p.role = 'admin' then true");
    expect(rule).toContain('and r.base_role = p.role');
    expect(rule).toContain('p.organization_id is not null');
    expect(SQL).toContain(
      'revoke all on function public.has_permission(text, uuid) from public, anon;',
    );
  });

  it('keeps one team per person, a team’s people and brands in its workspace', () => {
    expect(SQL).toMatch(
      /create table if not exists public\.team_members \( user_id uuid primary key/,
    );
    expect(SQL).toContain(
      'foreign key (team_id, organization_id) references public.teams (id, organization_id) on delete cascade',
    );
    expect(body('check_team_member_organization')).toContain(
      'p.id = new.user_id and p.organization_id = new.organization_id',
    );
    expect(body('check_team_brand_organization')).toContain(
      'b.id = new.brand_id and b.organization_id = new.organization_id',
    );
    expect(body('check_team')).toContain('+ coalesce(new.ai_share_pct, 0) > 100');
    expect(body('forget_profile_team')).toContain(
      'tm.organization_id is distinct from new.organization_id',
    );
  });

  it('lets people read only their own workspace’s rows, and only the server write', () => {
    for (const table of ['custom_roles', 'teams', 'team_members', 'team_brands']) {
      expect(SQL).toContain(`alter table public.${table} enable row level security;`);
      expect(SQL).toContain(`revoke all on table public.${table} from anon, authenticated;`);
      expect(SQL).toContain(`grant select on table public.${table} to authenticated;`);
    }
    expect(SQL).not.toMatch(/grant [^;]*(insert|update|delete|all)[^;]* to authenticated/);
    // A team's brands: brand by brand, by whoever sees the brand (an Admin sees every one).
    expect(SQL).toContain(
      '"team_brands: brand select" on public.team_brands for select to authenticated using (brand_id in (select public.user_brand_ids()));',
    );
  });
});

describe('permissions', () => {
  it('gives an Admin every permission and the built-in roles theirs', () => {
    expect(permissionsOf('admin')).toEqual(PERMISSIONS);
    expect(permissionsOf('manager')).not.toContain('members');
    expect(permissionsOf('manager')).not.toContain('billing');
    expect(permissionsOf('analyst')).toEqual(['view', 'daily']);
    expect(permissionsOf('agency_partner')).toEqual(['view', 'daily']);
  });

  it('gives a person their custom role’s permissions only on its base', () => {
    const editor = { base_role: 'manager', permissions: ['view', 'drafts', 'publish'] };
    expect(permissionsOf('manager', editor)).toEqual(['view', 'drafts', 'publish']);
    // On another role the custom role means nothing: the built-in role's.
    expect(permissionsOf('analyst', editor)).toEqual(['view', 'daily']);
    // An Admin keeps everything.
    expect(permissionsOf('admin', editor)).toEqual(PERMISSIONS);
  });

  it('never lets a custom role hold more than its base', () => {
    expect(allowedPermissionsFor('analyst')).toEqual(['view', 'daily']);
    expect(allowedPermissionsFor('manager')).toEqual(PERMISSIONS);
    expect(customRolePermissions('analyst', ['view', 'publish'])).toBeNull();
    expect(customRolePermissions('manager', ['view', 'keys'])).toBeNull();
    expect(customRolePermissions('manager', ['publish', 'drafts', 'publish'])).toEqual([
      'view',
      'drafts',
      'publish',
    ]);
  });

  it('knows its own words', () => {
    expect(isPermission('publish')).toBe(true);
    expect(isPermission('keys')).toBe(false);
    expect(isCustomRoleBase('manager')).toBe(true);
    expect(isCustomRoleBase('admin')).toBe(false);
    expect(isCustomRoleBase('agency_partner')).toBe(false);
  });
});

describe('00671', () => {
  const file71 = readdirSync(dir).find((name) => name.startsWith('00671_'));
  if (!file71) throw new Error('no migration 00671');
  const SQL71 = readFileSync(`${dir}/${file71}`, 'utf8')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();

  it('adds functions and triggers only, no backfill', () => {
    expect(SQL71.replace(/\$\$.*?\$\$/g, '')).not.toMatch(
      /\b(?:insert into|update public|delete from|truncate|alter table)\b/,
    );
  });

  it('asks only about someone who holds a custom role, never the server', () => {
    const start = SQL71.indexOf('create or replace function public.custom_role_denies(');
    const fn = SQL71.slice(start, SQL71.indexOf('$$;', start));
    expect(fn).toContain('auth.uid() is not null');
    expect(fn).toContain("coalesce(auth.role(), '') <> 'service_role'");
    expect(fn).toContain('p.id = auth.uid() and p.custom_role_id is not null');
    expect(fn).toContain('not public.has_permission(p_permission)');
    expect(SQL71).toContain(
      'grant execute on function public.custom_role_denies(text) to anon, authenticated, service_role;',
    );
    // Only the person's own statement: a cascade follows a write already allowed.
    expect(SQL71).toContain('if pg_catalog.pg_trigger_depth() > 1 then return null;');
  });

  it("holds each table's writes to its permission, once a statement", () => {
    const held = (table: string, permission: string) =>
      new RegExp(
        `create trigger \\w+ before [a-z ]+ on public\\.${table} for each statement execute function public\\.enforce_custom_role_permission\\('${permission}'\\);`,
      );
    for (const table of [
      'prompts',
      'prompt_sets',
      'topics',
      'competitors',
      'prompt_target_urls',
      'prompt_notes',
    ]) {
      expect(SQL71).toMatch(held(table, 'prompts'));
    }
    for (const table of ['content_opportunities', 'content_plan_marks', 'content_drafts']) {
      expect(SQL71).toMatch(held(table, 'drafts'));
    }
    for (const table of [
      'actions',
      'action_tasks',
      'action_events',
      'content_drafts',
      'content_draft_sources',
      'content_draft_inputs',
    ]) {
      expect(SQL71).toMatch(held(table, 'daily'));
    }
    // Every permission named is one of v1.
    for (const [, permission] of SQL71.matchAll(/enforce_custom_role_permission\('([a-z_]+)'\)/g)) {
      expect(isPermission(permission)).toBe(true);
    }
  });
});
