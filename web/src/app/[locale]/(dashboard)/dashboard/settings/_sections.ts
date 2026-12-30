import type { ExtensionSettingsKey } from '@/lib/extensions/access';
import { qualityPhase } from '@/lib/content/quality';
import { whiteLabelOffered } from '@/lib/white-label/kit';

/**
 * Settings' sections, each with its own address (/dashboard/settings/<id>),
 * so a page or an e-mail can link straight to one: the Chat page links to AI
 * Providers when no key is set.
 */
export const SETTINGS_SECTIONS = [
  // Yours (owner, 2026-11-09: personal, then the workspace and its bill, then
  // people and access, Chat, connections and keys, then brand and content).
  // Account is Profile on the menu (the redesign, 2026-11-30); its address
  // stays, so links keep working. Language & time and Appearance are the
  // person's own too.
  'account',
  'notifications',
  'language',
  'appearance',
  // The workspace and its plan.
  'organization',
  'billing',
  // People and access. Team: its own section while the new Chat is off. With
  // it on, Team is in Team, roles & access (owner, 2026-11-09), and /team
  // opens that.
  'team',
  // Roles & access (CHAT-20 §4a): listed only while the new Chat is on, as
  // Team, roles & access: the team, its invitations, the roles and access.
  'roles-access',
  'menu-access',
  // Activity log (00602): who changed what, for Admins; Enterprise and self-host
  // have it, other plans see it locked (settings-nav lists it to Admins only).
  'activity-log',
  // Settings › Chat (CHAT-20 §5): listed only while the new Chat is on.
  'chat',
  // Brands (2026-12-01): every brand the person can see, each opening its own
  // settings at /dashboard/settings/brands/<id>. Its pages are their own
  // routes (settings/brands), not this list's [section] page.
  'brands',
  // Connections and keys.
  'integrations',
  'ai-providers',
  'api-keys',
  // Brand and content. White label (00429): where a plan can have it (whiteLabelOffered).
  'white-label',
  'content',
  'authors',
  // Trash (#4240): what was deleted in the last 30 days, for admins and
  // managers (settings-nav lists it to them only).
  'trash',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** Sections only Ansvisor Cloud has: self-host sets its AI key in env, and has no billing. */
const CLOUD_ONLY: readonly SettingsSection[] = ['ai-providers', 'billing'];

/** Content Editor Quality's Authors (CE-037): only while its phase is live. */
const hasAuthors = () => qualityPhase() >= 1;

/** Older names an address may still carry: ?tab=project, ?tab=agent. */
const RENAMED: Record<string, SettingsSection> = {
  project: 'organization',
  agent: 'ai-providers',
};

/**
 * The section an address names (the path's last part, or the older ?tab=),
 * or Account (Profile) for none, an unknown one, or one this install doesn't have.
 */
export function resolveSettingsSection(
  value: string | null | undefined,
  { isCloud }: { isCloud: boolean },
): SettingsSection {
  const name = value ? (RENAMED[value] ?? value) : null;
  const section = SETTINGS_SECTIONS.find((s) => s === name);
  if (!section || !hasSettingsSection(section, { isCloud })) return 'account';
  return section;
}

/** Whether this install shows the section. */
export function hasSettingsSection(section: SettingsSection, { isCloud }: { isCloud: boolean }) {
  if (section === 'authors' && !hasAuthors()) return false;
  // Content (trusted sources, brand rules) is always there: Site Audit's
  // Outbound authority links and Chat's memory link to it (2026-11-19). Its
  // Quality hand-off card waits for Quality's phase 2 (content-section.tsx).
  if (section === 'white-label' && !whiteLabelOffered({ isCloud })) return false;
  return isCloud || !CLOUD_ONLY.includes(section);
}

/**
 * The address of a section, from the current path: the locale prefix it may
 * carry is kept.
 */
export function settingsSectionPath(
  pathname: string,
  section: SettingsSection | ExtensionSettingsKey,
): string {
  const base = pathname.replace(/\/dashboard\/settings(\/.*)?$/, '/dashboard/settings');
  return `${base}/${section}`;
}

/**
 * Where the team is managed (owner, 2026-11-09): Team, roles & access with
 * the new Chat on, else Team. /dashboard/settings/team opens it either way.
 */
export function teamSection(chatAgentic: boolean): SettingsSection {
  return chatAgentic ? 'roles-access' : 'team';
}
