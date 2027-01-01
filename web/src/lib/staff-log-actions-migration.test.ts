// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/**
 * Each migration that logs a new staff action replaces the whole check on
 * staff_account_changes, so the last file decides. It must hold every action
 * of the ones before it: two branches that each add one would otherwise drop
 * the other's.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const checks = readdirSync(dir)
  .sort()
  .flatMap((file) => {
    const sql = readFileSync(`${dir}/${file}`, 'utf8').replace(/--[^\n]*/g, '');
    const list = sql.match(
      /add constraint staff_account_changes_action_check\s+check \(action in \(([^)]*)\)/,
    )?.[1];
    return list ? [{ file, actions: [...list.matchAll(/'(\w+)'/g)].map(([, name]) => name) }] : [];
  });

it('keeps every action staff changes are logged with', () => {
  expect(checks.length).toBeGreaterThan(5);
  const last = checks.at(-1)!;
  for (const { file, actions } of checks)
    expect(
      actions.filter((action) => !last.actions.includes(action)),
      `${last.file} drops what ${file} allows`,
    ).toEqual([]);
  expect(last.actions).toContain('simulation_allowance_changed');
});
