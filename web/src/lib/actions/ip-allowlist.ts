'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { hasFeature } from '@/config/plans';
import { recordActivity } from '@/lib/activity-log/record';
import { getOrgPlan } from '@/lib/guards/plan-guard';
import { forgetIpAllowlist } from '@/lib/ip-allowlist/access';
import { formatCidr, matchingRange, parseCidr } from '@/lib/ip-allowlist/cidr';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';
import { IP_LABEL_MAX, IP_RULES_MAX } from '@/lib/ip-allowlist/constants';
import { readMemberEmails } from '@/lib/member-emails';
import { assertWritable } from '@/lib/subscription-guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Settings › Team & access › Sign-in & security: the workspace's IP
 * allowlist (00684, #3491). An Admin of a plan with it (ip_allowlist,
 * Enterprise) lists the addresses and CIDR ranges the dashboard, Public API
 * and MCP may be used from, and turns the list on.
 *
 * So an Admin can't lock the workspace out, the server (not only the page)
 * refuses to turn the list on unless the address this request comes from is
 * in it, and, while it's on, refuses to remove the entry that address is in.
 * Turning it off always works, on every plan and while the workspace is
 * read-only. Keyed by the Admin's own workspace from their profile, never by
 * an id from the page; written with the admin client because the table and
 * the column are server-written.
 */

export interface IpRuleView {
  id: string;
  /** The address or range as written back: 203.0.113.7, 203.0.113.0/24, 2001:db8::/32. */
  cidr: string;
  label: string;
  /** Who added it, while they're still in the workspace. */
  createdByName: string | null;
  createdAt: string;
}

export interface IpAllowlistSettings {
  /** Whether the plan lets the workspace turn a list on. */
  allowed: boolean;
  enabled: boolean;
  rules: IpRuleView[];
  /** The address this request came from, or null when it can't be read (client-ip.ts). */
  yourIp: string | null;
  /** The entry that address is in, or null. */
  yourRange: string | null;
  /** Requests refused in the last 7 days (the activity log's, at most one an hour per person). */
  refusedLast7Days: number;
}

/** A refusal's stable code, for the page to say it in the person's language. */
export type IpAllowlistRefusal =
  | 'plan'
  | 'invalid'
  | 'too_broad'
  | 'duplicate'
  | 'limit'
  | 'empty'
  | 'unknown_ip'
  | 'not_listed'
  | 'self'
  | 'not_found';

export type IpAllowlistResult = { ok: true } | { ok: false; reason: IpAllowlistRefusal };

// A stable code as the digest too (serverErrors.admin_required, LOC-008).
const adminRequired = () =>
  Object.assign(new Error('Only admins can manage the IP allowlist'), {
    code: 'admin_required',
    digest: 'admin_required',
  });

async function requireAdmin(): Promise<{ userId: string; organizationId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .single();
  const row = profile as { role: string; organization_id: string | null } | null;
  if (!row?.organization_id) throw new Error('No organization');
  if (row.role !== 'admin') throw adminRequired();
  return { userId: user.id, organizationId: row.organization_id };
}

async function requestIp(): Promise<string | null> {
  return clientIpFromHeaders(await headers());
}

async function planAllows(organizationId: string): Promise<boolean> {
  return hasFeature(await getOrgPlan(organizationId), 'ip_allowlist');
}

type RuleRow = {
  id: string;
  cidr: string;
  label: string;
  created_by: string | null;
  created_at: string;
};

async function readRules(organizationId: string): Promise<RuleRow[]> {
  const { data, error } = await supabaseAdmin
    .from('organization_ip_rules')
    .select('id, cidr, label, created_by, created_at')
    .eq('organization_id', organizationId)
    .order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as RuleRow[];
}

async function readEnabled(organizationId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('ip_allowlist_enabled')
    .eq('id', organizationId)
    .single();
  if (error) throw new Error(error.message);
  return Boolean((data as { ip_allowlist_enabled: boolean | null }).ip_allowlist_enabled);
}

/** A stored cidr as the page writes it (Postgres keeps a single address as /32 or /128). */
function shown(cidr: string): string {
  const range = parseCidr(cidr);
  return range ? formatCidr(range) : cidr;
}

function changed(organizationId: string) {
  forgetIpAllowlist(organizationId);
  revalidatePath('/dashboard/settings/team');
}

/** The workspace's list, for its Admins; null for anyone else. */
export async function getIpAllowlistSettings(): Promise<IpAllowlistSettings | null> {
  let me: { userId: string; organizationId: string };
  try {
    me = await requireAdmin();
  } catch {
    return null;
  }
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [allowed, enabled, rules, yourIp, refused] = await Promise.all([
    planAllows(me.organizationId),
    readEnabled(me.organizationId),
    readRules(me.organizationId),
    requestIp(),
    supabaseAdmin
      .from('workspace_activity_log')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', me.organizationId)
      .eq('action', 'security.ip_refused')
      .gte('created_at', since),
  ]);
  if (refused.error) throw new Error(refused.error.message);

  // Only someone still in the workspace is named: by their name, else their e-mail.
  const creatorIds = [
    ...new Set(rules.map((r) => r.created_by).filter((id): id is string => !!id)),
  ];
  const names = new Map<string, string>();
  if (creatorIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name')
      .eq('organization_id', me.organizationId)
      .in('id', creatorIds);
    if (error) throw new Error(error.message);
    const people = (data ?? []) as { id: string; full_name: string | null }[];
    const emails = await readMemberEmails(people.filter((p) => !p.full_name).map((p) => p.id));
    for (const p of people) {
      const name = p.full_name || emails.get(p.id);
      if (name) names.set(p.id, name);
    }
  }

  const ranges = rules.map((r) => r.cidr);
  const yourRange = matchingRange(yourIp, ranges);
  return {
    allowed,
    enabled,
    rules: rules.map((r) => ({
      id: r.id,
      cidr: shown(r.cidr),
      label: r.label,
      createdByName: r.created_by ? (names.get(r.created_by) ?? null) : null,
      createdAt: r.created_at,
    })),
    yourIp,
    yourRange: yourRange ? shown(yourRange) : null,
    refusedLast7Days: refused.count ?? 0,
  };
}

