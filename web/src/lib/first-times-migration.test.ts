// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 00713: a brand's first times in AI (#3849). The repository has no database
 * tests, so the SQL is read, as for 00617.
 */

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const RAW = readFileSync(
  `${dir}/${readdirSync(dir).find((name) => name.startsWith('00713_'))}`,
  'utf8',
);
const oneLine = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const BODY = oneLine(RAW.match(/\$\$([\s\S]*?)\$\$/)![1]);
const OUTSIDE = oneLine(RAW.replace(/\$\$[\s\S]*?\$\$/g, '$$$$'));

describe('00713 brand_first_times', () => {
  it('fills nothing when it is applied', () => {
    expect(OUTSIDE).not.toMatch(/\b(?:insert into|update public|delete from|create index)\b/);
  });

  it('writes a first time once and never changes it', () => {
    expect(OUTSIDE).toContain('primary key (brand_id, kind)');
    const inserts = BODY.match(/insert into public\.brand_first_times[\s\S]*?;/g)!;
    expect(inserts).toHaveLength(6);
    for (const insert of inserts) expect(insert).toMatch(/on conflict do nothing;$/);
    expect(BODY).not.toMatch(/\b(?:update|delete|truncate)\b/);
  });

  it('answers only to who can see the brand, and never for the demo brand', () => {
    expect(BODY).toMatch(
      /begin if not public\.can_access_brand\(p_brand_id\) and auth\.role\(\) is distinct from 'service_role' then return null; end if;/,
    );
    expect(BODY).toContain('if not found or v_brand.is_demo then return null; end if;');
    expect(OUTSIDE).toContain(
      'revoke all on function public.read_brand_first_times(uuid) from public, anon;',
    );
    expect(OUTSIDE).toContain('grant select on table public.brand_first_times to authenticated;');
  });

  it('counts nothing from before the brand was added', () => {
    expect(BODY).toContain('e.brand_id = p_brand_id and e.occurred_at >= v_since');
    expect(BODY).toContain('d.brand_id = p_brand_id and d.day > v_day');
    expect(BODY).toContain('l.visit_of is null and l.created_at >= v_since');
    expect(BODY).toContain('g.brand_id = p_brand_id and g.date > v_day and g.sessions > 0');
  });

  it('keeps the visited page’s path only', () => {
    expect(BODY).toContain("'page', left(public.normalize_page_path(l.url), 1000)");
    expect(BODY).not.toMatch(/ip_address|user_agent|visitor_key|referrer/);
  });
});
