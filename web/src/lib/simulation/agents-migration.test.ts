// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** The AI agents' tables and the shared count (00836), read from the SQL. */
const dir = fileURLToPath(new URL('../../../../supabase/migrations', import.meta.url));
const plain = (file: string) =>
  readFileSync(`${dir}/${file}`, 'utf8')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
const sql = plain('00836_simulation_agents.sql');
const TABLES = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);

describe('the AI agents’ tables', () => {
  it.each(TABLES)('%s: for the servers only', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    const revoked = sql.match(/revoke all on table ([^;]+) from public, anon, authenticated;/)![1];
    expect(revoked).toContain(`public.${table}`);
    expect(sql).not.toMatch(/create policy|to authenticated;/);
  });

  it('are the six of them, each going with its brand', () => {
    expect(TABLES).toHaveLength(6);
    expect(
      sql.match(/brand_id uuid[^,]* references public\.brands\(id\) on delete cascade/g),
    ).toHaveLength(6);
  });

  it('writes no row', () => {
    expect(sql).not.toMatch(/\b(insert into|update public\.|delete from) /);
  });
});

describe('the count both sides share (00840)', () => {
  const last = readdirSync(dir)
    .sort()
    .map(plain)
    .filter((text) => text.includes('create or replace function public.simulation_live_usage('))
    .at(-1)!;
  const body = last.match(/function public\.simulation_live_usage\(.*?\$\$(.*?)\$\$/)![1];

  it.each(['simulation_runs r', 'simulation_agent_runs a'])(
    'counts the live holds of %s',
    (run) => {
      const as = run.at(-1);
      expect(body).toContain(`left join public.${run} on ${as}.id = u.run_id`);
      expect(body).toContain(`or ${as}.status = 'done'`);
      expect(body).toContain(
        `or (${as}.status in ('waiting', 'running') and ${as}.beat_at > now() - interval '10 minutes')`,
      );
    },
  );

  it('takes a hold for one about to run only when neither side has its run', () => {
    expect(body).toContain(
      `or (r.id is null and a.id is null and u.used_at > now() - interval '1 minute')`,
    );
  });
});