const addInput = z.object({
  cidr: z.string().trim().min(1).max(64),
  label: z.string().trim().max(IP_LABEL_MAX),
});

/** Adds an address or range to the list. */
export async function addIpRule(input: {
  cidr: string;
  label: string;
}): Promise<IpAllowlistResult> {
  await assertWritable();
  const me = await requireAdmin();
  const parsed = addInput.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const range = parseCidr(parsed.data.cidr);
  if (!range) return { ok: false, reason: 'invalid' };
  // /0 is every address: the same as the list being off.
  if (range.prefix === 0) return { ok: false, reason: 'too_broad' };
  if (!(await planAllows(me.organizationId))) return { ok: false, reason: 'plan' };

  const rules = await readRules(me.organizationId);
  if (rules.length >= IP_RULES_MAX) return { ok: false, reason: 'limit' };
  const cidr = formatCidr(range);
  if (rules.some((r) => shown(r.cidr) === cidr)) return { ok: false, reason: 'duplicate' };

  const { data, error } = await supabaseAdmin
    .from('organization_ip_rules')
    .insert({
      organization_id: me.organizationId,
      cidr,
      label: parsed.data.label,
      created_by: me.userId,
    })
    .select('id')
    .single();
  if (error) {
    // Another Admin added the same range a moment ago.
    if (error.code === '23505') return { ok: false, reason: 'duplicate' };
    throw new Error(error.message);
  }
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.userId,
    action: 'security.ip_rule_added',
    target: { type: 'ip_rule', id: (data as { id: string }).id },
    details: { cidr, label: parsed.data.label || undefined },
  });
  changed(me.organizationId);
  return { ok: true };
}

const idInput = z.object({ id: z.uuid() });

/**
 * Removes an entry. While the list is on, the entry the Admin's own address
 * is in can't be removed when no other entry holds it: they'd lock
 * themselves out.
 */
export async function removeIpRule(input: { id: string }): Promise<IpAllowlistResult> {
  await assertWritable();
  const me = await requireAdmin();
  const parsed = idInput.safeParse(input);
  if (!parsed.success) return { ok: false, reason: 'not_found' };

  const [rules, enabled, ip] = await Promise.all([
    readRules(me.organizationId),
    readEnabled(me.organizationId),
    requestIp(),
  ]);
  const rule = rules.find((r) => r.id === parsed.data.id);
  if (!rule) return { ok: false, reason: 'not_found' };
  if (enabled) {
    const rest = rules.filter((r) => r.id !== rule.id).map((r) => r.cidr);
    if (!matchingRange(ip, rest)) return { ok: false, reason: 'self' };
  }

  const { error } = await supabaseAdmin
    .from('organization_ip_rules')
    .delete()
    .eq('id', rule.id)
    .eq('organization_id', me.organizationId);
  if (error) throw new Error(error.message);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.userId,
    action: 'security.ip_rule_removed',
    target: { type: 'ip_rule', id: rule.id },
    details: { cidr: shown(rule.cidr), label: rule.label || undefined },
  });
  changed(me.organizationId);
  return { ok: true };
}

/**
 * Turns the list on, only when the address this request comes from is in
 * it (and can be read at all), on a plan with it.
 */
export async function enableIpAllowlist(): Promise<IpAllowlistResult> {
  await assertWritable();
  const me = await requireAdmin();
  if (!(await planAllows(me.organizationId))) return { ok: false, reason: 'plan' };
  const [rules, ip] = await Promise.all([readRules(me.organizationId), requestIp()]);
  if (rules.length === 0) return { ok: false, reason: 'empty' };
  if (!ip) return { ok: false, reason: 'unknown_ip' };
  if (
    !matchingRange(
      ip,
      rules.map((r) => r.cidr),
    )
  ) {
    return { ok: false, reason: 'not_listed' };
  }

  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ ip_allowlist_enabled: true })
    .eq('id', me.organizationId);
  if (error) throw new Error(error.message);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.userId,
    action: 'security.ip_allowlist_enabled',
    details: { count: rules.length },
  });
  changed(me.organizationId);
  return { ok: true };
}

/**
 * Turns the list off. Open on every plan and while the workspace is
 * read-only: it's how a workspace undoes the rule, and it costs nothing.
 */
export async function disableIpAllowlist(): Promise<IpAllowlistResult> {
  const me = await requireAdmin();
  const { error } = await supabaseAdmin
    .from('organizations')
    .update({ ip_allowlist_enabled: false })
    .eq('id', me.organizationId);
  if (error) throw new Error(error.message);
  await recordActivity({
    organizationId: me.organizationId,
    actorId: me.userId,
    action: 'security.ip_allowlist_disabled',
  });
  changed(me.organizationId);
  return { ok: true };
}
