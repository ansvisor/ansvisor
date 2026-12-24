import { scimPlanGives, type ScimContext } from '@/lib/scim/auth';
import { getScimEndpoint } from '@/lib/scim/endpoint';
import { logScimEvent } from '@/lib/scim/events';
import { SCIM_SCHEMAS } from '@/lib/scim/http';
import { createUser, patchUser, replaceUser } from '@/lib/scim/users';
import { replaceGroup } from '@/lib/scim/groups';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  DirectoryError,
  getGoogleUser,
  listGoogleGroupMembers,
  type DirectoryDeps,
  type GoogleUser,
} from '@/lib/directory/google';

/**
 * The hourly sync with a workspace's Google directory (#3701, 00687). It
 * reads first and writes after: the members of the groups an Admin picked
 * (scim_groups with external_id 'google:<id>'), then each of those people.
 * When any read fails, nothing changes. Then it applies them as a SCIM
 * client would, through lib/scim, so every SCIM rule holds:
 *
 *   * only e-mails on the workspace's company sign-in domains;
 *   * someone suspended, archived or deleted in Google, or in none of the
 *     picked groups any more, is turned off: out of the workspace and
 *     signed out, their work and history kept; never the last Admin;
 *   * a picked group's mapping gives its people a team and a role
 *     (scim_apply_access);
 *   * every change goes to the sync log.
 *
 * A sync that would turn off more than a fifth of the people (and at least
 * five) waits for an Admin instead: a group emptied or unpicked by mistake
 * shouldn't lock a company out. Only identities the sync made (external_id
 * 'google:<id>') are ever touched. Every read and write is limited to the
 * connection's workspace.
 */

export const GOOGLE_PREFIX = 'google:';
/** At or above both, a sync waits for an Admin before turning people off. */
export const REMOVAL_PAUSE_MIN = 5;
export const REMOVAL_PAUSE_SHARE = 0.2;
/** The most people one workspace syncs. */
const MAX_PEOPLE = 5000;
/** Google user reads at a time. */
const READ_CONCURRENCY = 8;
/** A sync's hold on its workspace ends after this, so a crashed one doesn't block the next. */
const LEASE_MS = 15 * 60_000;

export type SyncOutcome =
  | { status: 'ok'; added: number; removed: number; changed: number; skipped: number }
  | { status: 'paused'; removals: number }
  | { status: 'failed'; error: string }
  | { status: 'busy' }
  | { status: 'not_connected' };

interface IdentityRow {
  id: string;
  user_name: string;
  external_id: string;
  email: string | null;
  given_name: string | null;
  family_name: string | null;
  active: boolean;
}

interface PickedGroup {
  id: string;
  display_name: string;
  external_id: string;
}

const googleIdOf = (externalId: string) => externalId.slice(GOOGLE_PREFIX.length);

/** The workspace's SCIM context: its company sign-in domains. Null without company sign-in. */
async function contextFor(organizationId: string): Promise<ScimContext | null> {
  const { data, error } = await supabaseAdmin
    .from('sso_connections')
    .select('id, sso_domains!sso_domains_connection_id_fkey(domain)')
    .eq('organization_id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const domains = ((data as { sso_domains: { domain: string }[] | null }).sso_domains ?? []).map(
    (d) => d.domain.toLowerCase(),
  );
  return { organizationId, tokenId: 'google_workspace', domains };
}

/** Reads in parallel, a few at a time. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** The SCIM User Google's person is. */
function userResource(person: GoogleUser) {
  return {
    schemas: [SCIM_SCHEMAS.user],
    userName: person.email,
    externalId: `${GOOGLE_PREFIX}${person.id}`,
    name: { givenName: person.givenName, familyName: person.familyName },
    emails: [{ value: person.email, type: 'work', primary: true }],
    active: true,
  };
}

const differs = (row: IdentityRow, person: GoogleUser) =>
  !row.active ||
  row.email !== person.email ||
  row.user_name.toLowerCase() !== person.email ||
  row.given_name !== person.givenName ||
  row.family_name !== person.familyName;

async function setConnection(organizationId: string, changes: Record<string, unknown>) {
  const { error } = await supabaseAdmin
    .from('directory_connections')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('organization_id', organizationId);
  if (error) console.error('[directory] could not save the sync state', error.message);
}

