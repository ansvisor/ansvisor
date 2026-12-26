// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00688: each tracked competitor's sentiment, counted by the daily refresh
 * and read per brand. The repository has no database tests, so the SQL is
 * read, as for the other migrations; the migration was also tried on a local
 * Postgres.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00688_'));
if (!file) throw new Error('no migration 00688');

const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const body = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  return SQL.slice(start, SQL.indexOf('$$;', SQL.indexOf('$$', start) + 2));
};

describe('00688', () => {
  it('applies in seconds: columns with a constant default, functions, no backfill', () => {
    const outsideFunctions = SQL.replace(/\$\$.*?\$\$/g, '');
    expect(outsideFunctions).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(SQL).toContain("set lock_timeout = '5s';");
    for (const tone of ['positive', 'neutral', 'negative']) {
      expect(
        SQL.match(
          new RegExp(`add column if not exists ${tone}_count integer not null default 0`, 'g'),
        ),
      ).toHaveLength(2);
    }
    expect(SQL).not.toContain('create index');
  });

  it('keeps 00660’s refresh and counts each competitor’s tone in both competitor rollups', () => {
    const refresh = body('refresh_insights_daily');
    expect(
      refresh.match(
        /from pg_temp\.insights_carried_answers c join public\.prompt_results pr on pr\.id = c\.result_id/g,
      ),
    ).toHaveLength(4);
    expect(refresh.match(/and pr\.id <> all \(v_superseded\)/g)).toHaveLength(4);
    for (const tone of ['positive', 'neutral', 'negative']) {
      expect(
        refresh.match(
          new RegExp(`count\\(\\*\\) filter \\(where cm\\.value->>'sentiment' = '${tone}'\\)`, 'g'),
        ),
      ).toHaveLength(2);
    }
    expect(SQL).toContain(
      'revoke execute on function public.refresh_insights_daily(uuid, date, date) from public, anon, authenticated;',
    );
  });

  it('reads as the person (row-level security), never as its owner', () => {
    const read = body('competitor_sentiment_daily');
    expect(read).toContain('stable');
    expect(read).not.toContain('security definer');
    // Only the brand's live competitors.
    expect(read).toContain(
      'join public.competitors c on c.id::text = r.competitor_id and c.brand_id = p_brand_id',
    );
    expect(SQL).toMatch(
      /revoke all on function public\.competitor_sentiment_daily\([^)]*\) from public, anon;/,
    );
    expect(SQL).toMatch(
      /grant execute on function public\.competitor_sentiment_daily\([^)]*\) to authenticated, service_role;/,
    );
  });
});
