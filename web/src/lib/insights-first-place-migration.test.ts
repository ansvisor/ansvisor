// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00587: Overview's "Named first" and "Citation share" cards. The rollups
 * gain first_place_answers and citation_links, the refresh writes them and
 * the reads return them. The repository has no database tests, so the SQL is
 * read: each function must be its previous definition with only the new
 * fields added.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string): string => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};

const uncommented = (sql: string) => sql.replace(/--[^\n]*/g, '');
const oneLine = (sql: string) => uncommented(sql).replace(/\s+/g, ' ').trim().toLowerCase();

const RAW = read('00587_');
const TOP = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'));
const STATEMENTS = TOP.split(';')
  .map((s) => s.trim())
  .filter(Boolean);

/** A function's whole definition (header and body) in a migration, on one line. */
function definition(sql: string, name: string): string {
  const m = sql.match(
    new RegExp(String.raw`create or replace function public\.${name}\s*\([\s\S]*?\$\$;`, 'i'),
  );
  if (!m) throw new Error(`no function ${name}`);
  return oneLine(m[0]);
}

/** Takes each added fragment out of `sql` once, failing if one is missing. */
function without(sql: string, added: string[]): string {
  let out = sql;
  for (const fragment of added) {
    const f = oneLine(fragment);
    expect(out, f).toContain(f);
    out = out.replace(f, '');
  }
  return out.replace(/\s+/g, ' ').replace(/ ,/g, ',');
}
const tidy = (sql: string) => sql.replace(/\s+/g, ' ').replace(/ ,/g, ',');

const LINKS =
  "greatest(coalesce(jsonb_array_length(case when jsonb_typeof(pr.citations) = 'array' then pr.citations end), 0), coalesce(pr.citation_count, 0))";

describe('00587 applies in seconds: schema and functions only', () => {
  it('fills nothing, rewrites nothing and builds no index', () => {
    const allowed =
      /^(?:set lock_timeout = '5s'|reset lock_timeout|notify pgrst, 'reload schema'|alter table public\.insights_(?:brand|prompt)_daily add column if not exists \w+ integer, add column if not exists \w+ integer|comment on column |create or replace function |revoke )/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(TOP).not.toMatch(/\bcreate (?:unique )?index\b/);
    expect(STATEMENTS[0]).toBe("set lock_timeout = '5s'");
    expect(STATEMENTS).toContain('reset lock_timeout');
  });

  it('adds both columns, nullable, to both brand rollups', () => {
    for (const table of ['brand', 'prompt']) {
      expect(STATEMENTS).toContain(
        `alter table public.insights_${table}_daily add column if not exists first_place_answers integer, add column if not exists citation_links integer`,
      );
    }
  });
});

describe('refresh_insights_daily', () => {
  const NEW = definition(RAW, 'refresh_insights_daily');
  const OLD = definition(read('00536_'), 'refresh_insights_daily');

  it('is 00536’s refresh with only the two columns written, in both brand rollups', () => {
    const added = [
      ', first_place_answers, citation_links',
      `, count(*) filter (where pr.mention_position = 1), coalesce(sum(${LINKS}), 0)`,
      ', first_place_answers, citation_links',
      `, count(*) filter (where pr.mention_position = 1), coalesce(sum(${LINKS}), 0)`,
    ];
    expect(without(NEW, added)).toBe(tidy(OLD));
  });

  it('stays out of reach of signed-in users', () => {
    expect(STATEMENTS).toContain(
      'revoke execute on function public.refresh_insights_daily(uuid, date, date) from public, anon, authenticated',
    );
  });
});

