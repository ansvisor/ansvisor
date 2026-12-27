import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

/**
 * 00744: the Data API's two-factor check, as the migration leaves it. Read
 * from the SQL, as the other migration tests here do: the repository has no
 * database tests.
 */

const oneLine = (sql) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const read = (name) =>
  oneLine(readFileSync(new URL(`../../../supabase/migrations/${name}`, import.meta.url), 'utf8'));

describe('00744: the two-factor check', () => {
  const sql = read('00744_two_factor_request_check.sql');

  it('only adds the function: nothing runs it yet', () => {
    expect(sql).not.toMatch(/alter role|db_pre_request =|notify pgrst/);
  });

  it('passes a request without a person and a session that entered its code', () => {
    expect(sql).toContain("v_claims ->> 'sub' is null or v_claims ->> 'aal' = 'aal2' then return;");
  });

  it('refuses the rest with a 401 when the person has a verified authenticator', () => {
    expect(sql).toContain("f.status = 'verified' and f.factor_type = 'totp'");
    expect(sql).toMatch(/raise sqlstate 'pt401' using message = 'mfa_required'/);
  });

  it('can be run by every role a request has, on a fixed search path', () => {
    expect(sql).toContain("security definer set search_path = ''");
    expect(sql).toContain(
      'grant execute on function public.require_two_factor() to anon, authenticated, service_role',
    );
  });
});

describe('00745: turning it on', () => {
  const sql = read('00745_two_factor_request_check_on.sql');
  const set = "alter role authenticator set pgrst.db_pre_request = 'public.require_two_factor'";

  it('tries the check and looks for another one before it sets the role', () => {
    const at = sql.indexOf(set);
    expect(at).toBeGreaterThan(-1);
    expect(sql.indexOf('another pre-request function is set')).toBeLessThan(at);
    expect(sql.indexOf('let a session without its code through')).toBeLessThan(at);
    expect(sql.indexOf("notify pgrst, 'reload config'")).toBeGreaterThan(at);
  });
});
