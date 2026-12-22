// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00592: the Overview's funnel stage filter. The repository has no database
 * tests, so the SQL is read: functions only (a migration applies in seconds),
 * each read the Overview makes taking p_intents last with a null default, so
 * every call made before keeps working, and the intents resolved by one
 * helper that checks access to the brand first (prompt_volumes has no
 * policy members could read it through).
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00592_'));
const sql = file ? readFileSync(`${dir}/${file}`, 'utf8') : '';
const code = sql.replace(/--[^\n]*/g, '');
const oneLine = code.replace(/\s+/g, ' ').trim().toLowerCase();

/** The reads the Overview, its breakdown panel and its Data health card make. */
const READS = [
  'ai_visibility_aggregates',
  'ai_visibility_aggregates_daily',
  'brand_data_health',
  'competitor_aggregates',
  'competitor_aggregates_daily',
  'insights_aggregates',
  'insights_aggregates_daily',
  'insights_breakdown_groups',
  'insights_change_drivers',
  'insights_change_drivers_daily',
  'insights_kpi_series',
  'insights_platform_compare',
  'insights_platform_compare_daily',
  'insights_same_prompt_compare',
  'insights_same_prompt_compare_daily',
  'insights_topic_competitors_daily',
  'insights_trend_markers',
  'share_of_voice_aggregates',
  'share_of_voice_aggregates_daily',
  'tracked_prompt_count',
  'tracked_prompt_count_daily',
  'visibility_rate_trend',
  'visibility_rate_trend_daily',
  'visible_prompt_stats',
  'visible_prompt_stats_daily',
];

/** Each function's definition: from its CREATE to the end of its body. */
function definition(name: string): string {
  const start = oneLine.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return '';
  const quote = oneLine.slice(start).match(/ as (\$[a-z]*\$)/)?.[1] ?? '$$';
  const open = oneLine.indexOf(` as ${quote}`, start);
  const close = oneLine.indexOf(quote, open + quote.length + 4);
  return oneLine.slice(start, close + quote.length);
}

describe('00592_insights_stage_filter', () => {
  it('is one transaction of functions, their grants and comments', () => {
    expect(file).toBe('00592_insights_stage_filter.sql');
    expect(oneLine.startsWith('begin;')).toBe(true);
    expect(oneLine.endsWith('commit;')).toBe(true);
    // Bodies and comments' text set aside: what is left are the statements.
    const outside = oneLine.replace(/(\$[a-z]*\$).*?\1/g, '$$$$').replace(/'(?:[^']|'')*'/g, "''");
    const kinds = outside
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => s.split(' ').slice(0, 2).join(' '));
    expect(new Set(kinds)).toEqual(
      new Set([
        'begin',
        'commit',
        'create or',
        'drop function',
        'revoke all',
        'grant execute',
        'comment on',
      ]),
    );
  });

  it('writes no data: every body only reads', () => {
    for (const name of [...READS, 'insights_prompt_filter']) {
      const body = definition(name);
      expect(body, name).not.toBe('');
      expect(body, name).not.toMatch(
        /\b(insert into|update public|delete from|truncate|alter table)\b/,
      );
      expect(body, name).toContain('stable');
    }
  });

  it('gives each read p_intents last, defaulting to null, in place of the one it drops', () => {
    for (const name of READS) {
      const created = definition(name);
      const args = created.match(
        /^create or replace function public\.[a-z_]+\((.*?)\) returns/,
      )?.[1];
      expect(args, name).toMatch(/, p_intents text\[\] default null::text\[\]$/);
      // The signature before, dropped so there's one overload.
      const dropped = oneLine.match(
        new RegExp(`drop function if exists public\\.${name}\\(([^)]*)\\);`),
      )?.[1];
      expect(dropped, name).toBeDefined();
      expect(dropped, name).not.toContain('p_intents');
      expect(oneLine.split(`create or replace function public.${name}(`)).toHaveLength(2);
    }
  });

  it('runs the same expressions as before without a stage', () => {
    for (const name of READS) {
      const body = definition(name);
      // Every use of the stage is guarded by its absence.
      const uses = body.match(/p_intents/g)?.length ?? 0;
      const guarded =
        (body.match(/p_intents is null/g)?.length ?? 0) +
        (body.match(/p_intents is not null/g)?.length ?? 0);
      expect(uses, name).toBeGreaterThan(1);
      expect(guarded, name).toBeGreaterThan(0);
    }
  });

  it('resolves a stage only for a brand the caller can see', () => {
    const helper = definition('insights_prompt_filter');
    expect(helper).toContain('security definer');
    expect(helper).toContain('set search_path = public');
    expect(helper).toMatch(
      /begin if p_intents is null then return null; end if; if auth\.role\(\) is distinct from 'service_role' and not public\.can_access_brand\(p_brand_id\) then return '\{\}'::uuid\[\]; end if;/,
    );
    expect(helper).toContain('where ps.brand_id = p_brand_id and pv.intent = any (p_intents)');
    expect(oneLine).toContain(
      'revoke all on function public.insights_prompt_filter(uuid, uuid, text[]) from public, anon;',
    );
    expect(oneLine).toContain(
      'grant execute on function public.insights_prompt_filter(uuid, uuid, text[]) to authenticated, service_role;',
    );
  });

  it('keeps every definer read behind the brand check it had', () => {
    for (const name of READS) {
      const body = definition(name);
      if (!body.includes('security definer')) continue;
      expect(body, name).toContain('public.can_access_brand(p_brand_id)');
    }
  });
});
