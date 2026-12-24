// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00631: a workspace's automatic jobs, set by Ansvisor staff (scale plan
 * PR 6). The repository has no database tests, so the SQL is read, as for
 * the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00631_'));
if (!file) throw new Error('no migration 00631');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(RAW);
const guardAt = SQL.indexOf(
  'create or replace function public.guard_organization_server_columns()',
);
const GUARD = SQL.slice(guardAt, SQL.indexOf('$$;', guardAt));

const JOBS = [
  'content_opportunities',
  'prompt_suggestions',
  'demand_analysis',
  'action_center',
  'competitor_timeline',
  'brand_facts',
  'page_opportunities',
];

describe('00631 applies in seconds: schema and functions only', () => {
  it('fills nothing, and adds the column with a constant default', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain(
      "alter table public.organizations add column if not exists automation_settings jsonb not null default '{}'::jsonb;",
    );
  });

  it('indexes only the new table, created empty', () => {
    expect(SQL.match(/\bcreate (?:unique )?index\b/g)).toHaveLength(1);
    expect(SQL).toContain(
      'create index if not exists automation_job_usage_org_job_used_idx on public.automation_job_usage (organization_id, job, used_at);',
    );
  });
});

describe('automation_job_usage', () => {
  it('takes the jobs the server counts, in positive units, for the service role only', () => {
    const table = SQL.slice(SQL.indexOf('create table if not exists public.automation_job_usage'));
    for (const job of JOBS) expect(table).toContain(`'${job}'`);
    expect(table).toContain('units integer not null check (units > 0)');
    expect(SQL).toContain('alter table public.automation_job_usage enable row level security;');
    expect(SQL).toContain(
      'revoke all on table public.automation_job_usage from anon, authenticated;',
    );
  });

  it('is summed for a cap, and the ledger read by feature, by the service role only', () => {
    for (const fn of [
      'automation_job_units(uuid, text, timestamptz)',
      'staff_ai_usage_by_feature(uuid, timestamptz)',
    ]) {
      expect(SQL).toContain(
        `revoke all on function public.${fn} from public, anon, authenticated;`,
      );
      expect(SQL).toContain(`grant execute on function public.${fn} to service_role;`);
    }
    expect(SQL).toContain('coalesce(sum(u.units), 0)::bigint');
    expect(SQL).toContain('sum(case when u.own_key then 0 else u.cost_usd end)');
  });
});

describe('the settings column', () => {
  it('is set by the server only, on insert and update, beside the earlier columns', () => {
    expect(GUARD).toContain('rolbypassrls');
    expect(GUARD).toContain("new.automation_settings is distinct from '{}'::jsonb");
    expect(GUARD).toContain('new.automation_settings is distinct from old.automation_settings');
    for (const column of [
      'plan',
      'plan_overrides',
      'subscription_status',
      'stripe_customer_id',
      'agency_plans',
      'contract_plan',
      'staff_stopped_at',
      'staff_stopped_status',
    ]) {
      expect(GUARD).toContain(`new.${column} is distinct from old.${column}`);
    }
    expect(GUARD).toContain("errcode = '42501'");
  });

  it('is logged with the staff’s other changes, every earlier action kept', () => {
    const check = SQL.slice(SQL.indexOf('add constraint staff_account_changes_action_check'));
    for (const action of [
      'contract_plan_assigned',
      'agency_plans_turned_on',
      'brand_sentiment_turned_off',
      'brand_stopped',
      'account_stopped',
      'account_started',
      'plan_limit_changed',
      'automation_settings_changed',
    ]) {
      expect(check).toContain(`'${action}'`);
    }
    expect(SQL).toContain('validate constraint staff_account_changes_action_check;');
  });
});
