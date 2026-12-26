// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00716: a large brand's prompts and stored 30 days as columns. The
 * repository has no database tests, so the SQL is read: both check brand
 * access, and the columns are every one the rows carry.
 */

const migrations = new URL('../../../supabase/migrations/', import.meta.url);
const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(name, migrations)), 'utf8')
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
const sql = read('00716_prompts_compact_reads.sql');

const body = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  return sql.slice(start, sql.indexOf('$$;', start));
};

describe('00716', () => {
  it.each(['brand_prompts_columns', 'prompt_summaries_30d_columns'])(
    '%s answers only a person who can access the brand',
    (name) => {
      expect(body(name)).toContain('security definer');
      expect(body(name)).toContain(
        "if auth.role() is distinct from 'service_role' and not public.can_access_brand(p_brand_id) then return null;",
      );
      expect(sql).toContain(
        `revoke execute on function public.${name}(uuid) from public, anon; grant execute on function public.${name}(uuid) to authenticated, service_role;`,
      );
    },
  );

  it("keeps the stored rows' 36 hours, and every column the refresh writes", () => {
    const fn = body('prompt_summaries_30d_columns');
    expect(fn).toContain("and b.computed_at > now() - interval '36 hours';");
    const insert = read('00654_prompt_summaries_prev_visibility.sql').match(
      /insert into public\.prompt_summaries_30d \( brand_id, ([^)]+)\)/,
    );
    const written = insert![1].split(',').map((column) => column.trim());
    expect(written).toHaveLength(25);
    for (const column of written) {
      expect(fn).toContain(`'${column}', coalesce(json_agg(s.${column}), '[]'::json)`);
    }
  });
});
