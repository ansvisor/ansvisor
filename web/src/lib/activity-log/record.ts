import { ACTIVITY_ACTIONS, type ActivityAction, type ActivityTargetType } from './actions';
import { currentAddress } from './client-address';

/**
 * Writes one row of the workspace's activity log (00602): who changed what,
 * and when. Server only: the table takes inserts from the service role
 * alone, and nobody may change or delete a row.
 *
 * It never throws and never holds an action up for long: a change that went
 * through is not undone, or reported as failed, because its log row wasn't
 * written. The failure is logged instead.
 *
 * details is short and safe: ids, counts, a role, a provider, a brand's
 * name, a title. A key that names a secret or a person's details, or a value
 * that looks like an e-mail address, a token or a key, is refused: the row
 * is still written, with { redacted: true } in place of the details. The
 * table's check refuses the same keys and e-mail addresses.
 */

/** Keys that name a secret or a person's details: the table's check reads the same. */
export const SECRET_KEY =
  /token|secret|passw|api_?key|authori[sz]ation|bearer|cookie|credential|private_?key|e_?mail|phone|first_?name|last_?name|full_?name|birth|ip_?addr|user_?agent/i;

/** Values that are one: an e-mail address, a JWT, an Authorization header, an API key. */
const SECRET_VALUES = [
  /[^@\s]+@[^@\s]+\.[a-z]{2,}/i,
  /\beyJ[\w-]{8,}\.[\w-]{8,}/,
  /\bbearer\s+\S/i,
  /\b(?:sk|rk|pk)[-_](?:live|test|proj|ant)[-_]/i,
];

/** The table's limit on details, in bytes. */
export const DETAILS_MAX_BYTES = 2048;
/** A text in details (a title, a prompt) is cut to this many characters. */
export const DETAIL_TEXT_MAX = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where in `value` a secret or a person's details sit (`owner.email`), or
 * null when nowhere.
 */
export function secretIn(value: unknown, path = ''): string | null {
  if (typeof value === 'string') return SECRET_VALUES.some((p) => p.test(value)) ? path : null;
  if (!value || typeof value !== 'object') return null;
  for (const [key, item] of Object.entries(value)) {
    const at = Array.isArray(value) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
    const found = (!Array.isArray(value) && SECRET_KEY.test(key) && at) || secretIn(item, at);
    if (found) return found;
  }
  return null;
}

/** A text kept short for details: trimmed, on one line, at most DETAIL_TEXT_MAX characters. */
export function detailText(value: string | null | undefined): string | undefined {
  const text = value?.replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > DETAIL_TEXT_MAX ? `${text.slice(0, DETAIL_TEXT_MAX - 1)}…` : text;
}

/**
 * details as the table takes them: without undefined values, and
 * { redacted: true } in place of details that hold a secret, a person's
 * details or more than the table's limit.
 */
export function safeDetails(details: Record<string, unknown> | undefined): {
  details: Record<string, unknown>;
  redacted: string | null;
} {
  const kept = JSON.parse(JSON.stringify(details ?? {})) as Record<string, unknown>;
  const secret = secretIn(kept);
  if (secret) return { details: { redacted: true }, redacted: secret };
  if (new TextEncoder().encode(JSON.stringify(kept)).length > DETAILS_MAX_BYTES) {
    return { details: { redacted: true }, redacted: 'size' };
  }
  return { details: kept, redacted: null };
}

export interface ActivityEntry {
  organizationId: string;
  /** Null for a workspace change (the team, a workspace's CMS). */
  brandId?: string | null;
  /** The person who made the change. */
  actorId: string | null;
  action: ActivityAction;
  target?: { type: ActivityTargetType; id?: string | null };
  details?: Record<string, unknown>;
  /**
   * Where the person was (00842). Left out: the request being answered says
   * it, when their browser made it. Null: none, for what wasn't done by the
   * person there and then. Kept on the plans with the log alone.
   */
  address?: string | null;
}

