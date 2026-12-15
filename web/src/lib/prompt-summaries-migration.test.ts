// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00630: Tracked Prompts' 30 days stored once a day for a brand with many
 * prompts. The repository has no database tests, so the SQL is read: the
 * sums carry the live reads' own filters (00434), nothing is filled on apply,
 * and the reads check brand access. That the numbers match is in
 * prompt-summaries.test.ts, from a Postgres run of this file.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  return { file, sql: file ? readFileSync(`${dir}/${file}`, 'utf8') : '' };
};
const { file, sql } = read('00630_');

const oneLine = (text: string) =>
  text
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const code = oneLine(sql);

function definition(text: string, name: string): string {
  const start = text.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return '';
  const close = text.indexOf('$$;', start);
  return text.slice(start, close + '$$;'.length);
}

const compute = definition(code, 'prompt_summaries_compute');
const refresh = definition(code, 'refresh_prompt_summaries_30d');
const readRows = definition(code, 'prompt_summaries_30d_read');
const live = definition(code, 'prompt_summaries_live');
const before = oneLine(read('00434_').sql);
const visibility = definition(before, 'prompt_visibility_summaries');
const positions = definition(before, 'prompt_position_summaries_json');

describe('00630 Tracked Prompts stored 30 days', () => {
  it('is schema and functions only: nothing filled on apply, no backfill', () => {
    expect(file).toBe('00630_prompt_summaries_30d.sql');
    expect(code).toContain("set lock_timeout = '5s';");
    const outside = code.replace(/\$\$.*?\$\$;/g, '');
    expect(outside).not.toMatch(/\b(insert into|update|delete from) public\./);
    expect(outside).not.toMatch(/\bselect public\./);
    expect(outside).not.toMatch(/\balter table public\.(?!prompt_summaries_30d)/);
    expect(code).toContain('alter table public.prompt_summaries_30d enable row level security;');
    expect(code).toContain(
      'alter table public.prompt_summaries_30d_brands enable row level security;',
    );
  });

  it('sums the answers the live reads count, with their filters', () => {
    for (const filter of [
      'pr.brand_id = p_brand_id',
      'and pr.prompt_id is not null',
      "and pr.platform <> 'chatgpt-shopping'",
    ]) {
      expect(visibility).toContain(filter);
      expect(positions).toContain(filter);
      expect(compute).toContain(filter);
    }
    // Every answer counted, as the live reads: not one answer a day (00609).
    expect(compute).not.toContain('superseded');
    // The live reads' conditions, each within the window.
    expect(visibility).toContain('filter (where pr.mention_count > 0 or pr.citation_count > 0)');
    expect(compute).toContain(
      'filter (where pr.created_at >= p_from and (pr.mention_count > 0 or pr.citation_count > 0))',
    );
    expect(visibility).toContain(
      '(avg(1.0 / pr.mention_position) filter (where pr.mention_position is not null))',
    );
    expect(compute).toContain(
      'sum(1.0 / pr.mention_position) filter (where pr.created_at >= p_from and pr.mention_position is not null)',
    );
    expect(positions).toContain(
      'where pr.mention_count > 0 and pr.mention_position > 0 and pr.mentioned_entity_count > 0), 0)::double precision as entity_sum',
    );
    expect(compute).toContain(
      'coalesce(sum(pr.mentioned_entity_count) filter (where pr.created_at >= p_from and pr.mention_count > 0 and pr.mention_position > 0 and pr.mentioned_entity_count > 0), 0)::double precision',
    );
    // The trend: the Positions sums before the window.
    expect(compute).toContain(
      'coalesce(sum(pr.mention_position) filter (where pr.created_at < p_from and pr.mention_count > 0 and pr.mention_position > 0), 0)::double precision',
    );
    expect(compute).toContain('and pr.created_at >= p_prev_from and pr.created_at <= p_to');
    expect(compute).not.toContain('security definer');
  });

  it('stores a brand with many prompts whole, and removes a small one', () => {
    expect(refresh).toContain('p_min_prompts integer default 1000');
    expect(refresh).toContain("v_from timestamptz := v_to - interval '30 days'");
    expect(refresh).toContain(
      "perform pg_advisory_xact_lock( hashtextextended('refresh_prompt_summaries_30d:' || p_brand_id::text, 0));",
    );
    expect(refresh).toContain(
      'delete from public.prompt_summaries_30d where brand_id = p_brand_id;',
    );
    expect(refresh).toContain(
      'if v_prompts < p_min_prompts then delete from public.prompt_summaries_30d_brands where brand_id = p_brand_id; return false;',
    );
    expect(refresh).toContain(
      "from public.prompt_summaries_compute( p_brand_id, v_from - interval '30 days', v_from, v_to) c;",
    );
    expect(code).toContain(
      'revoke execute on function public.refresh_prompt_summaries_30d(uuid, integer) from public, anon, authenticated;',
    );
    expect(code).toContain(
      'revoke execute on function public.prompt_summaries_compute(uuid, timestamptz, timestamptz, timestamptz, uuid[]) from public, anon, authenticated;',
    );
  });

  it('lets a person who can access the brand read it, fresh rows only', () => {
    for (const fn of [readRows, live]) {
      expect(fn).toContain('security definer');
      expect(fn).toContain(
        "if auth.role() is distinct from 'service_role' and not public.can_access_brand(p_brand_id) then return null;",
      );
    }
    expect(readRows).toContain("and b.computed_at > now() - interval '36 hours';");
    expect(live).toContain('if cardinality(p_prompt_ids) > 500 then');
    expect(code).toContain(
      'grant execute on function public.prompt_summaries_30d_read(uuid) to authenticated, service_role;',
    );
  });
});
