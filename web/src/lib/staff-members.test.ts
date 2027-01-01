// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mayInviteAdmin, memberLabel, namesMember } from './staff-members';

describe('mayInviteAdmin', () => {
  it('is for an account nobody runs, or one a brand was handed over to', () => {
    expect(mayInviteAdmin([], false)).toBe(true);
    expect(mayInviteAdmin([{ role: 'analyst' }], false)).toBe(true);
    expect(mayInviteAdmin([{ role: 'admin' }], false)).toBe(false);
    expect(mayInviteAdmin([{ role: 'admin' }], true)).toBe(true);
  });
});

it('names a person by their e-mail, else their name, else their id', () => {
  expect(memberLabel({ id: 'u1', name: 'Ada', email: 'a@b.example' })).toBe('a@b.example');
  expect(memberLabel({ id: 'u1', name: 'Ada', email: null })).toBe('Ada');
  expect(memberLabel({ id: 'u1', name: ' ', email: null })).toBe('u1');
  expect(namesMember(' A@B.example', { id: 'u1', name: null, email: 'a@b.example' })).toBe(true);
  expect(namesMember('', { id: 'u1', name: null, email: null })).toBe(false);
});

/** 00837. No database in these tests, so the newest SQL of each function is read. */
describe('the database', () => {
  const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
  const newest = (name: string) => {
    const sql = readdirSync(dir)
      .sort()
      .map((file) => readFileSync(`${dir}/${file}`, 'utf8'))
      .filter((text) => text.includes(`create or replace function public.${name}(`))
      .at(-1)!;
    const from = sql.indexOf(`create or replace function public.${name}(`);
    return sql
      .slice(from, sql.indexOf('$$;', from))
      .replace(/--[^\n]*/g, '')
      .replace(/\s+/g, ' ');
  };

  it('keeps an emptied account closed to whoever was taken out', () => {
    const guard = newest('organization_has_other_members');
    expect(guard).toContain('b.organization_id = p_org and not b.is_demo');
    expect(guard).toContain("c.organization_id = p_org and c.action = 'member_removed'");
    expect(guard).toContain('pg_trigger_depth() > 0');
  });

  it('ends every way back in with the membership', () => {
    const remove = newest('remove_account_member');
    for (const table of [
      'profiles',
      'api_keys',
      'oauth_tokens',
      'oauth_grants',
      'oauth_codes',
      'invitations',
    ]) {
      expect(remove).toContain(`update public.${table}`);
    }
    expect(remove).toContain('i.invited_by = p_user_id or lower(i.email) = v_email');
  });
});
