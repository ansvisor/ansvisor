import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00752: change_alert_cells reads one change's prompts, as the migration
 * leaves it. Read from the SQL, as the other migration tests here do: the
 * repository has no database tests.
 */

const sql = readFileSync(
  new URL('../../../supabase/migrations/00752_change_alert_cells.sql', import.meta.url),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

describe('00752: the prompts behind a sharp change', () => {
  it('adds one function and touches no table or data', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, '');
    expect(outside).not.toMatch(/\b(insert|update|delete|alter|create (table|index))\b/);
    expect(sql.match(/create or replace function/g)).toHaveLength(1);
  });

  it('keeps every read to the brand, and a competitor to its own', () => {
    expect(sql).toContain('where d.brand_id = p_brand_id and d.day between v_a_from and p_b_to');
    expect(sql).toContain('k.id::text = c.competitor_id and k.brand_id = p_brand_id');
    expect(sql).toContain('where c.brand_id = p_brand_id and c.competitor_id = p_competitor_id');
  });

  it('counts the days a prompt was really asked, as change_alert_sums does', () => {
    expect(sql).toContain(
      'count(distinct d.day) filter (where d.answer_count > d.carried_answers) as runs',
    );
  });

  it('bounds its periods and is the service role’s only', () => {
    expect(sql).toContain('p_a_to - p_a_from > 92 or p_b_to - p_b_from > 92');
    expect(sql).toMatch(
      /revoke all on function public\.change_alert_cells\([^)]*\) from public, anon, authenticated/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.change_alert_cells\([^)]*\) to service_role/,
    );
  });
});
