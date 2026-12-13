// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SURVEY_ANSWERS } from './traffic-survey';

/**
 * 00613: the thank-you survey's answers (AI Revenue Ledger). The repository
 * has no database tests, so the SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00613_'));
if (!file) throw new Error('no migration 00613');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
// Split at each `;` outside a quoted text (the comments hold some).
const STATEMENTS = (
  oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$')).match(/(?:'(?:[^']|'')*'|[^;'])+/g) ?? []
)
  .map((s) => s.trim())
  .filter(Boolean);
const statement = (start: string) => {
  const found = STATEMENTS.find((s) => s.startsWith(start));
  if (!found) throw new Error(`no statement ${start}`);
  return found;
};

describe('00613 applies in seconds: schema and functions only', () => {
  it('adds a column, a table, its indexes and access, and a read function', () => {
    const allowed =
      /^(?:alter table public\.brands add column if not exists survey_enabled |create table if not exists public\.ai_survey_answers |create index if not exists ai_survey_answers_|alter table public\.ai_survey_answers enable row level security$|revoke |grant |drop policy if exists |create policy |comment on |create or replace function public\.brand_survey_answers\(|notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    // Nothing is filled or rewritten.
    expect(STATEMENTS.join(';')).not.toMatch(/\b(?:insert into|update public|delete from)\b/);
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('keeps the survey off by default, with a constant default (no table rewrite)', () => {
    expect(statement('alter table public.brands')).toBe(
      'alter table public.brands add column if not exists survey_enabled boolean not null default false',
    );
  });
});

describe('ai_survey_answers', () => {
  const table = statement('create table if not exists public.ai_survey_answers');

  it('takes only the answers the snippet offers', () => {
    const list = table.match(/answer in \(([^)]*)\)/)![1];
    expect(list.split(',').map((s) => s.trim().replace(/'/g, ''))).toEqual([...SURVEY_ANSWERS]);
  });

  it('keeps no name, email, IP or form content', () => {
    const columns = table
      .replace(/^create table if not exists public\.ai_survey_answers \(/, '')
      .split(/,(?![^()]*\))/)
      .map((c) => c.trim().split(' ')[0])
      .filter((c) => c && c !== 'constraint' && !c.startsWith("'"));
    expect(columns).toEqual([
      'id',
      'brand_id',
      'visitor_id',
      'answer',
      'ai_visit',
      'ai_source',
      'goal',
      'origin',
      'value',
      'currency',
      'url',
      'page_key',
      'occurred_at',
    ]);
    // Only the snippet's own conversions: Shopify's pixel shows no card.
    expect(table).toContain("origin text not null check (origin in ('call', 'form'))");
  });

  it('lets members read their brands’ answers and only the server write them', () => {
    expect(STATEMENTS).toContain('alter table public.ai_survey_answers enable row level security');
    expect(STATEMENTS).toContain(
      'revoke all on table public.ai_survey_answers from anon, authenticated',
    );
    expect(STATEMENTS).toContain('grant select on table public.ai_survey_answers to authenticated');
    const policies = STATEMENTS.filter((s) => s.startsWith('create policy'));
    expect(policies).toEqual([
      'create policy "ai_survey_answers: member read" on public.ai_survey_answers for select to authenticated using (brand_id in (select public.user_brand_ids()))',
    ]);
  });
});

describe('brand_survey_answers', () => {
  const fn = statement('create or replace function public.brand_survey_answers(');

  it('reads with the caller’s own access, and changes nothing', () => {
    expect(fn).toMatch(/\bstable\b/);
    expect(fn).toMatch(/\bsecurity invoker\b/);
    expect(fn).not.toMatch(/\bsecurity definer\b/);
    expect(fn).toContain("set search_path = ''");
    expect(BODY).toContain('from public.ai_survey_answers a where a.brand_id = p_brand_id');
  });

  it('is for signed-in members and the server only', () => {
    expect(STATEMENTS).toContain(
      'revoke all on function public.brand_survey_answers(uuid, timestamptz, timestamptz) from public, anon',
    );
    expect(STATEMENTS).toContain(
      'grant execute on function public.brand_survey_answers(uuid, timestamptz, timestamptz) to authenticated, service_role',
    );
  });
});
