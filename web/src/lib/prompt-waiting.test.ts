// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { activationDelta } from './prompt-locations';

/**
 * A prompt waiting (plan full) (00535): its own state on prompts, never
 * active, so it isn't tracked and isn't counted against the plan; and
 * import_prompts' option to save the rows past the limit waiting instead of
 * skipping them. Read from the SQL and the worker, as the repository has no
 * database tests: supabase/schema.sql is every migration in order, so a
 * function's last definition there is the one that runs.
 */

const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const SCHEMA = readFileSync(root('supabase/schema.sql'), 'utf8');

/** SQL on one line, its comments left out. */
const flat = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A migration's SQL, as schema.sql holds it. */
function migration(number: string): string {
  const parts = SCHEMA.split(/^-- migrations\/(\S+\.sql)$/m);
  const at = parts.findIndex((part) => part.startsWith(`${number}_`));
  if (at < 0) throw new Error(`No migration ${number}`);
  return flat(parts[at + 1]);
}

/** A function's last definition in schema.sql, from `create` to its closing `$$;`. */
function lastDefinition(name: string): string {
  const starts = [
    ...SCHEMA.matchAll(new RegExp(`create or replace function public\\.${name}\\(`, 'gi')),
  ];
  const start = starts.at(-1)?.index;
  if (start === undefined) throw new Error(`No function ${name}`);
  return flat(SCHEMA.slice(start, SCHEMA.indexOf('$$;', SCHEMA.indexOf('$$', start) + 2) + 3));
}

const sql = migration('00535');

describe('00535: prompts.waiting_since', () => {
  it('is a time, null for every prompt that isn’t waiting', () => {
    expect(sql).toContain(
      'alter table public.prompts add column if not exists waiting_since timestamptz;',
    );
  });

  it('is never set on an active prompt, so a waiting prompt is inactive', () => {
    expect(sql).toContain(
      'alter table public.prompts add constraint prompts_waiting_not_active_check check (waiting_since is null or not is_active);',
    );
  });

  it('is indexed for the waiting prompts of a prompt set only', () => {
    expect(sql).toContain(
      'create index if not exists idx_prompts_waiting on public.prompts (prompt_set_id) where waiting_since is not null;',
    );
  });
});

describe('a waiting prompt is not tracked and not counted', () => {
  it('is left out of the tracking worker’s read, even when its id is asked for', () => {
    const worker = flat(readFileSync(root('server/src/workers/tracking-worker.js'), 'utf8'));
    expect(worker).toContain(
      'await readActivePrompts(supabaseAdmin, setIds, { promptId, promptIds, });',
    );
    // The worker's read (paged, server/src/lib/active-prompts.js) keeps the active filter on
    // every query: all prompts, one asked-for id and a list of asked-for ids alike.
    const read = flat(readFileSync(root('server/src/lib/active-prompts.js'), 'utf8'));
    expect(read).toContain(
      "client.from('prompts').select(columns).in('prompt_set_id', setIds).eq('is_active', true);",
    );
    expect(read).toContain("base().eq('id', promptId)");
    expect(read).toContain("base().in('id', chunk)");
  });

  it('takes no room on the plan: the quota counts active prompts only', () => {
    expect(lastDefinition('org_prompt_location_usage')).toMatch(
      /where b\.organization_id = p_organization_id and not b\.is_demo and b\.pitch_expires_at is null and b\.is_active and p\.is_active and/,
    );
    // Each location times the prompt's runs a day (00638); a weekly prompt's
    // locations at a fifth (00659). Both sums count active prompts only.
    const usage = lastDefinition('prompt_usage_actual');
    expect(usage).toContain(
      'sum(greatest(coalesce(array_length(p.regions, 1), 0), 1) * p.daily_runs) filter (where p.is_active and not w.weekly)',
    );
    expect(usage).toContain(
      'sum(greatest(coalesce(array_length(p.regions, 1), 0), 1)) filter (where p.is_active and w.weekly)',
    );
  });

  it('takes no room while its brand is paused, on the slots and the usage cards too (00810)', () => {
    expect(lastDefinition('org_platform_slot_usage')).toContain(
      'and b.pitch_expires_at is null and b.is_active and p.is_active',
    );
    expect(lastDefinition('prompt_usage_summary')).toContain('and not cb.is_demo and cb.is_active');
  });

  it('is metered when it is tracked, as resuming a paused prompt is', () => {
    expect(activationDelta([{ isActive: false, regions: ['US', 'DE'] }])).toBe(2);
  });
});

describe('import_prompts (00535, 00610, 00634)', () => {
  const fn = lastDefinition('import_prompts');

  it('replaces the 4-argument version with an optional p_over_limit, skip by default', () => {
    expect(sql).toContain(
      'drop function if exists public.import_prompts(uuid, uuid, integer, jsonb);',
    );
    expect(fn).toContain(
      "public.import_prompts( p_prompt_set_id uuid, p_organization_id uuid, p_max_locations integer, p_rows jsonb, p_over_limit text default 'skip' ) returns table (idx integer, id uuid, waiting boolean)",
    );
    expect(fn).toContain("if p_over_limit is null or p_over_limit not in ('skip', 'wait') then");
    expect(fn).toContain("using errcode = '22023'");
  });

  it('still runs as the caller, locked per organization, counting what is tracked', () => {
    expect(fn).toContain("security invoker set search_path = ''");
    expect(fn).toContain(
      "perform pg_advisory_xact_lock(hashtextextended('import_prompts:' || p_organization_id::text, 0));",
    );
    expect(fn).toContain('from public.org_prompt_location_usage(p_organization_id) u;');
  });

  it('skips the rows past the limit, or saves them waiting, in the order given', () => {
    expect(fn).toContain('v_over := v_over or (v_max <> -1 and v_used + v_cost > v_max);');
    // The plan's allowance, or a pitch project's own (00677).
    expect(fn).toContain('v_max integer := p_max_locations;');
    expect(fn).toContain("exit when v_over and p_over_limit = 'skip';");
    expect(fn).toContain('v_regions, not v_over, case when v_over then now() end,');
    expect(fn).toContain('if not v_over then v_used := v_used + v_cost; end if;');
    expect(fn).toContain('waiting := v_over;');
  });

  it('keeps each row’s funnel stage when it is one of the three (00610)', () => {
    expect(fn).toContain('is_active, waiting_since, funnel_stage, tags, added_from)');
    expect(fn).toContain(
      "case when v_row ->> 'funnel_stage' in ('learn', 'compare', 'choose') then v_row ->> 'funnel_stage' end,",
    );
  });

  it('keeps each row’s tags, none when the row has none (00634)', () => {
    expect(fn).toContain(
      "case when jsonb_typeof(v_row -> 'tags') = 'array' then array(select jsonb_array_elements_text(v_row -> 'tags')) else '{}'::text[] end,",
    );
  });

  it('runs for signed-in people and the server, never anon', () => {
    expect(sql).toContain(
      'revoke all on function public.import_prompts(uuid, uuid, integer, jsonb, text) from public, anon;',
    );
    expect(sql).toContain(
      'grant execute on function public.import_prompts(uuid, uuid, integer, jsonb, text) to authenticated, service_role;',
    );
  });
});
