// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00617: whether a way of measuring customers from AI visits is ready, in one
 * place (conversion_setup_facts). The repository has no database tests, so
 * the SQL is read, as for 00612.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const read = (prefix: string) => {
  const file = readdirSync(dir).find((name) => name.startsWith(prefix));
  if (!file) throw new Error(`no migration ${prefix}`);
  return readFileSync(`${dir}/${file}`, 'utf8');
};
const RAW = read('00617_');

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
  RAW.match(/create or replace function public\.conversion_setup_facts[\s\S]*?as \$\$/i)![0],
);
const SIGNATURE = 'public.conversion_setup_facts(uuid)';

describe('00617 applies in seconds: schema and functions only', () => {
  it('creates one function and fills, alters or indexes nothing', () => {
    const allowed =
      /^(?:create or replace function public\.conversion_setup_facts\(|revoke |grant |comment on function )/;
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

describe('conversion_setup_facts (00617)', () => {
  it('answers null to anyone who can’t see the brand, as ai_revenue_ledger does', () => {
    expect(BODY).toMatch(
      /^declare .*? begin if not public\.can_access_brand\(p_brand_id\) and auth\.role\(\) is distinct from 'service_role' then return null; end if;/,
    );
    expect(BODY).toContain('where b.id = p_brand_id; if not found then return null; end if;');
  });

  it('counts AI visits as AI Traffic does: the pageviews that start one', () => {
    expect(BODY).toContain(
      'select min(l.created_at) into v_first from public.ai_traffic_logs l where l.brand_id = p_brand_id and l.visit_of is null;',
    );
    expect(BODY).toContain(
      "where l.brand_id = p_brand_id and l.visit_of is null and l.created_at >= now() - interval '7 days';",
    );
  });

  it('reads each source by the brand', () => {
    // Conversions on, and one stored or a test conversion seen (00615).
    expect(BODY).toContain(
      'b.conversion_test_at is not null into v_enabled, v_ga_property, v_tested',
    );
    expect(BODY).toContain(
      "v_conversions := coalesce(v_enabled, false) and ( v_tested or exists ( select 1 from public.ai_traffic_events e where e.brand_id = p_brand_id and e.kind = 'conversion' ) );",
    );
    // A Shopify pixel order.
    expect(BODY).toContain("and e.kind = 'conversion' and e.origin = 'shopify' );");
    // Analytics connected, mapped and reporting key events or purchases from AI sessions.
    expect(BODY).toMatch(
      /v_ga := v_ga_property and exists \( .*? bi\.provider = 'google-analytics' and a\.status = 'connected' \) and exists \( select 1 from public\.ga_ai_traffic_stats g where g\.brand_id = p_brand_id and \(g\.key_events > 0 or g\.transactions > 0 or g\.purchase_revenue > 0\) \);/,
    );
    // HubSpot connected for the brand.
    expect(BODY).toMatch(
      /v_hubspot := exists \( .*? where bi\.brand_id = p_brand_id and bi\.provider = 'hubspot' and a\.status = 'connected' \);/,
    );
  });

  it('is ready when any source is, the one place that decides it', () => {
    expect(BODY).toContain("'ready', v_conversions or v_ga or v_hubspot or v_shopify ); end;");
    for (const source of ['conversions', 'google_analytics', 'hubspot', 'shopify']) {
      expect(BODY).toContain(`'${source}', v_`);
    }
  });
});