/**
 * Syncs one workspace now. `confirmRemovals` is an Admin's yes to a paused
 * sync: it turns off however many people Google says left.
 */
export async function syncGoogleWorkspace(
  organizationId: string,
  options: { confirmRemovals?: boolean; deps?: DirectoryDeps } = {},
): Promise<SyncOutcome> {
  const now = new Date();
  // Take the workspace's sync, unless another one is running.
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('directory_connections')
    .update({ sync_started_at: now.toISOString() })
    .eq('organization_id', organizationId)
    .or(
      `sync_started_at.is.null,sync_started_at.lt.${new Date(now.getTime() - LEASE_MS).toISOString()}`,
    )
    .select('status, last_error, pending_removals');
  if (claimError) throw new Error(claimError.message);
  if (!claimed || claimed.length === 0) {
    const { data: exists } = await supabaseAdmin
      .from('directory_connections')
      .select('organization_id')
      .eq('organization_id', organizationId)
      .maybeSingle();
    return exists ? { status: 'busy' } : { status: 'not_connected' };
  }

  const before = claimed[0] as {
    status: string;
    last_error: string | null;
    pending_removals: number | null;
  };
  const ctx = await contextFor(organizationId);
  try {
    if (!ctx) throw new DirectoryError('no_sso');
    const outcome = await run(ctx, options);
    if (outcome.status === 'paused') {
      await setConnection(organizationId, {
        status: 'paused',
        pending_removals: outcome.removals,
        last_sync_at: now.toISOString(),
        last_error: null,
        sync_started_at: null,
      });
      // Logged once, not every hour it waits.
      if (before.status !== 'paused' || before.pending_removals !== outcome.removals) {
        await logScimEvent(ctx, 'sync_paused', {
          outcome: 'skipped',
          reason: 'many_removals',
          detail: { count: outcome.removals },
        });
      }
      return outcome;
    }
    if (outcome.status === 'ok') {
      await setConnection(organizationId, {
        status: 'ok',
        pending_removals: null,
        last_error: null,
        last_sync_at: now.toISOString(),
        last_success_at: now.toISOString(),
        sync_started_at: null,
      });
      await logScimEvent(ctx, 'sync_finished', {
        detail: {
          added: outcome.added,
          removed: outcome.removed,
          changed: outcome.changed,
          skipped: outcome.skipped,
        },
      });
    }
    return outcome;
  } catch (err) {
    const code = err instanceof DirectoryError ? err.code : 'failed';
    if (!(err instanceof DirectoryError)) console.error('[directory] sync failed', err);
    await setConnection(organizationId, {
      status: 'failed',
      last_error: code,
      last_sync_at: now.toISOString(),
      sync_started_at: null,
    });
    if (ctx && (before.status !== 'failed' || before.last_error !== code)) {
      await logScimEvent(ctx, 'sync_failed', { outcome: 'failed', reason: code });
    }
    return { status: 'failed', error: code };
  }
}

