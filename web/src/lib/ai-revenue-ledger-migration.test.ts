// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00612: AI Traffic › Revenue ledger reads the orders, forms and deals AI
 * assistants brought in one list (ai_revenue_ledger). The repository has no
 * database tests, so the SQL is read, as for 00611.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};
const RAW = read('00612_');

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
const HEAD = oneLine(
  RAW.match(/create or replace function public\.ai_revenue_ledger[\s\S]*?as \$\$/i)![0],
);
const SIGNATURE = 'public.ai_revenue_ledger(uuid, timestamptz, timestamptz, boolean, integer)';

/** A CTE's body, from `name as [materialized] (` to the next CTE. */
function cte(name: string): string {
  const m = BODY.match(
    new RegExp(String.raw`\b${name} as (?:materialized )?\((.*?)\), \w+ as (?:materialized )?\(`),
  );
  if (!m) throw new Error(`no CTE ${name}`);
  return m[1];
}

describe('00612 applies in seconds: schema and functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.ai_revenue_ledger\(|revoke |grant |comment on function |notify pgrst)/;
    expect(STATEMENTS.filter((s) => !allowed.test(s))).toEqual([]);
    expect(STATEMENTS.join(';')).not.toMatch(
      /\b(?:create (?:unique )?index|create table|alter table)\b/,
    );
    expect(BODY).not.toMatch(/\b(?:insert|update|delete|truncate)\b/);
  });

  it('is a stable read, run by members and the server only', () => {
    // STABLE: the subscription guard's coverage test reads it as a read, not a write.
    expect(HEAD).toContain('returns jsonb language plpgsql stable security definer');
    expect(HEAD).toContain("set search_path to 'public'");
    expect(STATEMENTS).toContain(`revoke all on function ${SIGNATURE} from public, anon`);
    expect(STATEMENTS).toContain(
      `grant execute on function ${SIGNATURE} to authenticated, service_role`,
    );
  });
});

describe('ai_revenue_ledger (00612)', () => {
  it('answers null to anyone who can’t see the brand, as brand_ai_pipeline does', () => {
    expect(BODY).toMatch(
      /^declare .*? begin if not public\.can_access_brand\(p_brand_id\) and auth\.role\(\) is distinct from 'service_role' then return null; end if;/,
    );
  });

  it('reads every table by the brand, through the indexes that exist', () => {
    expect(cte('conversions')).toContain(
      "where e.brand_id = p_brand_id and e.kind = 'conversion' and e.occurred_at >= v_from and e.occurred_at < v_until",
    );
    expect(cte('ga_rows')).toContain('g.brand_id = p_brand_id');
    expect(cte('deals')).toContain('d.brand_id = p_brand_id');
    expect(cte('ships')).toContain('where s.brand_id = p_brand_id');
    expect(BODY).toContain(
      'left join public.actions a on a.id = k.action_id and a.brand_id = p_brand_id',
    );
  });

  it('counts an order once: Analytics only when no order with a value came from the snippet', () => {
    expect(BODY).toMatch(
      /if not exists \( select 1 from public\.ai_traffic_events e where e\.brand_id = p_brand_id and e\.kind = 'conversion' and e\.goal in \('order', 'booking'\) and e\.value is not null and e\.currency is not null and e\.occurred_at >= v_from and e\.occurred_at < v_until \) then select exists \( select 1 from public\.ga_channel_stats c where c\.brand_id = p_brand_id and \(c\.purchase_revenue > 0 or c\.transactions > 0\) \) into v_ga;/,
    );
    expect(cte('ga_rows')).toContain('where v_ga and');
  });

  it('reads HubSpot’s deals only when the caller’s plan includes them', () => {
    expect(cte('deals')).toContain('where p_deals and');
    expect(BODY).toContain("'deals', case when p_deals then jsonb_build_object(");
  });

  it('keeps currencies apart: every amount is summed per currency', () => {
    expect(BODY).toContain(
      "select c.currency, count(*)::bigint as n, sum(c.value)::numeric as amount from conversions c where c.kind = 'order' and c.currency is not null group by c.currency",
    );
    expect(BODY).toContain(
      "select p.currency, count(*)::bigint as n, sum(p.value)::numeric as amount from prev_conversions p where p.kind = 'order' and p.currency is not null group by p.currency",
    );
    for (const status of ['won', 'open']) {
      expect(BODY).toContain(
        `select d.currency, count(*)::bigint as n, coalesce(sum(d.amount), 0)::numeric as amount from deals_in d where d.status = '${status}' group by d.currency`,
      );
    }
    // A value counts only with its currency; the top page is the main currency's.
    expect(cte('conversions')).toContain(
      'case when e.currency is not null then e.value end as value',
    );
    expect(BODY).toContain('from conversions c join main_currency mc on mc.currency = c.currency');
    // Nothing else adds the snippet's or HubSpot's amounts.
    expect(BODY.match(/sum\((?:c|p|d)\.(?:value|amount)\)/g)).toHaveLength(6);
  });

  it('ties a record to the last change on its page before it', () => {
    expect(cte('ships')).toContain('lower(public.normalize_page_path(s.url)) as page_key');
    expect(cte('linked')).toContain(
      'join ships s on s.page_key = x.landing and s.shipped_at <= x.occurred_at order by x.id, s.shipped_at desc, s.id',
    );
  });

  it('reads nothing about people: no e-mail, name or profile', () => {
    expect(RAW.toLowerCase().replace(/--[^\n]*/g, '')).not.toMatch(
      /e-?mail|profiles|auth\.users|visitor_id/,
    );
  });
});
