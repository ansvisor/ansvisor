// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00616: thank-you pages, their conversions (origin 'page') and the
 * functions that count them. The repository has no database tests, so the
 * SQL is read, as for the other migrations.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00616_'));
if (!file) throw new Error('no migration 00616');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Split at each `;` outside a quoted text, with the function bodies left out.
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

/** A function's whole definition, its body included, on one line. */
const fn = (name: string) => {
  const start = RAW.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no function ${name}`);
  const end = RAW.indexOf('$$;', RAW.indexOf('$$', start) + 2);
  return oneLine(RAW.slice(start, end));
};

describe('00616 applies in seconds: schema and functions only', () => {
  it('fills, rewrites and indexes nothing outside the new table', () => {
    const outside = STATEMENTS.join(';');
    expect(outside).not.toMatch(/\b(?:insert into|update public|delete from|truncate)\b/);
    expect(outside).not.toMatch(/validate constraint/);
    // The only index is the new (empty) table's own.
    expect(STATEMENTS.filter((s) => /create (?:unique )?index/.test(s))).toEqual([
      'create unique index if not exists brand_thank_you_pages_brand_key on public.brand_thank_you_pages (brand_id, match_key)',
    ]);
  });

  it('adds the conversion link without a default, a foreign key or an index', () => {
    const add = statement('alter table public.ai_traffic_events add column');
    expect(add).toBe(
      'alter table public.ai_traffic_events add column if not exists page_rule_id uuid',
    );
  });

  it('lets conversions say origin page, the checks NOT VALID so no row is read', () => {
    const origin = STATEMENTS.find((s) =>
      s.includes('add constraint ai_traffic_events_origin_check'),
    );
    expect(origin).toContain("check (origin in ('call', 'form', 'shopify', 'page')) not valid");
    const link = STATEMENTS.find((s) => s.includes('add constraint ai_traffic_events_page_rule'));
    expect(link).toContain(
      "check (page_rule_id is null or (kind = 'conversion' and origin = 'page')) not valid",
    );
  });
});

describe('brand_thank_you_pages', () => {
  it('takes the goals a conversion has, a fixed value with its currency, and a real address part', () => {
    const table = statement('create table if not exists public.brand_thank_you_pages');
    expect(table).toContain(
      "check (goal in ('signup', 'demo', 'order', 'booking', 'newsletter', 'custom'))",
    );
    expect(table).toContain('check ((value is null) = (currency is null))');
    expect(table).toContain('char_length(url_contains) between 2 and 200');
    expect(table).toContain("public.thank_you_page_key(url_contains) ~ '[[:alnum:]]'");
    expect(table).toContain(
      'match_key text generated always as (public.thank_you_page_key(url_contains)) stored',
    );
  });

  it('keeps at most 20 a brand, one insert at a time, and the database’s own author and date', () => {
    const guard = fn('guard_brand_thank_you_pages');
    expect(guard).toContain(
      "pg_advisory_xact_lock( hashtextextended('brand_thank_you_pages:' || new.brand_id::text, 0) )",
    );
    expect(guard).toMatch(/where t\.brand_id = new\.brand_id \) >= 20 then raise exception/);
    expect(guard).toContain("errcode = 'check_violation'");
    expect(guard).toContain('new.created_by := auth.uid()');
    expect(guard).toContain('new.created_by := old.created_by');
    expect(guard).toContain("errcode = '42501'");
  });

  it('lets members read and only Admins and Managers who can access the brand write', () => {
    expect(STATEMENTS).toContain(
      'alter table public.brand_thank_you_pages enable row level security',
    );
    const read = statement('create policy "brand_thank_you_pages: member read"');
    expect(read).toContain(
      'for select to authenticated using (brand_id in (select public.user_brand_ids()))',
    );
    for (const op of ['insert', 'update', 'delete']) {
      const policy = statement(`create policy "brand_thank_you_pages: admin/manager ${op}"`);
      expect(policy).toContain(`for ${op} to authenticated`);
      expect(policy).toContain("p.id = auth.uid() and p.role in ('admin', 'manager')");
      expect(policy).toContain('public.can_access_brand(brand_id)');
    }
    expect(
      statement('create or replace trigger brand_thank_you_pages_refuse_demo_brand_writes'),
    ).toContain('execute function public.refuse_demo_brand_writes()');
  });

  it('takes a removed page’s conversions with it, within its brand', () => {
    const forget = fn('forget_thank_you_page_conversions');
    expect(forget).toContain(
      "delete from public.ai_traffic_events e where e.brand_id = old.brand_id and e.kind = 'conversion' and e.page_rule_id = old.id",
    );
    expect(statement('create trigger brand_thank_you_pages_forget_conversions')).toContain(
      'after delete on public.brand_thank_you_pages',
    );
  });
});

const VISITOR_LOCK =
  "pg_advisory_xact_lock( hashtextextended('ai_traffic_events:' || p_brand_id::text || ':' || p_visitor_id, 0) )";

describe('record_thank_you_conversion (a pageview on a page)', () => {
  const record = fn('record_thank_you_conversion');

  it('reads the page by its id and brand, and still matches it, before anything', () => {
    expect(record).toContain('where r.id = p_rule_id and r.brand_id = p_brand_id');
    expect(record).toContain("strpos(lower(coalesce(p_target, '')), v_rule.match_key) = 0");
    expect(record.indexOf('r.brand_id = p_brand_id')).toBeLessThan(record.indexOf('insert into'));
  });

  it('counts once per visitor and page a UTC day', () => {
    expect(record).toContain(VISITOR_LOCK);
    expect(record).toContain(
      "e.occurred_at >= date_trunc('day', now(), 'utc') and e.kind = 'conversion' and e.page_rule_id = p_rule_id ) then return false",
    );
  });

  it('never after a call, a form or a Shopify order of the goal in the 30 minutes before', () => {
    expect(record).toContain(
      "e.occurred_at >= now() - interval '30 minutes' and e.kind = 'conversion' and e.origin in ('call', 'form', 'shopify') and e.goal = v_rule.goal ) then return false",
    );
  });

  it('keeps the visitor’s 10 conversions a day, and writes the page’s goal and fixed value', () => {
    expect(record).toMatch(/limit 10 \) recent \) >= 10 then return false/);
    expect(record).toContain(
      "p_brand_id, p_visitor_id, 'conversion', p_url, v_rule.goal, 'page', v_rule.value, v_rule.currency",
    );
  });

  it('is the server’s only', () => {
    expect(record).toContain('security definer');
    expect(record).toContain("set search_path = ''");
    expect(statement('revoke all on function public.record_thank_you_conversion(')).toContain(
      'from public, anon, authenticated',
    );
    expect(statement('grant execute on function public.record_thank_you_conversion(')).toMatch(
      /to service_role$/,
    );
  });
});

describe('drop_thank_you_conversions (a call, form or order after a page)', () => {
  const drop = fn('drop_thank_you_conversions');

  it('removes the visitor’s page conversions of the goal in the 30 minutes before, under the same lock', () => {
    expect(drop).toContain(VISITOR_LOCK);
    expect(drop).toContain(
      "delete from public.ai_traffic_events e where e.brand_id = p_brand_id and e.visitor_id = p_visitor_id and e.occurred_at >= now() - interval '30 minutes' and e.kind = 'conversion' and e.origin = 'page' and e.goal = p_goal",
    );
    expect(statement('revoke all on function public.drop_thank_you_conversions(')).toContain(
      'from public, anon, authenticated',
    );
    expect(statement('grant execute on function public.drop_thank_you_conversions(')).toMatch(
      /to service_role$/,
    );
  });
});

describe('apply_thank_you_page (a page saved counts the last 30 days)', () => {
  const apply = fn('apply_thank_you_page');
  const body = apply.slice(apply.indexOf(' begin '));

  it('lets only the brand’s Admins and Managers who can access it in, before anything', () => {
    expect(body).toMatch(
      /^ begin if auth\.uid\(\) is null or not public\.can_access_brand\(p_brand_id\) or not exists \(.*p\.role in \('admin', 'manager'\) \) then raise exception .* errcode = '42501'/,
    );
    expect(statement('revoke all on function public.apply_thank_you_page(')).toContain(
      'from public, anon',
    );
    expect(statement('grant execute on function public.apply_thank_you_page(')).toMatch(
      /to authenticated$/,
    );
  });

  it('stays within the brand, the 30-day window and 20,000 pageviews', () => {
    expect(apply).toContain("v_since timestamptz := now() - interval '30 days'");
    expect(apply).toContain('v_cap constant integer := 20000');
    expect(body).toContain('limit v_cap');
    // Every read and write of events names the brand.
    const events = body
      .split('public.ai_traffic_events ')
      .slice(1)
      .filter((part) => !part.startsWith('('));
    expect(events.length).toBeGreaterThanOrEqual(8);
    for (const part of events) {
      expect(part.slice(0, 140)).toMatch(/^\w (?:set [^;]*? )?where \w\.brand_id = p_brand_id /);
    }
  });

  it('is idempotent: the rows a pageview explains go before they are added again', () => {
    const removed = body.indexOf(
      'e.occurred_at >= v_since and strpos(e.page_key, v_rule.match_key) > 0)',
    );
    const added = body.indexOf('insert into public.ai_traffic_events');
    expect(removed).toBeGreaterThan(-1);
    expect(removed).toBeLessThan(added);
    expect(body).toContain('select distinct on (m.visitor_id, m.day)');
  });

  it('keeps the ingest’s rules: once a day per page, and the site’s own count wins', () => {
    const insert = body.slice(body.indexOf('insert into public.ai_traffic_events'));
    expect(insert).toContain("k.kind = 'conversion' and k.page_rule_id = p_rule_id");
    expect(insert).toContain(
      "c.occurred_at between f.occurred_at - interval '30 minutes' and f.occurred_at + interval '30 minutes' and c.kind = 'conversion' and c.origin in ('call', 'form', 'shopify') and c.goal = v_rule.goal",
    );
    // A row the site counted since goes too, either side of it.
    expect(body).toContain(
      "c.occurred_at between e.occurred_at - interval '30 minutes' and e.occurred_at + interval '30 minutes' and c.kind = 'conversion' and c.origin in ('call', 'form', 'shopify') and c.goal = e.goal",
    );
  });
});

describe('thank_you_page_counts', () => {
  it('reads under the caller’s own policies, within 1 to 365 days', () => {
    const counts = fn('thank_you_page_counts');
    expect(counts).not.toContain('security definer');
    expect(counts).toContain('stable');
    expect(counts).toContain('least(greatest(coalesce(p_days, 30), 1), 365)');
    expect(counts).toContain('e.brand_id = p_brand_id');
  });
});
