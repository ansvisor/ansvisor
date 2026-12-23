import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00683: fan-out prompt suggestions, as the migration leaves them. Read from
 * the SQL, as the other migration tests here do.
 */

const RAW = readFileSync(
  new URL('../../../supabase/migrations/00683_fanout_prompt_suggestions.sql', import.meta.url),
  'utf8',
);
const oneLine = (sql) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const SQL = oneLine(RAW);
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);

describe('00683 applies in seconds: schema and functions only', () => {
  it('changes the source check and adds the candidates function, nothing else', () => {
    const allowed =
      /^(?:alter table public\.prompt_suggestions (?:drop|add|validate) constraint (?:if exists )?prompt_suggestions_source_check|comment on column public\.prompt_suggestions\.source |create or replace function public\.fanout_suggestion_candidates\(|revoke |grant |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into |\bupdate public\./);
  });

  it("keeps every source the check allowed and adds 'fanout'", () => {
    for (const source of [
      'llm',
      'heuristic',
      'gsc',
      'ga',
      'catalog',
      'business_hub',
      'chatgpt',
      'keyword_import',
      'fanout',
    ]) {
      expect(SQL).toContain(`'${source}'`);
    }
    expect(SQL).toContain('not valid');
  });

  it("reads ChatGPT's searches only, and lets only the API run it", () => {
    expect(SQL).toContain("pr.platform like 'chatgpt%'");
    expect(SQL).toContain('pr.brand_id = p_brand_id');
    expect(SQL).toContain(
      'revoke all on function public.fanout_suggestion_candidates(uuid, timestamptz, integer) from public, anon, authenticated',
    );
    expect(SQL).toContain(
      'grant execute on function public.fanout_suggestion_candidates(uuid, timestamptz, integer) to service_role',
    );
  });
});
