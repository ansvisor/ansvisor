// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00618: agency contract plans and the staff's log. The repository has no
 * database tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00618_'));
if (!file) throw new Error('no migration 00618');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Split at each `;` outside a quoted text, with the function bodies left out.
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);

/** A function's whole definition, its body included, on one line. */
const fn = (name: string) => {
  const start = RAW.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  const end = RAW.indexOf('$$;', RAW.indexOf('$$', start) + 2);
  return oneLine(RAW.slice(start, end));
};

describe('00618 applies in seconds: schema and functions only', () => {
  it('fills, rewrites and indexes nothing but the new table', () => {
    const all = STATEMENTS.join(';');
    expect(all).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(STATEMENTS.filter((s) => /create (?:unique )?index/.test(s))).toEqual([
      'create index if not exists staff_account_changes_org_created_idx on public.staff_account_changes (organization_id, created_at desc)',
    ]);
  });

  it('adds both organization columns with a constant default or none', () => {
    expect(STATEMENTS).toContain(
      'alter table public.organizations add column if not exists agency_plans boolean not null default false',
    );
    expect(STATEMENTS).toContain(
      "alter table public.organizations add column if not exists contract_plan text constraint organizations_contract_plan_check check (contract_plan in ('agency_10', 'agency_25'))",
    );
  });
});

describe('00618 security', () => {
  it('makes both columns the server’s in the organization guard, on insert and update', () => {
    const guard = fn('guard_organization_server_columns');
    expect(guard).toContain('new.agency_plans is distinct from false');
    expect(guard).toContain('new.contract_plan is not null');
    expect(guard).toContain('new.agency_plans is distinct from old.agency_plans');
    expect(guard).toContain('new.contract_plan is distinct from old.contract_plan');
    // 00414's checks all stay.
    for (const column of [
      'plan',
      'plan_overrides',
      'subscription_status',
      'subscription_ends_at',
      'stripe_customer_id',
      'stripe_subscription_id',
      'anthropic_api_key_encrypted',
      'legacy_key_grandfathered',
      'legacy_key_until',
    ]) {
      expect(guard).toContain(`new.${column} is distinct from old.${column}`);
    }
    expect(guard).toContain('rolbypassrls');
  });

  it('keeps the log to the service role: RLS on, no policies, read and insert only', () => {
    expect(STATEMENTS).toContain(
      'alter table public.staff_account_changes enable row level security',
    );
    expect(RAW.toLowerCase()).not.toMatch(/create policy/);
    expect(STATEMENTS).toContain(
      'revoke all on table public.staff_account_changes from anon, authenticated, service_role',
    );
    expect(STATEMENTS).toContain(
      'grant select, insert on table public.staff_account_changes to service_role',
    );
    expect(STATEMENTS.filter((s) => /^grant .* to (?:anon|authenticated)/.test(s))).toEqual([]);
  });

  it('names only the three staff actions, and deletes the log with its workspace', () => {
    const table = STATEMENTS.find((s) =>
      s.startsWith('create table if not exists public.staff_account_changes'),
    );
    expect(table).toContain(
      "check (action in ('contract_plan_assigned', 'contract_plan_changed', 'contract_plan_removed'))",
    );
    expect(table).toContain(
      'organization_id uuid not null references public.organizations (id) on delete cascade',
    );
    expect(table).toContain("details jsonb not null default '{}'::jsonb");
  });

  it('lets only the service role look a workspace up by e-mail', () => {
    const lookup = fn('staff_organizations_by_email');
    expect(lookup).toContain('security definer');
    expect(lookup).toContain("set search_path = ''");
    expect(lookup).toContain('stable');
    expect(STATEMENTS).toContain(
      'revoke all on function public.staff_organizations_by_email(text) from public, anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'grant execute on function public.staff_organizations_by_email(text) to service_role',
    );
  });
});