async function run(
  ctx: ScimContext,
  options: { confirmRemovals?: boolean; deps?: DirectoryDeps },
): Promise<SyncOutcome> {
  const deps = options.deps ?? {};
  const org = ctx.organizationId;

  // ── Read: Ansvisor's side ──
  const [{ data: groupRows, error: groupError }, { data: identityRows, error: identityError }] =
    await Promise.all([
      supabaseAdmin
        .from('scim_groups')
        .select('id, display_name, external_id')
        .eq('organization_id', org)
        .like('external_id', `${GOOGLE_PREFIX}%`),
      supabaseAdmin
        .from('scim_identities')
        .select('id, user_name, external_id, email, given_name, family_name, active')
        .eq('organization_id', org)
        .like('external_id', `${GOOGLE_PREFIX}%`),
    ]);
  if (groupError) throw new Error(groupError.message);
  if (identityError) throw new Error(identityError.message);
  const groups = (groupRows ?? []) as PickedGroup[];
  const identities = (identityRows ?? []) as IdentityRow[];

  // ── Read: Google's side. Any failure stops the sync before a write. ──
  const membersByGroup = new Map<string, string[]>();
  const memberIds = new Set<string>();
  for (const group of groups) {
    const members = await listGoogleGroupMembers(googleIdOf(group.external_id), deps);
    membersByGroup.set(
      group.id,
      members.map((m) => m.id),
    );
    for (const m of members) memberIds.add(m.id);
    if (memberIds.size > MAX_PEOPLE) throw new DirectoryError('too_many');
  }
  const people = (
    await mapLimit([...memberIds], READ_CONCURRENCY, (id) => getGoogleUser(id, deps))
  ).filter((p): p is GoogleUser => p !== null && p.active);
  const wanted = new Map<string, GoogleUser>();
  let skipped = 0;
  for (const person of people) {
    const domain = person.email.slice(person.email.lastIndexOf('@') + 1);
    if (ctx.domains.includes(domain)) wanted.set(person.id, person);
    else skipped++;
  }

  const byGoogleId = new Map(identities.map((row) => [googleIdOf(row.external_id), row]));
  const leaving = identities.filter(
    (row) => row.active && !wanted.has(googleIdOf(row.external_id)),
  );
  const active = identities.filter((row) => row.active).length;
  if (
    !options.confirmRemovals &&
    leaving.length >= REMOVAL_PAUSE_MIN &&
    leaving.length > active * REMOVAL_PAUSE_SHARE
  ) {
    return { status: 'paused', removals: leaving.length };
  }

  // ── Write: people first, then the groups, then whoever left. ──
  const gives = await scimPlanGives(org);
  const base = getScimEndpoint();
  let added = 0;
  let changed = 0;
  const identityFor = new Map<string, string>();
  for (const person of wanted.values()) {
    const row = byGoogleId.get(person.id);
    if (row) {
      if (!differs(row, person)) {
        identityFor.set(person.id, row.id);
        continue;
      }
      // Turning someone back on needs the plan (lib/scim refuses it otherwise).
      const res = await replaceUser(ctx, base, row.id, userResource(person));
      if (res.ok) {
        identityFor.set(person.id, row.id);
        changed++;
      } else {
        if (row.active) identityFor.set(person.id, row.id);
        skipped++;
      }
      continue;
    }
    if (!gives) {
      skipped++;
      continue;
    }
    const res = await createUser(ctx, base, userResource(person));
    if (res.status === 201) {
      const created = (await res.json()) as { id: string };
      identityFor.set(person.id, created.id);
      added++;
    } else {
      // Already there under another directory's identity, or refused.
      skipped++;
    }
  }

  // Group members give access: like SCIM's Groups, only with the plan and an
  // active subscription. Without them the sync only turns people off.
  for (const group of gives ? groups : []) {
    const members = (membersByGroup.get(group.id) ?? [])
      .map((googleId) => identityFor.get(googleId))
      .filter((id): id is string => Boolean(id));
    const res = await replaceGroup(ctx, base, group.id, {
      displayName: group.display_name,
      externalId: group.external_id,
      members: members.map((value) => ({ value })),
    });
    if (!res.ok) throw new Error(`group ${group.id}: ${res.status}`);
  }

  let removed = 0;
  for (const row of leaving) {
    const res = await patchUser(ctx, base, row.id, {
      schemas: [SCIM_SCHEMAS.patch],
      Operations: [{ op: 'replace', path: 'active', value: false }],
    });
    // The last Admin stays; 00675 logs it.
    if (res.ok) removed++;
  }

  return { status: 'ok', added, removed, changed, skipped };
}

/** Every connected workspace, one after another (the hourly cron). */
export async function syncAllGoogleWorkspaces(deps?: DirectoryDeps) {
  const { data, error } = await supabaseAdmin
    .from('directory_connections')
    .select('organization_id')
    .eq('provider', 'google_workspace');
  if (error) throw new Error(error.message);
  const results: Record<string, number> = {};
  for (const { organization_id } of (data ?? []) as { organization_id: string }[]) {
    try {
      const outcome = await syncGoogleWorkspace(organization_id, { deps });
      results[outcome.status] = (results[outcome.status] ?? 0) + 1;
    } catch (err) {
      console.error('[directory] sync crashed', organization_id, err);
      results.failed = (results.failed ?? 0) + 1;
    }
  }
  return results;
}