/** The row an entry is written as, or why it can't be. */
export function activityRow(entry: ActivityEntry):
  | {
      ok: true;
      row: {
        organization_id: string;
        brand_id: string | null;
        actor_id: string | null;
        action: ActivityAction;
        target_type: ActivityTargetType | null;
        target_id: string | null;
        details: Record<string, unknown>;
      };
      redacted: string | null;
    }
  | { ok: false; reason: string } {
  const uuidOrNull = (value: string | null | undefined) =>
    value && UUID.test(value) ? value : null;
  if (!uuidOrNull(entry.organizationId)) return { ok: false, reason: 'organization' };
  if (!ACTIVITY_ACTIONS.includes(entry.action)) return { ok: false, reason: 'action' };
  const { details, redacted } = safeDetails(entry.details);
  return {
    ok: true,
    row: {
      organization_id: entry.organizationId,
      brand_id: uuidOrNull(entry.brandId),
      actor_id: uuidOrNull(entry.actorId),
      action: entry.action,
      target_type: entry.target?.type ?? null,
      target_id: uuidOrNull(entry.target?.id),
      details,
    },
    redacted,
  };
}

/** How many prompts' texts a bulk change keeps in its details. */
export const BULK_TEXTS_MAX = 5;

export type PromptChange = 'added' | 'deleted' | 'paused' | 'resumed' | 'frequency_changed';

/**
 * Prompts of one brand added, deleted, paused, resumed or asked more or less
 * often, as one row: prompt.added with its text for one, prompt.bulk_added
 * with the count (and the first few texts) for more. Nothing for none.
 * `details`: what they changed to (the frequency).
 */
export async function recordPromptChange(
  change: PromptChange,
  entry: {
    organizationId: string;
    brandId: string;
    actorId: string | null;
    prompts: { id: string; text: string | null }[];
    details?: Record<string, unknown>;
  },
): Promise<boolean> {
  const { prompts } = entry;
  if (prompts.length === 0) return false;
  const one = prompts.length === 1;
  return recordActivity({
    organizationId: entry.organizationId,
    brandId: entry.brandId,
    actorId: entry.actorId,
    action: one ? `prompt.${change}` : `prompt.bulk_${change}`,
    target: { type: 'prompt', id: one ? prompts[0].id : null },
    details: one
      ? { ...entry.details, text: detailText(prompts[0].text) }
      : {
          ...entry.details,
          count: prompts.length,
          texts: prompts
            .slice(0, BULK_TEXTS_MAX)
            .map((p) => detailText(p.text))
            .filter(Boolean),
        },
  });
}

/**
 * The person signed in on a server client, for an action that hasn't read
 * them: null when there is none or it can't be read (the row is written
 * without them).
 */
export async function sessionActorId(supabase: {
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
}): Promise<string | null> {
  try {
    return (await supabase.auth.getUser()).data.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * The service-role client, imported when first needed: its module creates
 * the client as it loads, which a test of an action that logs needn't do.
 */
let adminClient: Promise<typeof import('@/lib/supabase/admin').supabaseAdmin> | null = null;
export const admin = () =>
  (adminClient ??= import('@/lib/supabase/admin').then((m) => m.supabaseAdmin));

/**
 * The address a row keeps: for a person, on the plans with the log; null
 * otherwise, or when the plan can't be read.
 */
async function addressFor(entry: ActivityEntry): Promise<string | null> {
  if (!entry.actorId || entry.address === null) return null;
  const address = entry.address ?? (await currentAddress());
  if (!address) return null;
  try {
    const [{ getOrgPlan }, { hasFeature }] = await Promise.all([
      import('@/lib/guards/plan-guard'),
      import('@/config/plans'),
    ]);
    const plan = await getOrgPlan(entry.organizationId, await admin());
    return hasFeature(plan, 'audit_log') ? address : null;
  } catch {
    return null;
  }
}

/**
 * Logs one change. Answers whether its row was written; never throws.
 *
 * The caller passes its own organization (and brand), as read for the
 * person making the change: never an id from a model's tool input.
 */
export async function recordActivity(entry: ActivityEntry): Promise<boolean> {
  try {
    const built = activityRow(entry);
    if (!built.ok) {
      console.error(`Activity log: not written (${built.reason}):`, entry.action);
      return false;
    }
    if (built.redacted) {
      console.warn(`Activity log: details left out of ${entry.action} (${built.redacted})`);
    }
    const address = await addressFor(entry);
    const { error } = await (await admin())
      .from('workspace_activity_log')
      .insert(address ? { ...built.row, ip_address: address } : built.row);
    if (error) {
      // Written already: a session's sign-in is kept once (00714).
      if (error.code === '23505') return false;
      console.error(`Activity log: could not write ${entry.action}:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`Activity log: could not write ${entry.action}:`, err);
    return false;
  }
}
