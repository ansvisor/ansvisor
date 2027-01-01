import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
const { secretIn } = await import('./ads/activity.js');

/**
 * The workspace activity log is append-only (00602), as Ads' is (00530).
 * Read from the SQL, as the other migration tests here do: the repository
 * has no database tests.
 */

const root = new URL('../../../', import.meta.url);
const raw = readFileSync(
  new URL('supabase/migrations/00602_workspace_activity_log.sql', root),
  'utf8',
);
/** Without comments, on one line. */
const sql = raw.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ');
const LOG = 'public\\.workspace_activity_log';

/** A function's body, by its name. */
const body = (name) =>
  sql.match(new RegExp(`function public\\.${name}\\(.*?\\$\\$(.*?)\\$\\$`))[1].trim();

describe('workspace_activity_log', () => {
  it('is schema and functions only: no row is backfilled', () => {
    expect(sql).not.toMatch(/insert into public\.workspace_activity_log/i);
    expect(sql).not.toMatch(/update public\.workspace_activity_log/i);
  });

  it('has the columns the page reads, a person or a brand set to null when deleted, and a workspace’s cascade', () => {
    const table = sql.match(
      /create table if not exists public\.workspace_activity_log \((.*?)\);/,
    )[1];
    for (const column of [
      'organization_id uuid not null references public.organizations (id) on delete cascade',
      'brand_id uuid references public.brands (id) on delete set null',
      'actor_id uuid references public.profiles (id) on delete set null',
      'action text not null',
      'target_type text',
      'target_id uuid',
      "details jsonb not null default '{}'::jsonb",
      'created_at timestamptz not null default now()',
    ]) {
      expect(table).toContain(column);
    }
    // A row outlives its prompt or draft.
    expect(table).not.toMatch(/target_id uuid references/);
    // The set nulls look their rows up by index.
    for (const column of ['actor_id', 'brand_id']) {
      expect(sql).toContain(
        `on public.workspace_activity_log (${column}) where ${column} is not null;`,
      );
    }
  });

  it('refuses every update, delete and truncate but the purge, a deleted workspace, person or brand', () => {
    for (const trigger of [
      `append_only before update or delete on ${LOG} for each row`,
      `no_truncate before truncate on ${LOG} for each statement`,
    ]) {
      expect(sql).toMatch(
        new RegExp(
          `create trigger workspace_activity_log_${trigger} execute function ${LOG}_append_only`,
        ),
      );
    }
    const fn = body('workspace_activity_log_append_only').replace(/ /g, '');
    // The purge: a delete, with its flag, of a row past 18 months.
    expect(fn).toMatch(
      /^beginiftg_op='DELETE'thenifcurrent_setting\('workspace\.activity_log_purge',true\)='on'andold\.created_at<now\(\)-interval'18months'thenreturnold;endif;/,
    );
    // The workspace gone: its cascade.
    expect(fn).toContain(
      'ifnotexists(select1frompublic.organizationsowhereo.id=old.organization_id)thenreturnold;endif;endif;',
    );
    // A person or a brand deleted: actor_id or brand_id to null, nothing else changed.
    expect(fn).toContain(
      "iftg_op='UPDATE'and(new.actor_idisnotdistinctfromold.actor_idornew.actor_idisnull)and(new.brand_idisnotdistinctfromold.brand_idornew.brand_idisnull)and(new.actor_idisdistinctfromold.actor_idornew.brand_idisdistinctfromold.brand_id)and(to_jsonb(new)-'actor_id'-'brand_id')=(to_jsonb(old)-'actor_id'-'brand_id')thenreturnnew;endif;raiseexception",
    );
    // The service role reads and inserts, nothing more; people read; no policy writes.
    expect(sql).toMatch(
      new RegExp(`revoke all on table ${LOG} from anon, authenticated, service_role;`),
    );
    expect(sql).toMatch(new RegExp(`grant select, insert on table ${LOG} to service_role;`));
    expect(sql).toMatch(new RegExp(`grant select on table ${LOG} to authenticated;`));
    expect(sql).not.toMatch(/grant [^;]*(update|delete|truncate|all)[^;]* on table/);
    expect(sql).not.toMatch(/create policy [^;]* for (insert|update|delete|all)/);
  });

  it('has one purge path: rows past 18 months, for the service role, run by the daily run', () => {
    expect(body('purge_workspace_activity_log')).toMatch(
      /^declare v_deleted integer; begin if p_before is null or p_before > now\(\) - interval '18 months' then raise exception .*set_config\('workspace\.activity_log_purge', 'on', true\)/,
    );
    const fn = 'function public\\.purge_workspace_activity_log\\(timestamptz, integer\\)';
    expect(sql).toMatch(new RegExp(`revoke all on ${fn} from public, anon, authenticated;`));
    expect(sql).toMatch(new RegExp(`grant execute on ${fn} to service_role;`));
    // The API server's daily run alone calls it; the web never does, nor sets its flag.
    const reaching = ['server/src/', 'web/src/'].flatMap((dir) =>
      readdirSync(new URL(dir, root), { recursive: true })
        .filter((file) => /\.(js|ts|tsx)$/.test(file) && !/\.test\./.test(file))
        .filter((file) =>
          /purge_workspace_activity_log|workspace\.activity_log_purge/.test(
            readFileSync(new URL(dir + file, root), 'utf8'),
          ),
        )
        .map((file) => dir + file),
    );
    expect(reaching).toEqual(['server/src/lib/activity-log.js']);
    const server = readFileSync(new URL('server/src/server.js', root), 'utf8');
    expect(server).toMatch(/pruneWorkspaceActivity\(\)\.catch/);
  });

  it("lets the workspace's Admins read its rows of the brands they can access, and nobody else", () => {
    expect(sql).toMatch(new RegExp(`alter table ${LOG} enable row level security;`));
    const policy = sql.match(/create policy "workspace_activity_log: admin select" (.*?);/)[1];
    expect(policy).toBe(
      "on public.workspace_activity_log for select to authenticated using ( organization_id in ( select p.organization_id from public.profiles p where p.id = auth.uid() and p.role = 'admin' ) and ( brand_id in (select public.user_brand_ids()) or (brand_id is null and (select public.user_has_all_brands())) ) )",
    );
  });

  it('refuses the keys of secrets and personal data as the writers do, and e-mails', () => {
    const key = new RegExp(raw.match(/@\.key like_regex "([^"]+)" flag "i"/)[1], 'i');
    for (const name of ['accessToken', 'client_secret', 'apiKey', 'email', 'phone', 'fullName']) {
      expect([key.test(name), secretIn({ [name]: 1 })], name).toEqual([true, name]);
    }
    for (const name of ['provider', 'role', 'brands', 'count', 'name', 'title', 'site']) {
      expect([key.test(name), secretIn({ [name]: 1 })], name).toEqual([false, null]);
    }
    expect(raw).toMatch(/@ like_regex "\[\^@\[:space:\]\]\+@/);
  });
});

describe('ip_address (00842)', () => {
  const added = readFileSync(
    new URL('supabase/migrations/00842_activity_log_ip_address.sql', root),
    'utf8',
  )
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ');
  const bodyOf = (name, from = added) =>
    from.match(new RegExp(`function public\\.${name}\\(.*?\\$\\$(.*?)\\$\\$`))[1].trim();

  it('keeps every refusal of the log, but for an address past 90 days and nothing else', () => {
    const now = bodyOf('workspace_activity_log_append_only');
    const clearing =
      " if tg_op = 'UPDATE' and current_setting('workspace.activity_log_ip_clear', true) = 'on' and old.created_at < now() - interval '90 days' and new.ip_address is null and (to_jsonb(new) - 'ip_address') = (to_jsonb(old) - 'ip_address') then return new; end if;";
    const withPerson = ' if new.actor_id is null then new.ip_address := null; end if;';
    expect(now).toContain(clearing);
    expect(now).toContain(withPerson);
    // Without those two, it is 00602's word for word.
    expect(now.replace(clearing, '').replace(withPerson, '')).toBe(
      bodyOf('workspace_activity_log_append_only', sql),
    );
  });

  it('is emptied by one function, for the service role, no sooner than 90 days', () => {
    expect(bodyOf('clear_workspace_activity_ips')).toMatch(
      /p_before > now\(\) - interval '90 days' then raise exception/,
    );
    const fn = 'function public\\.clear_workspace_activity_ips\\(timestamptz, integer\\)';
    expect(added).toMatch(new RegExp(`revoke all on ${fn} from public, anon, authenticated;`));
    expect(added).toMatch(new RegExp(`grant execute on ${fn} to service_role;`));
    expect(added).not.toMatch(/grant [^;]* on table|create policy/);
    const server = readFileSync(new URL('server/src/server.js', root), 'utf8');
    expect(server).toMatch(/clearOldActivityAddresses\(\)\.catch/);
  });
});
