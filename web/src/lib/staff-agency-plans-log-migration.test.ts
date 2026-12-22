// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00621: the staff's log takes the agency plans switch (agency PR 1). The
 * repository has no database tests, so the SQL is read, as for the other
 * migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00621_'));
if (!file) throw new Error('no migration 00621');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Split at each `;` outside a quoted text.
const STATEMENTS = (oneLine(RAW).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('00621 applies in seconds: schema only', () => {
  it('fills, rewrites and indexes nothing, and adds no column or function', () => {
    const all = STATEMENTS.join(';');
    expect(all).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(all).not.toMatch(
      /\b(?:create (?:unique )?index|add column|create (?:or replace )?function)\b/,
    );
  });

  it('adds the new check unvalidated, then validates it on its own, so no long lock is held', () => {
    const add = STATEMENTS.findIndex((s) =>
      s.includes('add constraint staff_account_changes_action_check'),
    );
    const validate = STATEMENTS.indexOf(
      'alter table public.staff_account_changes validate constraint staff_account_changes_action_check',
    );
    expect(add).toBeGreaterThan(0);
    expect(STATEMENTS[add]).toMatch(/\) not valid$/);
    expect(validate).toBeGreaterThan(add);
  });
});

describe('00621 staff actions', () => {
  it('keeps the three contract plan actions and adds the switch’s two', () => {
    expect(STATEMENTS).toContain(
      'alter table public.staff_account_changes drop constraint if exists staff_account_changes_action_check',
    );
    const check = STATEMENTS.find((s) =>
      s.includes('add constraint staff_account_changes_action_check'),
    );
    expect(check).toContain(
      "check (action in ( 'contract_plan_assigned', 'contract_plan_changed', 'contract_plan_removed', 'agency_plans_turned_on', 'agency_plans_turned_off' ))",
    );
  });

  it('names every action the staff actions log, in the latest migration that lists them', async () => {
    // The actions' own list (lib/actions/staff-accounts.ts StaffChangeAction).
    const source = readFileSync(
      fileURLToPath(new URL('./actions/staff-accounts.ts', import.meta.url)),
      'utf8',
    );
    const union = source.match(/type StaffChangeAction =([^;]+);/)?.[1] ?? '';
    const actions = [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(actions.length).toBeGreaterThan(0);
    // A later migration (00622, 00624, 00625…) lists them again with its own.
    const latest = readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => oneLine(readFileSync(`${dir}/${name}`, 'utf8')))
      .filter((sql) => sql.includes('add constraint staff_account_changes_action_check'))
      .at(-1)!;
    const check = latest.slice(latest.indexOf('add constraint staff_account_changes_action_check'));
    for (const action of actions) expect(check).toContain(`'${action}'`);
  });

  it('grants nothing new: the log stays the service role’s', () => {
    expect(STATEMENTS.filter((s) => /^(?:grant|revoke|create policy)/.test(s))).toEqual([]);
  });
});
