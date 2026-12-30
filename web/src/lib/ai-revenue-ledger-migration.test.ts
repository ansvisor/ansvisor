// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00612: AI Traffic › Revenue ledger reads the orders, forms and deals AI
 * assistants brought in one list (ai_revenue_ledger). 00614 replaces it,
 * adding Google Analytics' key events from AI sessions, so every rule of
 * 00612 is read in both; 00760 replaces that, naming the landing page of
 * Analytics' records, and 00762 it, listing an order once. The repository has no database tests, so the SQL
 * is read, as for 00611.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};

const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const SIGNATURE = 'public.ai_revenue_ledger(uuid, timestamptz, timestamptz, boolean, integer)';

/** A migration's statements, its function's head and body, and its CTEs. */
function parse(prefix: string) {
  const raw = read(prefix);
  const statements = oneLine(raw.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'))
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const body = oneLine(raw.match(/\$\$([\s\S]*?)\$\$/)![1]);
  const head = oneLine(
    raw.match(/create or replace function public\.ai_revenue_ledger[\s\S]*?as \$\$/i)![0],
  );
  /** A CTE's body, from `name as [materialized] (` to the next CTE. */
  const cte = (name: string): string => {
    const m = body.match(
      new RegExp(String.raw`\b${name} as (?:materialized )?\((.*?)\), \w+ as (?:materialized )?\(`),
    );
    if (!m) throw new Error(`no CTE ${name}`);
    return m[1];
  };
  return { raw, statements, body, head, cte };
}

describe.each(['00612', '00614', '00760', '00762'])(
  '%s applies in seconds: schema and functions only',
  (no) => {
    const { statements: STATEMENTS, body: BODY, head: HEAD } = parse(`${no}_`);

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
  },
);

describe.each(['00612', '00614', '00760', '00762'])('ai_revenue_ledger (%s)', (no) => {
  const { raw: RAW, body: BODY, cte } = parse(`${no}_`);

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

describe('ai_revenue_ledger: Google Analytics key events (00614)', () => {
  const { raw: RAW, body: BODY, cte } = parse('00614_');

  it('keeps the signature and the security it had', () => {
    const before = parse('00612_');
    expect(parse('00614_').head).toBe(before.head);
    expect(parse('00614_').statements.slice(1)).toEqual(
      before.statements.slice(1).map((s) => (s.startsWith('comment on') ? expect.any(String) : s)),
    );
  });

  it('lists key events only when the snippet and the pixel counted no conversion at all in the range', () => {
    expect(BODY).toMatch(
      /if not exists \( select 1 from public\.ai_traffic_events e where e\.brand_id = p_brand_id and e\.kind = 'conversion' and e\.occurred_at >= v_from and e\.occurred_at < v_until \) then select exists \( select 1 from public\.ga_ai_traffic_stats g where g\.brand_id = p_brand_id and g\.key_events > g\.transactions \) into v_ga_keys; end if;/,
    );
    expect(BODY).toContain('v_ga_keys boolean := false;');
    expect(cte('ga_keys')).toContain('where v_ga_keys and g.brand_id = p_brand_id');
    expect(cte('ga_keys_prev')).toContain('where v_ga_keys and g.brand_id = p_brand_id');
    // The purchases' rule is the one it had.
    expect(cte('ga_rows')).toContain('where v_ga and');
  });

  it('counts a day and platform’s key events less its purchases, leaving out those with none left', () => {
    const keys = cte('ga_keys');
    expect(keys).toContain('(sum(g.key_events) - sum(g.transactions))::bigint as key_events');
    expect(keys).toContain(
      'group by g.date, coalesce(g.platform, g.source) having sum(g.key_events) > sum(g.transactions)',
    );
    // Over the range's whole UTC days, as the purchases.
    expect(keys).toContain(
      "g.date >= coalesce(v_day_from, '-infinity'::date) and g.date <= v_day_until",
    );
    expect(cte('ga_rows')).toContain(
      "g.date >= coalesce(v_day_from, '-infinity'::date) and g.date <= v_day_until",
    );
    // The period before, counted the same way.
    expect(cte('ga_keys_prev')).toContain(
      'select sum(g.key_events) - sum(g.transactions) as key_events from public.ga_ai_traffic_stats g',
    );
    expect(cte('ga_keys_prev')).toContain(
      'group by g.date, coalesce(g.platform, g.source) having sum(g.key_events) > sum(g.transactions)',
    );
  });

  it('lists them as the purchases: a day, an AI platform, Google Analytics, no page and no amount', () => {
    expect(cte('entries')).toContain(
      "select 'ga4-key:' || k.date::text || ':' || k.platform, k.date::timestamp at time zone 'utc', 'ga_key', null, k.platform, null, null, null, 'ga4', null, null, null, k.key_events from ga_keys k",
    );
    expect(cte('entries')).toContain(
      "select 'ga4:' || g.date::text || ':' || g.platform, g.date::timestamp at time zone 'utc', 'ga_day', null, g.platform, null, g.revenue, null, 'ga4', null, null, g.purchases, null from ga_days g",
    );
    // Every other record has no key events.
    expect(cte('entries')).toContain('null::bigint as purchases, null::bigint as key_events');
    expect(BODY).toContain(
      "'purchases', l.purchases, 'key_events', l.key_events, 'change', l.change",
    );
  });

  it('counts them, by AI source, and in the totals against the period Analytics covers', () => {
    expect(BODY).toContain("'ga_key', (select count(*) from ga_keys)");
    expect(BODY).toContain('union all select k.platform from ga_keys k union all');
    expect(BODY).toContain(
      "'ga_keys', case when v_ga_keys then jsonb_build_object( 'key_events', (select coalesce(sum(k.key_events), 0) from ga_keys k), 'prev', case when v_prev_day_from is not null and v_ga_from <= v_prev_day_from then (select p.key_events from ga_keys_prev p) end ) end",
    );
    expect(BODY).toMatch(
      /if v_ga or v_ga_keys then select min\(c\.date\) into v_ga_from from public\.ga_channel_stats c where c\.brand_id = p_brand_id; end if;/,
    );
  });

  it('adds no amount from Analytics’ key events', () => {
    expect(BODY).not.toMatch(/sum\(k\.(?:value|revenue|amount)\)/);
    expect(RAW).toMatch(/minus its purchases|less its purchases/);
  });

  it('says its rules in the function’s header and comment', () => {
    const header = RAW.slice(0, RAW.indexOf('create or replace function'));
    expect(header).toContain('No double counting');
    expect(header).toMatch(/counted no\s+(?:--\s+)?conversion at all/);
    expect(RAW).toContain(
      "Google Analytics'' other key events from AI sessions by day and platform",
    );
  });
});

describe('ai_revenue_ledger: Google Analytics’ landing pages (00760)', () => {
  const { body: BODY, head, statements, cte } = parse('00760_');
  const PAGE_KEY =
    "case when g.landing_page not in ('', '(not set)') then lower(public.normalize_page_path(g.landing_page)) end";

  it('keeps the signature and the security it had', () => {
    const before = parse('00614_');
    expect(head).toBe(before.head);
    expect(statements.slice(1)).toEqual(
      before.statements.slice(1).map((s) => (s.startsWith('comment on') ? expect.any(String) : s)),
    );
  });

  it('lists purchases and key events by day, AI platform and page, so their change is found', () => {
    expect(cte('ga_rows')).toContain(`${PAGE_KEY} as page_key`);
    expect(cte('ga_days')).toContain('group by r.date, r.platform, r.page_key');
    expect(cte('ga_keys')).toContain(`${PAGE_KEY} as page_key`);
    expect(cte('ga_keys')).toContain('group by 1, 2, 3 having sum(g.key_events) >');
    // The period before, counted the same way.
    expect(cte('ga_keys_prev')).toContain(
      `group by g.date, coalesce(g.platform, g.source), ${PAGE_KEY} having`,
    );
    expect(cte('entries')).toContain("'ga_day', null, g.platform, g.page_key, g.revenue,");
    expect(cte('entries')).toContain("'ga_key', null, k.platform, k.page_key, null,");
  });

  it('keeps a refund, so the records add up to the totals, and counts Analytics’ sessions', () => {
    expect(cte('ga_days')).toContain(
      'having sum(r.transactions) > 0 or sum(r.purchase_revenue) <> 0',
    );
    expect(BODY).toContain("'sessions', (select coalesce(sum(r.sessions), 0) from ga_rows r)");
  });
});

describe('ai_revenue_ledger: an order is listed once (00762)', () => {
  const before = parse('00760_');
  const { body: BODY, head, statements, cte } = parse('00762_');

  it('leaves the snippet’s orders without a value out while Analytics’ purchases are listed', () => {
    expect(cte('conversions')).toContain("and not (v_ga and e.goal = 'order')");
  });

  it('lists the snippet’s own when Analytics has no purchase in the range', () => {
    const check = BODY.indexOf('if v_ga and exists (');
    expect(check).toBeGreaterThan(-1);
    expect(BODY.slice(check, BODY.indexOf('with conversions as'))).toContain(
      'and (g.transactions > 0 or g.purchase_revenue <> 0) ) into v_ga; end if;',
    );
  });

  it('changes nothing else', () => {
    expect(head).toBe(before.head);
    expect(statements.slice(1).filter((s) => !s.startsWith('comment on'))).toEqual(
      before.statements.slice(1).filter((s) => !s.startsWith('comment on')),
    );
    const added = BODY.slice(
      BODY.indexOf('if v_ga and exists ('),
      BODY.indexOf('into v_ga; end if;', BODY.indexOf('if v_ga and exists (')) +
        'into v_ga; end if; '.length,
    );
    expect(BODY.replace(added, '').replace(" and not (v_ga and e.goal = 'order')", '')).toBe(
      before.body,
    );
  });
});
