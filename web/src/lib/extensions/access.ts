import type { TeamRole } from '@/components/providers/role-provider';
import type { PlanId } from '@/config/plans';
import type { Messages } from '@/i18n/messages';
import type { Extension, ExtensionAccess } from './types';

/** The paid plans from lowest up; self-hosted passes every requirement. */
const PLAN_RANK: Record<Exclude<PlanId, 'self_hosted'>, number> = {
  starter: 1,
  growth: 2,
  enterprise: 3,
};

/** Who is looking: the workspace's plan as the app reads it, and the person's role. */
export interface ExtensionViewer {
  plan: PlanId;
  role: TeamRole;
}

/**
 * Whether a viewer may see a part of an extension: its role is listed (or
 * none are), and its plan is at least the part's (self-hosted passes, as it
 * passes every plan gate).
 */
export function extensionAccessAllowed(access: ExtensionAccess, viewer: ExtensionViewer): boolean {
  if (access.roles && access.roles.length > 0 && !access.roles.includes(viewer.role)) return false;
  if (!access.minPlan || viewer.plan === 'self_hosted') return true;
  if (access.minPlan === 'self_hosted') return false;
  return PLAN_RANK[viewer.plan] >= PLAN_RANK[access.minPlan];
}

/** The listed extensions whose ids are active, as listed. */
export function activeOf(registry: readonly Extension[], ids: readonly string[]): Extension[] {
  if (registry.length === 0 || ids.length === 0) return [];
  return registry.filter((ext) => ids.includes(ext.id));
}

/** A Settings section's address part: /dashboard/settings/x-<extension id>-<section id>. */
export type ExtensionSettingsKey = `x-${string}`;

/** The address part of an extension's Settings section. */
export function extensionSettingsKey(id: string, sectionId: string): ExtensionSettingsKey {
  return `x-${id}-${sectionId}`;
}

/** Whether a Settings address part names an extension's section (it may name none on). */
export function isExtensionSettingsKey(
  value: string | null | undefined,
): value is ExtensionSettingsKey {
  return !!value && /^x-[a-z0-9][a-z0-9-]*$/.test(value);
}

/** An extension's path under the reserved route: /dashboard/x/<id>/<path>. */
export function extensionHref(id: string, path: string): string {
  const tail = path.replace(/^\/+/, '');
  return tail ? `/dashboard/x/${id}/${tail}` : `/dashboard/x/${id}`;
}

/**
 * Whether an address is on an extension page or under it: the page's own
 * path, or one with more segments after it. A query or a trailing slash
 * doesn't matter.
 */
export function onExtensionPath(href: string, path: string | null | undefined): boolean {
  if (!path) return false;
  const clean = (p: string) => p.split(/[?#]/)[0].replace(/\/+$/, '');
  const at = clean(path);
  const page = clean(href);
  return at === page || at.startsWith(`${page}/`);
}

/** An extension's string by key (dots for nesting) from its own messages; the key when missing. */
export function extensionText(
  messages: Readonly<Record<string, Messages>>,
  id: string,
  key: string,
): string {
  let at: Messages[string] | undefined = Object.hasOwn(messages, id) ? messages[id] : undefined;
  for (const part of key.split('.')) {
    at =
      typeof at === 'object' && !Array.isArray(at) && Object.hasOwn(at, part)
        ? at[part]
        : undefined;
  }
  return typeof at === 'string' ? at : key;
}
