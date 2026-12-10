// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00606: client approval for Content drafts. The repository has no database
 * tests, so the SQL is read: two new tables and a function, nothing filled;
 * the links are the service role's alone (only the token's hash kept), the
 * answers readable by members who can read their draft and written by the
 * service role only, with no contact details; the request counter only
 * counts.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00606_'));
if (!file) throw new Error('no migration 00606');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const STATEMENTS = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'))
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);

const table = (name: string) =>
  STATEMENTS.find((s) => s.startsWith(`create table if not exists public.${name} (`))!;

describe('00606 applies in seconds: schema and functions only', () => {
  it('creates two tables, their indexes, a policy and a function, and fills nothing', () => {
    const allowed =
      /^(?:create table if not exists public\.content_(?:share_links|client_reviews) \(|create index if not exists content_|alter table public\.content_(?:share_links|client_reviews) enable row level security$|create policy "content_client_reviews: member select"|create or replace function public\.content_share_link_hit\(|revoke |grant |comment on |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(/\b(?:insert into|update public|delete from)\b/);
  });
});

describe('content_share_links', () => {
  const links = table('content_share_links');

  it('keeps only the token’s hash, with its draft, brand and organization', () => {
    expect(links).toContain('token_hash text not null unique');
    expect(links).not.toMatch(/\btoken text\b/);
    expect(links).toContain(
      'draft_id uuid not null references public.content_drafts(id) on delete cascade',
    );
    expect(links).toContain('brand_id uuid not null references public.brands(id)');
    expect(links).toContain('organization_id uuid not null references public.organizations(id)');
    expect(links).toContain('expires_at timestamptz not null');
    expect(links).toContain('revoked_at timestamptz');
  });

  it('is the service role’s alone: RLS on, no policy, nothing granted to members', () => {
    expect(STATEMENTS).toContain(
      'alter table public.content_share_links enable row level security',
    );
    expect(STATEMENTS.join(';')).not.toMatch(/create policy [^;]* on public\.content_share_links/);
    expect(STATEMENTS).toContain(
      'revoke all on table public.content_share_links from public, anon, authenticated',
    );
    expect(STATEMENTS.join(';')).not.toMatch(
      /grant [^;]* on table public\.content_share_links to (?:anon|authenticated)/,
    );
  });
});

describe('content_client_reviews', () => {
  const reviews = table('content_client_reviews');

  it('holds an answer, a comment and an optional name: no contact details', () => {
    expect(reviews).toContain(
      "decision text not null check (decision in ('approved', 'changes_requested'))",
    );
    expect(reviews).toContain('comment text not null default');
    expect(reviews).toContain(
      'reviewer_name text check (char_length(reviewer_name) between 1 and 80)',
    );
    expect(reviews).not.toMatch(/e_?mail|phone|contact|ip_address|user_agent/);
  });

  it('is read by members who can read its draft, and written only by the service role', () => {
    expect(STATEMENTS).toContain(
      'create policy "content_client_reviews: member select" on public.content_client_reviews for select to authenticated using (draft_id in (select d.id from public.content_drafts d))',
    );
    expect(STATEMENTS.join(';')).not.toMatch(
      /create policy [^;]* on public\.content_client_reviews for (?:insert|update|delete|all)/,
    );
    expect(STATEMENTS).toContain(
      'grant select on table public.content_client_reviews to authenticated',
    );
    expect(STATEMENTS).toContain(
      'revoke all on table public.content_client_reviews from public, anon, authenticated',
    );
  });
});

describe('content_share_link_hit', () => {
  it('only counts the link’s requests in a fixed window, for the service role', () => {
    expect(BODY).toMatch(
      /^declare .* begin update public\.content_share_links as l set hit_count = /,
    );
    expect(BODY).not.toMatch(/\b(?:insert|delete|truncate)\b/);
    expect(STATEMENTS).toContain(
      'revoke all on function public.content_share_link_hit(uuid, integer) from public, anon, authenticated',
    );
    expect(STATEMENTS).toContain(
      'grant execute on function public.content_share_link_hit(uuid, integer) to service_role',
    );
  });
});
