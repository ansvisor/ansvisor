// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/**
 * What keeps a brand from being handed over: 00835 replaces 00830's function,
 * so it must keep each of its cases and add the simulation's, and 00836 adds its
 * AI agents'. The last file that replaces it decides.
 */

const dir = fileURLToPath(new URL('../../../../supabase/migrations', import.meta.url));
const versions = readdirSync(dir)
  .sort()
  .flatMap((file) => {
    const sql = readFileSync(`${dir}/${file}`, 'utf8');
    const body = sql.match(
      /create or replace function public\.brand_work_running\([\s\S]*?\n\$\$;/,
    )?.[0];
    return body ? [body] : [];
  });
const tablesOf = (body: string) => [...body.matchAll(/from public\.(\w+)/g)].map(([, t]) => t);

it('refuses to hand a brand over while a simulation is under way, and for all it did before', () => {
  const last = versions.at(-1)!;
  expect(versions.length).toBeGreaterThan(1);
  expect(tablesOf(last)).toEqual(expect.arrayContaining(versions.flatMap(tablesOf)));
  expect(last).toMatch(
    /from public\.simulation_runs s\s+where s\.brand_id = p_brand_id and s\.status in \('waiting', 'running'\)\s+and s\.beat_at > now\(\) - interval '10 minutes'\s+\) then 'simulation'/,
  );
  expect(last).toMatch(
    /from public\.simulation_agent_runs g\s+where g\.brand_id = p_brand_id and g\.status in \('waiting', 'running'\)\s+and g\.beat_at > now\(\) - interval '10 minutes'\s+\) then 'simulation'/,
  );
});
