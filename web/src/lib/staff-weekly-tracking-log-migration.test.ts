// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00661: the staff's log names weekly tracking changes. The repository has
 * no database tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00661_'));
if (!file) throw new Error('no migration 00661');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

describe('00661', () => {
  it('applies in seconds: the check only, no backfill', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain("set lock_timeout = '5s';");
    expect(SQL).toContain(')) not valid;');
    expect(SQL).toContain('validate constraint staff_account_changes_action_check;');
  });

  it('logs the new action, every earlier action kept', () => {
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
      'plan_limit_changed',
      'automation_settings_changed',
      'daily_runs_changed',
      'sso_connected',
      'sso_changed',
      'sso_disconnected',
      'weekly_tracking_changed',
    ]) {
      expect(check, action).toContain(`'${action}'`);
    }
  });
});
