import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/** 00753, read from the SQL as the other migration tests here do. */
const sql = readFileSync(
  new URL('../../../../supabase/migrations/00753_same_prompt_weeks.sql', import.meta.url),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

describe('00753: the signal pass compares the same prompts', () => {
  it('adds one function and touches no table or data', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, '');
    expect(outside).not.toMatch(/\b(insert|update|delete|alter|create (table|index))\b/);
    expect(sql.match(/create or replace function/g)).toHaveLength(1);
  });

  it('counts a pair only when both weeks hold it, on 3 days of the earlier one', () => {
    expect(sql).toContain('join sums b using (platform, prompt_id, region)');
    expect(sql).toContain('b.days >= least(3, p_prev_to - p_prev_from + 1)');
  });

  it('is the service role’s only', () => {
    expect(sql).toContain(
      'revoke all on function public.ae_same_prompt_weeks(uuid, date, date, date, date) from public, anon, authenticated',
    );
    expect(sql).toContain(
      'grant execute on function public.ae_same_prompt_weeks(uuid, date, date, date, date) to service_role',
    );
  });
});
