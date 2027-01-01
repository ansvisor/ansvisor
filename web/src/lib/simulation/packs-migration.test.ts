// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** Simulation packs in the database (00840), read from the SQL. */
const sql = readFileSync(
  fileURLToPath(
    new URL('../../../../supabase/migrations/00840_simulation_packs.sql', import.meta.url),
  ),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');
const bodyOf = (name: string) =>
  sql.match(new RegExp(`function public\\.${name}\\(.*?\\$\\$(.*?)\\$\\$`))![1];

describe('simulation packs', () => {
  it.each(['simulation_packs', 'simulation_pack_draws'])('%s: for the servers only', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(`revoke all on table public.${table} from public, anon, authenticated;`);
  });

  it.each(['simulation_live_usage', 'simulation_packs_left'])(
    '%s: not callable from a browser',
    (name) => {
      expect(sql).toContain(
        `revoke all on function public.${name}(uuid) from public, anon, authenticated;`,
      );
    },
  );

  it('grants a purchase once', () => {
    expect(sql).toContain('purchase_id uuid not null unique');
  });

  it('sells them for a year at the decided prices', () => {
    for (const [units, cents] of [
      [100, 7900],
      [250, 18900],
      [500, 35900],
    ])
      expect(sql).toContain(
        `('simulations_${units}', 'simulations', '${units} simulations', ${cents}, 'one_time', ${units}, 12, 'addon_simulations_${units}', 'self_serve'`,
      );
  });

  it('counts only packs that hold, the one ending soonest first', () => {
    const left = bodyOf('simulation_packs_left');
    expect(left).toContain('p.refunded_at is null and p.expires_at > now()');
    expect(left).toContain('order by p.expires_at');
  });

  it('holds one start of a workspace at a time, the month’s number before packs', () => {
    const hold = bodyOf('hold_simulation_prompts');
    expect(hold.indexOf('pg_advisory_xact_lock')).toBeLessThan(hold.indexOf('into v_month'));
    expect(hold).toContain('least(p_prompts, greatest(0, p_limit - u.prompts)) into v_month');
  });
});
