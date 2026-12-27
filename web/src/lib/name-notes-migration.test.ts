import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), '../supabase/migrations');
const file = readdirSync(DIR).find((name) => name.endsWith('_prompt_result_name_notes.sql'))!;
const sql = readFileSync(join(DIR, file), 'utf8').replace(/--.*$/gm, '');

describe('the name notes table (#3533)', () => {
  it('is schema only: nothing reads or rewrites the stored answers', () => {
    expect(sql).not.toMatch(/\b(?:update|insert into|delete from)\b/i);
    expect(sql).not.toMatch(/alter table public\.prompt_results/i);
  });

  it('is read by people who may see the brand, and written by the server alone', () => {
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('grant select on table public.prompt_result_name_notes to authenticated');
    expect(sql).toContain('using (brand_id in (select public.user_brand_ids()))');
    expect(sql.match(/create policy/g)).toHaveLength(1);
  });
});
