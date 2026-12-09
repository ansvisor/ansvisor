// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00596: insights_kpi_series without a pass over every competitor sighting.
 * The repository has no database tests, so the SQL is read: one function
 * replaced, its signature, settings and output as 00593 left them, its
 * competitor mentions read from the brand's rollup without a stage or topic,
 * and its prompt filter an index condition rather than a per-row filter.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  return { file, sql: file ? readFileSync(`${dir}/${file}`, 'utf8') : '' };
};
const { file, sql } = read('00596_');
const before = read('00593_').sql;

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
  const close = text.indexOf('$function$;', start);
  return text.slice(start, close + '$function$;'.length);
}

const now = definition(code, 'insights_kpi_series');
const old = definition(oneLine(before), 'insights_kpi_series');

describe('00596_insights_kpi_series_speed', () => {
  it('is one transaction replacing one function, with no data change', () => {
    expect(file).toBe('00596_insights_kpi_series_speed.sql');
    expect(code.startsWith('begin;')).toBe(true);
    expect(code.endsWith('commit;')).toBe(true);
    expect(code.split('create or replace function ')).toHaveLength(2);
    expect(now).not.toBe('');
    expect(code).not.toMatch(
      /\b(insert into|update public|delete from|truncate|alter table|create index)\b/,
    );
  });

  it('keeps the signature, the settings and the output', () => {
    const head = (def: string) => def.slice(0, def.indexOf(' as $function$'));
    expect(head(now)).toBe(head(old));
    expect(now).toContain("set jit to 'off'");
    // The days, the completeness flags and the payload are 00593's.
    const tail = (def: string) => def.slice(def.indexOf(' days as ('));
    expect(tail(now)).toBe(tail(old));
  });

  it('lists the stage’s or topic’s prompts once, as an index condition', () => {
    expect(now).toContain(
      'else public.insights_prompt_filter(p_brand_id, p_topic_id, p_intents) end as ids',
    );
    expect(now).toContain('d.prompt_id = any (tp.ids)');
    expect(now).toContain('cd.prompt_id = any (tp.ids)');
    // Not the per-row filter against the initplan's array, nor the per-row topic lookup.
    expect(old).toContain('= any ((select public.insights_prompt_filter(');
    expect(now).not.toContain('= any ((select public.insights_prompt_filter(');
    expect(now).not.toContain('exists ( select 1 from public.prompts p where p.id =');
  });

  it('reads the competitor mentions from the brand rollup without a stage or topic', () => {
    const comp = now.slice(now.indexOf(' comp_days as ('), now.indexOf(' days as ('));
    expect(comp).toMatch(
      /from public\.insights_competitor_daily cd where p_topic_id is null and p_intents is null/,
    );
    expect(comp).toMatch(
      /from public\.insights_competitor_prompt_daily cd, topic_prompts tp where \(p_topic_id is not null or p_intents is not null\)/,
    );
    // Every branch keeps the engine, region and index-usable day bounds.
    for (const branch of comp.split(' union all ')) {
      expect(branch).toContain('cd.model_used = any (p_models)');
      expect(branch).toContain('cd.region = p_region');
      expect(branch).toContain("cd.day >= (case when p_day_from is null then '-infinity'::date");
      expect(branch).toContain("cd.day <= (case when p_day_to is null then 'infinity'::date");
    }
  });
});