describe('the reads', () => {
  const OLD_SQL = read('00191_');

  it('insights_aggregates_daily adds the totals and its own completeness', () => {
    const added = [
      ', d.first_place_answers, d.citation_links',
      ', d.first_place_answers, d.citation_links',
      ', coalesce(sum(first_place_answers), 0) as first_place_answers, coalesce(sum(citation_links), 0) as citation_links, not exists (select 1 from filtered where citation_links is null) as rank_complete',
      "'first_place_answers', t.first_place_answers, 'citation_links', t.citation_links, 'rank_complete', t.rank_complete,",
    ];
    expect(without(definition(RAW, 'insights_aggregates_daily'), added)).toBe(
      tidy(definition(OLD_SQL, 'insights_aggregates_daily')),
    );
  });

  it('insights_aggregates (raw answers) adds the same, always complete', () => {
    const added = [
      ', pr.citations',
      ", count(*) filter (where mention_position = 1) as first_place_answers, coalesce(sum(greatest(coalesce(jsonb_array_length( case when jsonb_typeof(citations) = 'array' then citations end), 0), coalesce(citation_count, 0))), 0) as citation_links",
      "'first_place_answers', t.first_place_answers, 'citation_links', t.citation_links, 'rank_complete', true,",
    ];
    expect(without(definition(RAW, 'insights_aggregates'), added)).toBe(
      tidy(definition(OLD_SQL, 'insights_aggregates')),
    );
  });

  it('insights_kpi_series adds them per day, leaving the other cards’ completeness alone', () => {
    const added = [
      'sum(r.first_place_answers) as first_place_answers, sum(r.citation_links) as citation_links,',
      "'rank_complete', not exists (select 1 from prompt_rows where citation_links is null),",
      "'first_place_answers', d.first_place_answers, 'citation_links', d.citation_links,",
    ];
    expect(without(definition(RAW, 'insights_kpi_series'), added)).toBe(
      tidy(definition(OLD_SQL, 'insights_kpi_series')),
    );
  });

  const OLD_SAME = read('00434_');
  const sameJson =
    "'first_place_answers', coalesce(b.first_place_answers, 0), 'citation_links', coalesce(b.citation_links, 0),";

  it('insights_same_prompt_compare (raw answers) adds them, always complete', () => {
    const added = [
      ', pr.citations',
      "count(*) filter (where mention_position = 1) as first_place_answers, coalesce(sum(greatest(coalesce(jsonb_array_length( case when jsonb_typeof(citations) = 'array' then citations end), 0), coalesce(citation_count, 0))), 0) as citation_links,",
      "'rank_complete', true,",
      sameJson,
    ];
    expect(without(definition(RAW, 'insights_same_prompt_compare'), added)).toBe(
      tidy(definition(OLD_SAME, 'insights_same_prompt_compare')),
    );
  });

  it('insights_same_prompt_compare_daily adds them with their own completeness', () => {
    const added = [
      'sum(d.first_place_answers) as first_place_answers, sum(d.citation_links) as citation_links, bool_or(d.citation_links is null) as rank_stale,',
      'sum(p.first_place_answers) as first_place_answers, sum(p.citation_links) as citation_links,',
      "'rank_complete', not exists (select 1 from per_prompt where rank_stale),",
      sameJson,
    ];
    expect(without(definition(RAW, 'insights_same_prompt_compare_daily'), added)).toBe(
      tidy(definition(OLD_SAME, 'insights_same_prompt_compare_daily')),
    );
  });

  it('are still the last definitions in schema.sql, or later ones that keep the fields', () => {
    const schema = readFileSync(
      fileURLToPath(new URL('../../../supabase/schema.sql', import.meta.url)),
      'utf8',
    ).toLowerCase();
    // 00592 (the funnel stage filter) gives the reads a last argument,
    // p_intents; 00593 rewrites some of their day bounds; 00595 has the
    // refresh set Lost this week's stored view aside; 00596 reads the KPI
    // series' competitor mentions faster; 00609 has the refresh count one
    // answer a day; 00660 counts a weekly prompt's latest answer on the days
    // between; 00688 counts each competitor's sentiment; 00708 its firsts;
    // 00718 reads the KPI series and the same prompts in one pass.
    const later: Record<string, RegExp> = {
      refresh_insights_daily: /^(00595|00609|00660|00688|00708)_/,
      insights_aggregates_daily: /^0059[23]_/,
      insights_aggregates: /^00592_/,
      insights_kpi_series: /^(0059[236]|00718)_/,
      insights_same_prompt_compare: /^00592_/,
      insights_same_prompt_compare_daily: /^(00592|00718)_/,
    };
    for (const name of [
      'refresh_insights_daily',
      'insights_aggregates_daily',
      'insights_aggregates',
      'insights_kpi_series',
      'insights_same_prompt_compare',
      'insights_same_prompt_compare_daily',
    ]) {
      const at = schema.lastIndexOf(`create or replace function public.${name}(`);
      const marker = [...schema.slice(0, at).matchAll(/^-- migrations\/(\S+\.sql)$/gm)].pop()?.[1];
      expect(marker, name).toMatch(later[name] ?? /^00587_/);
      if (!later[name]) continue;
      const next = schema.indexOf('\ncreate or replace function ', at + 1);
      const last = schema.slice(at, next < 0 ? undefined : next);
      expect(last, name).toContain('first_place_answers');
      expect(last, name).toContain('citation_links');
    }
  });
});
