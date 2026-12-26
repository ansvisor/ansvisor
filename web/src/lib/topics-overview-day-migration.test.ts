// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** 00728: the Topics tab's last 24 hours take the competitors' totals from the rollups where they hold the same answers. */
const sql = readFileSync(
  resolve(process.cwd(), '../supabase/migrations/00728_topics_overview_day.sql'),
  'utf8',
);

describe('topics_overview_window under two days (00728)', () => {
  it('still refuses a brand the caller cannot open, before anything is read', () => {
    const guard = sql.indexOf('not public.can_access_brand(p_brand_id)');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(sql.indexOf('from public.'));
  });

  it('takes a day from the rollup only when it counted the same answers', () => {
    for (const same of [
      'where s.whole',
      'd.answer_count = s.answers',
      'd.max_created_at = s.last_at',
      'd.total_mentions = s.mentions',
      'd.total_citations = s.citations',
    ]) {
      expect(sql).toContain(same);
    }
    expect(sql).toContain('bool_and(n = 1 and within)');
  });

  it('opens the competitor mentions of the other answers alone', () => {
    expect(sql).toContain('not in (select s.prompt_id, s.day from settled s)');
    expect(sql.match(/pr\.competitor_mentions/g)).toHaveLength(1);
  });

  it('changes a function and nothing else', () => {
    expect(sql).not.toMatch(
      /^\s*(create\s+(unique\s+)?(index|table)|alter|insert|update|delete)\b/im,
    );
  });
});
