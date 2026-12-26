// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00720: every prompt's Visibility figures in one read. The repository has no
 * database tests, so the SQL is read: it checks brand access, and carries
 * every column of prompt_visibility_summaries, whose rows it returns.
 */

const read = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../supabase/migrations/${name}`, import.meta.url)),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
const sql = read('00720_prompt_visibility_columns.sql');

describe('00720', () => {
  it('answers only a person who can access the brand', () => {
    expect(sql).toContain(
      "if auth.role() is distinct from 'service_role' and not public.can_access_brand(p_brand_id) then return null;",
    );
    expect(sql).toContain('from public, anon; grant execute');
  });

  it("carries every column of prompt_visibility_summaries' rows", () => {
    const rows = read('00434_brand_access_insights_functions.sql').match(
      /function public\.prompt_visibility_summaries\(.*?returns table ?\(([^)]*)\)/,
    );
    const columns = rows![1].split(',').map((column) => column.trim().split(' ')[0]);
    expect(columns).toHaveLength(11);
    for (const column of columns) {
      expect(sql).toContain(`'${column}', coalesce(json_agg(s.${column}), '[]'::json)`);
    }
  });
});
