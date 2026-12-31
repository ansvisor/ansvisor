import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

/** Customer simulation's tables (00813), read from the SQL. */
const sql = readFileSync(
  join(process.cwd(), '../supabase/migrations/00813_customer_simulation.sql'),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ');

const TABLES = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((m) => m[1]);

describe('the customer simulation tables', () => {
  it('are the six of them', () => {
    expect(TABLES).toEqual([
      'simulation_settings',
      'simulation_prompts',
      'simulation_audiences',
      'simulation_readings',
      'simulation_runs',
      'simulation_predictions',
    ]);
  });

  it.each(TABLES)('%s: read by the people of its brand, written by the API only', (table) => {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(
      `on public.${table} for select to authenticated using (brand_id in (select public.user_brand_ids()))`,
    );
  });

  it('gives a signed-in person no right but reading', () => {
    expect(sql).toMatch(/revoke all on table [^;]+ from public, anon, authenticated;/);
    const grants = [...sql.matchAll(/grant (\w+)[^;]*? on table [^;]+? to authenticated;/g)];
    expect(grants.map((m) => m[1])).toEqual(['select', 'select']);
    expect(sql).not.toMatch(/create policy "[^"]+" on \S+ for (?!select)/);
  });

  it('writes a prediction once: only a deleted prompt or topic is emptied from it', () => {
    expect(sql).toMatch(
      /before update on public\.simulation_predictions for each row execute function public\.simulation_prediction_unchanged\(\)/,
    );
    const free = [...sql.matchAll(/to_jsonb\(new\)((?: - '\w+')+)/g)].map((m) => m[1]);
    expect(free).toEqual([" - 'prompt_id' - 'topic_id'"]);
    expect(sql).toMatch(/prompt_id uuid references public\.prompts\(id\) on delete set null/);
  });

  it('keeps with a prediction all it was worked out from', () => {
    const table = sql.match(/exists public\.simulation_predictions \((.*?)\); /)![1];
    for (const column of ['answers', 'audience', 'engine_version', 'coefficients', 'seed']) {
      expect(table).toMatch(new RegExp(`\\b${column} \\w+ not null`));
    }
    expect(table).toMatch(/\bbaseline jsonb not null/);
  });

  it('shows a signed-in person every column of a prediction but its coefficients', () => {
    const table = sql.match(/exists public\.simulation_predictions \((.*?)\); /)![1];
    const columns = [
      ...table.matchAll(
        /(?:^|, ) ?(\w+) (?:uuid|text|integer|bigint|numeric|timestamptz|jsonb)\b/g,
      ),
    ].map((m) => m[1]);
    const shown = sql.match(
      /grant select \(([^)]+)\) on table public\.simulation_predictions to authenticated;/,
    )![1];
    expect(columns).toContain('coefficients');
    expect(shown.split(',').map((c) => c.trim())).toEqual(
      columns.filter((c) => c !== 'coefficients'),
    );
    const whole = sql.match(/grant select on table ([^;]+) to authenticated;/)![1];
    expect(whole).not.toContain('simulation_predictions');
  });

  it('changes no row, so it applies in seconds', () => {
    expect(sql).not.toMatch(/\b(insert into|update public|delete from)\b/i);
  });
});

it('keeps what a page says for the servers only, without its text (00824)', () => {
  const pages = readFileSync(
    join(process.cwd(), '../supabase/migrations/00824_simulation_pages.sql'),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
  expect(pages).toContain('alter table public.simulation_pages enable row level security');
  expect(pages).toContain(
    'revoke all on table public.simulation_pages from public, anon, authenticated',
  );
  expect(pages).not.toMatch(/create policy|to authenticated;/);
  expect(pages).toContain('references public.brands(id) on delete cascade');
  expect(pages).not.toMatch(/\b(insert into|update public|delete from)\b/i);
});

it('keeps saved tries for the servers only, each once, gone with its prediction (00817)', () => {
  const tries = readFileSync(
    join(process.cwd(), '../supabase/migrations/00817_simulation_tries.sql'),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
  expect(tries).toContain('alter table public.simulation_tries enable row level security');
  expect(tries).toContain(
    'revoke all on table public.simulation_tries from public, anon, authenticated',
  );
  expect(tries).not.toMatch(/create policy|to authenticated;/);
  expect(tries).toContain('references public.simulation_predictions(id) on delete cascade');
  expect(tries).toMatch(
    /unique index if not exists \w+ on public\.simulation_tries \(prediction_id, choice_key\)/,
  );
  expect(tries).not.toMatch(/\b(insert into|update public|delete from)\b/i);
});

it('keeps each country’s choice and prediction apart, and changes no row (00825)', () => {
  const countries = readFileSync(
    join(process.cwd(), '../supabase/migrations/00825_simulation_countries.sql'),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
  expect(countries).toContain('primary key (prompt_id, region)');
  expect(countries).toContain('(run_id, prompt_id, region, platform, stage)');
  // Every column a signed-in person sees is granted by name.
  expect(countries).toContain(
    'grant select (region) on table public.simulation_predictions to authenticated;',
  );
  for (const name of ['prompt_standing', 'prompts_done', 'history', 'tried_prompts'])
    expect(countries).toMatch(
      new RegExp(`revoke all on function public\\.simulation_${name}\\([^)]*\\) from public, anon`),
    );
  expect(countries).not.toMatch(/\b(insert into|update public|delete from)\b/i);
});
