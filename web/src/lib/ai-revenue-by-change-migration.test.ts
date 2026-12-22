// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00620: Revenue ledger › AI revenue on changed pages reads each changed
 * page's AI orders, forms and deals 30 days before the change and 30 days
 * after it (ai_revenue_by_change). The repository has no database tests, so
 * the SQL is read, as for 00612.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00620_'));
if (!file) throw new Error('no migration 00620');
const RAW = readFileSync(`${dir}/${file}`, 'utf8');

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SIGNATURE =
  'public.ai_revenue_by_change(uuid, timestamptz, timestamptz, uuid, boolean, integer)';
const STATEMENTS = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'))
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
const HEAD = oneLine(
  RAW.match(/create or replace function public\.ai_revenue_by_change[\s\S]*?as \$\$/i)![0],
);

/** A CTE's body, from `name as [materialized] (` to the next CTE. */
function cte(name: string): string {
  const m = BODY.match(
    new RegExp(String.raw`\b${name} as (?:materialized )?\((.*?)\), \w+ as (?:materialized )?\(`),
  );
  if (!m) throw new Error(`no CTE ${name}`);
  return m[1];
}

describe('00620 applies in seconds: schema and functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.ai_revenue_by_change\(|revoke |grant |comment on function |notify pgrst)/;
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

describe('ai_revenue_by_change', () => {
  it('answers null to anyone who can’t see the brand, as ai_revenue_ledger does', () => {
    expect(BODY).toMatch(
      /^declare .*? begin if not public\.can_access_brand\(p_brand_id\) and auth\.role\(\) is distinct from 'service_role' then return null; end if;/,
    );
  });

  it('reads every table by the brand, the action within it', () => {
    const ships = cte('ships');
    expect(ships).toContain('where s.brand_id = p_brand_id and s.url is not null');
    expect(ships).toContain('and (p_action_id is null or s.action_id = p_action_id)');
    expect(ships).toContain('order by s.shipped_at desc, s.id limit 500');
    expect(cte('conversions')).toContain(
      "where e.brand_id = p_brand_id and e.kind = 'conversion' and e.occurred_at >= v_from and e.occurred_at < v_now",
    );
    expect(cte('ga_rows')).toContain('g.brand_id = p_brand_id');
    expect(cte('deals')).toContain('d.brand_id = p_brand_id');
    expect(BODY).toContain(
      'left join public.actions a on a.id = l.action_id and a.brand_id = p_brand_id',
    );
  });

  it('keys pages as the ledger does, and matches records by their landing page', () => {
    expect(cte('ships')).toContain('lower(public.normalize_page_path(s.url)) as page_key');
    expect(cte('conversion_windows')).toContain('join conversions c on c.first_key = s.page_key');
    expect(cte('ga_rows')).toContain(
      'lower(public.normalize_page_path(g.landing_page)) as page_key',
    );
    expect(cte('deal_windows')).toContain('join deals d on d.landing_key = s.page_key');
  });

  it('splits each page’s records into the 30 days before the change and the 30 days after', () => {
    const conversions = cte('conversion_windows');
    expect(conversions).toContain(
      "case when c.occurred_at < s.shipped_at then 'before' else 'after' end as win",
    );
    expect(conversions).toContain(
      "c.occurred_at >= s.shipped_at - interval '30 days' and c.occurred_at < s.shipped_at + interval '30 days'",
    );
    // The after window runs to now while it fills.
    expect(cte('conversions')).toContain('e.occurred_at < v_now');
    expect(cte('deal_windows')).toContain(
      "d.occurred_at >= s.shipped_at - interval '30 days' and d.occurred_at < s.shipped_at + interval '30 days' and d.occurred_at < v_now",
    );
    // Analytics' days: the ship day opens the after window.
    expect(cte('ga_windows')).toContain(
      "case when g.date < s.ship_day then 'before' else 'after' end as win",
    );
    expect(cte('ga_windows')).toContain('g.date >= s.ship_day - 30 and g.date < s.ship_day + 30');
  });

  it('counts an order once: Analytics only when no order with a value came from the snippet', () => {
    expect(BODY).toMatch(
      /if not exists \( select 1 from public\.ai_traffic_events e where e\.brand_id = p_brand_id and e\.kind = 'conversion' and e\.goal in \('order', 'booking'\) and e\.value is not null and e\.currency is not null and e\.occurred_at >= v_from and e\.occurred_at < v_now \) then select exists \( select 1 from public\.ga_channel_stats c where c\.brand_id = p_brand_id and \(c\.purchase_revenue > 0 or c\.transactions > 0\) \) into v_ga;/,
    );
    expect(cte('ga_rows')).toContain('where v_ga and');
    // With Analytics as the orders, the snippet's own orders are left out.
    expect(cte('conversion_windows')).toContain("where c.kind = 'form' or not v_ga");
  });

  it('reads HubSpot’s won and open deals only when the caller’s plan includes them', () => {
    expect(cte('deals')).toContain('where p_deals and');
    expect(cte('deals')).toContain('and (d.is_won or not d.is_closed)');
    expect(BODY).toContain("'deals', case when p_deals then jsonb_build_object(");
  });

  it('keeps currencies apart and orders apart from deals: every amount is summed per currency', () => {
    expect(cte('order_money')).toContain(
      "from conversion_windows w where w.kind = 'order' and w.currency is not null group by w.ship_id, w.win, w.currency",
    );
    expect(cte('deal_money')).toContain('group by w.ship_id, w.win, w.status, w.currency');
    // A value counts only with its currency.
    expect(cte('conversions')).toContain(
      'case when e.currency is not null then e.value end as value',
    );
    // Nothing else adds the snippet's or HubSpot's amounts: never orders with deals.
    expect(BODY.match(/sum\(w\.(?:value|amount)\)/g)).toHaveLength(2);
    expect(BODY).not.toMatch(/sum\(w\.value\)[^;]*sum\(w\.amount\)\s*\+/);
  });

  it('lists only the changes whose page had a record, the newest first, up to the limit', () => {
    const listed = cte('listed');
    expect(listed).toContain(
      'where exists (select 1 from conversion_windows w where w.ship_id = s.id) or exists (select 1 from ga_windows w where w.ship_id = s.id) or exists (select 1 from deal_windows w where w.ship_id = s.id)',
    );
    expect(listed).toContain('order by s.shipped_at desc, s.id limit v_limit');
    expect(BODY).toContain('v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200)');
  });

  it('returns each change with its measurement, page and both windows', () => {
    for (const key of [
      "'action_no', a.action_no",
      "'page', l.page_key",
      "'outcome', m.outcome",
      "'confidence', m.confidence",
      "'effect', m.metrics -> 0 -> 'effect'",
      "'before', (select w.figures from windows w where w.ship_id = l.id and w.win = 'before')",
      "'after', (select w.figures from windows w where w.ship_id = l.id and w.win = 'after')",
      "'via', case when v_ga then 'ga4' else 'snippet' end",
      "'as_of', v_now",
    ]) {
      expect(BODY).toContain(key);
    }
    expect(BODY).toContain('left join public.impact_measurements m on m.ship_event_id = l.id');
  });

  it('is in schema.sql', () => {
    const schema = readFileSync(`${dir}/../schema.sql`, 'utf8');
    expect(schema).toContain(`-- migrations/${file}`);
  });
});
