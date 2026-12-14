// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00625: Ansvisor staff stop a whole account. The repository has no database
 * tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00625_'));
if (!file) throw new Error('no migration 00625');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(RAW);
const GUARD = SQL.slice(SQL.indexOf('as $$'), SQL.lastIndexOf('$$'));

/** The previous guard's columns (00618), which the new one keeps. */
const EARLIER_COLUMNS = [
  'plan',
  'plan_overrides',
  'subscription_status',
  'subscription_ends_at',
  'stripe_customer_id',
  'stripe_subscription_id',
  'anthropic_api_key_encrypted',
  'anthropic_api_key_last4',
  'anthropic_api_key_set_at',
  'anthropic_api_key_set_by',
  'legacy_key_grandfathered',
  'legacy_key_until',
  'agency_plans',
  'contract_plan',
];

describe('00625 applies in seconds: schema only', () => {
  it('fills and rewrites nothing: nullable columns with no default', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(SQL).toContain(
      'alter table public.organizations add column if not exists staff_stopped_at timestamptz, add column if not exists staff_stopped_status text;',
    );
  });

  it('adds its checks not valid, then validates them', () => {
    for (const name of [
      'organizations_staff_stopped_check',
      'staff_account_changes_action_check',
    ]) {
      expect(SQL).toMatch(new RegExp(`add constraint ${name} check \\(.*?\\) not valid;`));
      expect(SQL).toContain(`validate constraint ${name};`);
    }
  });
});

describe('a stopped account', () => {
  it('keeps both columns set together, from a running status', () => {
    expect(SQL).toContain(
      "check ( (staff_stopped_at is null and staff_stopped_status is null) or (staff_stopped_at is not null and staff_stopped_status is not null and staff_stopped_status in ('active', 'trialing')) ) not valid",
    );
  });

  it('is set by the server only, on insert and update, beside the earlier columns', () => {
    expect(SQL).toContain('create or replace function public.guard_organization_server_columns()');
    expect(GUARD).toContain('rolbypassrls');
    for (const column of ['staff_stopped_at', 'staff_stopped_status']) {
      expect(GUARD).toContain(`new.${column} is not null`);
      expect(GUARD).toContain(`new.${column} is distinct from old.${column}`);
    }
    for (const column of EARLIER_COLUMNS) {
      expect(GUARD).toContain(`new.${column} is distinct from old.${column}`);
    }
    expect(GUARD).toContain("errcode = '42501'");
  });

  it('is logged with the staff’s other changes, every earlier action kept', () => {
    const check = SQL.slice(SQL.indexOf('add constraint staff_account_changes_action_check'));
    for (const action of [
      'contract_plan_assigned',
      'contract_plan_changed',
      'contract_plan_removed',
      'agency_plans_turned_on',
      'agency_plans_turned_off',
      'brand_sentiment_turned_off',
      'brand_sentiment_turned_on',
      'brand_stopped',
      'brand_started',
      'account_stopped',
      'account_started',
    ]) {
      expect(check).toContain(`'${action}'`);
    }
  });
});
