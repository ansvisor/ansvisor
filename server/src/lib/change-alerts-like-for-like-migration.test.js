import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00748: change_alert_sums counts the same prompts in both periods, as the
 * migration leaves it. Read from the SQL, as the other migration tests here
 * do: the repository has no database tests.
 */

const sql = readFileSync(
  new URL('../../../supabase/migrations/00748_change_alerts_like_for_like.sql', import.meta.url),
  'utf8',
)
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

describe('00748: sharp changes, like for like', () => {
  it('replaces one function and touches no table or data', () => {
    const outside = sql.replace(/\$\$.*?\$\$/g, '');
    expect(outside).not.toMatch(/\b(insert|update|delete|alter|create (table|index))\b/);
    expect(sql.match(/create function/g)).toHaveLength(1);
  });

  it('keeps the four windows: the last 3 and 7 days, each against the 28 before', () => {
    for (const w of [
      "('3d', 3, true, 0, 2)",
      "('base_3d', 3, false, 3, 30)",
      "('7d', 7, true, 0, 6)",
      "('base_7d', 7, false, 7, 34)",
    ]) {
      expect(sql).toContain(w);
    }
  });

  it('counts a pair only when both periods hold it, asked on 3 days of the 28', () => {
    expect(sql).toContain(
      'join pair_sums b using (reach, compare, platform, prompt_id, region) where n.recent and not b.recent and b.runs >= 3',
    );
    expect(sql).toContain('filter (where d.answer_count > d.carried_answers)');
  });

  it('is the service role’s only', () => {
    expect(sql).toContain(
      'revoke all on function public.change_alert_sums(uuid, date) from public, anon, authenticated',
    );
    expect(sql).toContain(
      'grant execute on function public.change_alert_sums(uuid, date) to service_role',
    );
  });
});
