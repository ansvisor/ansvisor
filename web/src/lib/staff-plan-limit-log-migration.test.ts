// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00629: the staff's log takes a hand-made Enterprise contract's own limits
 * changed (scale PR 8). The repository has no database tests, so the SQL is
 * read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00629_'));
if (!file) throw new Error('no migration 00629');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

describe('00629', () => {
  it('applies in seconds: schema only', () => {
    expect(SQL).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(SQL).toMatch(
      /add constraint staff_account_changes_action_check check \(.*?\) not valid;/,
    );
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
    ]) {
      expect(check).toContain(`'${action}'`);
    }
  });
});
