// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00624: Ansvisor staff stop a brand. The repository has no database tests,
 * so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00624_'));
if (!file) throw new Error('no migration 00624');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SQL = oneLine(RAW);
const GUARD = SQL.slice(SQL.indexOf('as $$'), SQL.lastIndexOf('$$'));

describe('00624 applies in seconds: schema only', () => {
  it('fills and rewrites nothing: a nullable column with no default', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(SQL).toContain(
      'alter table public.brands add column if not exists staff_stopped_at timestamptz;',
    );
  });

  it('adds its checks not valid, then validates them', () => {
    for (const name of ['brands_staff_stopped_paused', 'staff_account_changes_action_check']) {
      expect(SQL).toMatch(new RegExp(`add constraint ${name} check \\(.*?\\) not valid;`));
      expect(SQL).toContain(`validate constraint ${name};`);
    }
  });
});

describe('a stopped brand', () => {
  it('stays paused while it is stopped', () => {
    expect(SQL).toContain(
      'add constraint brands_staff_stopped_paused check (staff_stopped_at is null or is_active = false) not valid',
    );
  });

  it('is set by the server only, on insert and update, beside sentiment_enabled', () => {
    expect(SQL).toContain('create or replace function public.guard_brand_server_columns()');
    expect(GUARD).toContain('rolbypassrls');
    expect(GUARD).toContain('new.staff_stopped_at is not null');
    expect(GUARD).toContain('new.staff_stopped_at is distinct from old.staff_stopped_at');
    // 00622's own rule stays.
    expect(GUARD).toContain('new.sentiment_enabled is distinct from old.sentiment_enabled');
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
    ]) {
      expect(check).toContain(`'${action}'`);
    }
  });
});
