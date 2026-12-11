// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00609: Visibility counts one answer a day per prompt, engine, model and
 * location, the latest. The repository has no database tests, so the SQL is
 * read: the function that finds the answers a later one replaced, and
 * refresh_insights_daily as 00595 left it, leaving those out of each rollup.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  return { file, sql: file ? readFileSync(`${dir}/${file}`, 'utf8') : '' };
};
const { file, sql } = read('00609_');
const before = read('00595_').sql;

const oneLine = (text: string) =>
  text
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const code = oneLine(sql);

/** A function's definition in a migration: from its CREATE to the end of its body. */
function definition(text: string, name: string): string {
  const start = text.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return '';
  const close = text.indexOf('$$;', start);
  return text.slice(start, close + '$$;'.length);
}

const superseded = definition(code, 'prompt_results_superseded');
const refresh = definition(code, 'refresh_insights_daily');
const refreshBefore = definition(oneLine(before), 'refresh_insights_daily');

describe('00609 one answer a day', () => {
  it('is a migration of functions only, applied in seconds', () => {
    expect(file).toBe('00609_one_answer_a_day_counts.sql');
    expect(code).toContain("set lock_timeout = '5s';");
    expect(code).not.toMatch(/\b(insert into|update|delete from) public\.prompt_results\b/);
    expect(code).not.toMatch(/\bcreate (unique )?index\b|\balter table\b/);
  });

  it('finds the answers a later one replaced on their UTC day, as the caller may see them', () => {
    expect(superseded).toContain(
      'partition by pr.prompt_id, pr.platform, pr.model_used, pr.region, (pr.created_at at time zone',
    );
    expect(superseded).toContain('order by pr.created_at desc, pr.id desc) as later');
    expect(superseded).toContain('where s.later > 1');
    expect(superseded).toContain('pr.prompt_id is not null');
    // Whole UTC days, so a replacing answer is always within the read.
    expect(superseded).toContain("pr.created_at >= p_day_from::timestamp at time zone 'utc'");
    expect(superseded).toContain("pr.created_at < (p_day_to + 1)::timestamp at time zone 'utc'");
    // The caller's own row policy, never the definer's.
    expect(superseded).not.toContain('security definer');
    expect(code).toContain(
      'revoke all on function public.prompt_results_superseded(uuid, date, date) from public, anon;',
    );
    expect(code).toContain(
      'grant execute on function public.prompt_results_superseded(uuid, date, date) to authenticated, service_role;',
    );
  });

  it("leaves those answers out of each of refresh_insights_daily's four rollups, and changes nothing else", () => {
    expect(refresh).toContain(
      'v_superseded := public.prompt_results_superseded(p_brand_id, p_day_from, p_day_to);',
    );
    expect(refresh.match(/and pr\.id <> all \(v_superseded\)/g)).toHaveLength(4);
    const without = refresh
      .replace(/ and pr\.id <> all \(v_superseded\)/g, '')
      .replace(' v_superseded uuid[];', '')
      .replace(
        ' v_superseded := public.prompt_results_superseded(p_brand_id, p_day_from, p_day_to);',
        '',
      );
    expect(refreshBefore).not.toBe('');
    expect(without).toBe(refreshBefore);
    expect(code).toContain(
      'revoke execute on function public.refresh_insights_daily(uuid, date, date) from public, anon, authenticated;',
    );
  });
});
