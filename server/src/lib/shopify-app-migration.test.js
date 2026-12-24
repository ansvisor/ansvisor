import { readFileSync, readdirSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00697: the Shopify app (#1266), as the migration leaves it. Read from the
 * SQL, as the other migration tests here do.
 */

const DIR = new URL('../../../supabase/migrations/', import.meta.url);
const FILE = readdirSync(DIR).find((f) => /^\d{5}_shopify_app\.sql$/.test(f));
const SQL = readFileSync(new URL(FILE, DIR), 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();
const STATEMENTS = (SQL.match(/(?:'(?:[^']|'')*'|\$\$[\s\S]*?\$\$|[^;'$])+/g) ?? [])
  .map((s) => s.trim())
  .filter(Boolean);

describe('the Shopify app migration applies in seconds: schema only', () => {
  it('adds two tables, their indexes, a column and a status, nothing else', () => {
    const allowed =
      /^(?:create table if not exists public\.shopify_(?:installs|oauth_states) |create index if not exists shopify_|alter table public\.shopify_(?:installs|oauth_states) enable row level security$|alter table public\.catalog_sources (?:add column if not exists sync_requested_at timestamptz$|drop constraint if exists catalog_sources_last_status_check$|add constraint catalog_sources_last_status_check )|revoke |grant |comment on |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(SQL).not.toMatch(/\binsert into |\bupdate public\.|create trigger/);
  });

  it('is the service role’s alone: no person reads a grant or a state', () => {
    for (const t of ['shopify_installs', 'shopify_oauth_states']) {
      expect(SQL).toContain(`revoke all on table public.${t} from public, anon, authenticated`);
      expect(SQL).toContain(`grant all on table public.${t} to service_role`);
    }
    expect(SQL).not.toContain('create policy');
  });

  it('connects a shop once, and takes only myshopify.com domains', () => {
    expect(SQL).toMatch(/shop text not null unique/);
    expect(SQL).toMatch(/source_id uuid unique references public\.catalog_sources\(id\)/);
    expect(SQL).toContain("shop ~ '^[a-z0-9][a-z0-9-]*\\.myshopify\\.com$'");
  });

  it('keeps every earlier source status and adds disconnected', () => {
    expect(SQL).toContain(
      "last_status in ('ok', 'failed', 'format_error', 'auth_failed', 'disconnected')",
    );
  });
});
