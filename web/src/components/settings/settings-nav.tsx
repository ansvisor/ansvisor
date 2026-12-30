'use client';

import type { ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import {
  Bell,
  Building2,
  Cpu,
  CreditCard,
  FileText,
  History,
  KeyRound,
  Languages,
  Lock,
  MessageSquare,
  PenLine,
  Plug,
  Puzzle,
  Store,
  SunMoon,
  Tag,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import {
  hasSettingsSection,
  type SettingsSection,
} from '@/app/[locale]/(dashboard)/dashboard/settings/_sections';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useCanManageMenus } from '@/components/providers/menu-access-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useExtensionSettingsSections } from '@/components/extensions/extension-slot';
import { settingsPlaceOf, useSettingsDots } from '@/components/layout/settings-dots';
import type { NavIconMotion } from '@/components/layout/nav-icon';
import type { ExtensionSettingsKey } from '@/lib/extensions/access';
import type { SettingsDot } from '@/lib/settings-dots';
import { useSettingsNavStore } from '@/stores/use-settings-nav-store';
import { useUserRole } from '@/hooks/use-user-role';

type Icon = ComponentType<{ className?: string }>;

export type SettingsNavGroupId = 'account' | 'workspace' | 'brandData' | 'chatApi';

/**
 * Settings' menu in groups, in this order (the redesign, 2026-11-30): yours
 * (Profile, Notifications, Language & time, Appearance), the workspace with
 * its people and bill, the brands, their data and connections, then Chat and
 * the keys. Every section is in one group; Team is listed while the new Chat is
 * off, Team & access while it is on.
 */
export const SETTINGS_NAV_GROUPS: readonly {
  id: SettingsNavGroupId;
  sections: readonly SettingsSection[];
}[] = [
  { id: 'account', sections: ['account', 'notifications', 'language', 'appearance'] },
  {
    id: 'workspace',
    sections: ['organization', 'team', 'roles-access', 'menu-access', 'activity-log', 'billing'],
  },
  {
    id: 'brandData',
    sections: [
      'brands',
      'integrations',
      'ai-providers',
      'content',
      'authors',
      'white-label',
      'trash',
    ],
  },
  { id: 'chatApi', sections: ['chat', 'api-keys'] },
];

/** Each section's icon, and the motion it plays on hover (globals.css). */
export const SETTINGS_ICONS: Record<SettingsSection, { icon: Icon; motion: NavIconMotion }> = {
  account: { icon: UserRound, motion: 'lift' },
  notifications: { icon: Bell, motion: 'lift' },
  language: { icon: Languages, motion: 'lift' },
  appearance: { icon: SunMoon, motion: 'lift' },
  organization: { icon: Building2, motion: 'lift' },
  team: { icon: Users, motion: 'nudge' },
  'roles-access': { icon: Users, motion: 'nudge' },
  'menu-access': { icon: Lock, motion: 'lift' },
  'activity-log': { icon: History, motion: 'lift' },
  billing: { icon: CreditCard, motion: 'lift' },
  brands: { icon: Store, motion: 'lift' },
  integrations: { icon: Plug, motion: 'plug' },
  'ai-providers': { icon: Cpu, motion: 'lift' },
  content: { icon: FileText, motion: 'write' },
  authors: { icon: PenLine, motion: 'lift' },
  'white-label': { icon: Tag, motion: 'lift' },
  trash: { icon: Trash2, motion: 'lift' },
  chat: { icon: MessageSquare, motion: 'lift' },
  'api-keys': { icon: KeyRound, motion: 'lift' },
};

/** An extension's section: one icon for all of them. */
export const EXTENSION_SETTINGS_ICON: { icon: Icon; motion: NavIconMotion } = {
  icon: Puzzle,
  motion: 'lift',
};

export interface SettingsNavItem {
  id: SettingsSection | ExtensionSettingsKey;
  label: string;
  icon: Icon;
  motion: NavIconMotion;
  /** Its Settings dot (admins and managers), or null. */
  dot: SettingsDot | null;
  /** Access requests waiting for an Admin (Team & access), 0 for none. */
  count: number;
  /** Marked new: Menu access, Brands. */
  isNew: boolean;
}

export interface SettingsNavGroup {
  id: SettingsNavGroupId | 'extensions';
  /** Its title; null for the extensions' sections, listed last under a rule. */
  title: string | null;
  items: SettingsNavItem[];
}

/**
 * The sections this viewer sees, in their groups, for the sidebar's Settings
 * menu and the page's own list on narrow screens: the same gates as ever.
 * AI Providers and Billing are the cloud's (self-host sets its AI key in its
 * env); Menu access is listed for admins and the managers they let change
 * menus; Activity log for admins; Team & access and Chat while the new Chat
 * is on, Team while it is off; an active extension's sections after the
 * app's own.
 */
export function useSettingsNav(): SettingsNavGroup[] {
  const t = useTranslations('settings');
  const { isCloud } = usePlanContext();
  const canManageMenus = useCanManageMenus();
  const chatAgentic = useChatAgentic();
  const { dots } = useSettingsDots();
  const pendingRequests = useSettingsNavStore((s) => s.pendingRequests);
  const extensionSections = useExtensionSettingsSections();
  const { canAdmin, canManage } = useUserRole();

  const labels: Record<SettingsSection, string> = {
    // Account's address, named Profile (the redesign, 2026-11-30).
    account: t('profile'),
    notifications: t('notifications'),
    language: t('languageTime.title'),
    appearance: t('appearance.title'),
    organization: t('organization'),
    team: t('team'),
    // The team is in it with the new Chat on (owner, 2026-11-09).
    'roles-access': t('nav.rolesAccess'),
    'menu-access': t('menuAccess.title'),
    'activity-log': t('activityLog.title'),
    billing: t('nav.billing'),
    brands: t('brandsSection.title'),
    integrations: t('integrations'),
    'ai-providers': t('aiProviders'),
    content: t('content.title'),
    authors: t('authors.title'),
    'white-label': t('whiteLabel.title'),
    trash: t('trash.title'),
    chat: t('chatSettings'),
    'api-keys': t('apiKeys'),
  };

  const shown = (id: SettingsSection) =>
    hasSettingsSection(id, { isCloud }) &&
    (id !== 'menu-access' || canManageMenus) &&
    // The activity log is the Admins' (00602).
    (id !== 'activity-log' || canAdmin) &&
    // Trash: the people who may delete, and so restore (#4240).
    (id !== 'trash' || canManage) &&
    ((id !== 'roles-access' && id !== 'chat') || chatAgentic) &&
    // With the new Chat on, Team is in Team & access.
    (id !== 'team' || !chatAgentic);

  const groups: SettingsNavGroup[] = SETTINGS_NAV_GROUPS.map((group) => ({
    id: group.id,
    title: t(`nav.groups.${group.id}`),
    items: group.sections.filter(shown).map((id) => {
      const place = settingsPlaceOf(id);
      return {
        id,
        label: labels[id],
        ...SETTINGS_ICONS[id],
        dot: place ? (dots[place] ?? null) : null,
        count: id === 'roles-access' ? pendingRequests : 0,
        // Brands moved here from its own page (2026-12-01).
        isNew: id === 'menu-access' || id === 'brands',
      };
    }),
  })).filter((group) => group.items.length > 0);

  if (extensionSections.length > 0) {
    groups.push({
      id: 'extensions',
      title: null,
      items: extensionSections.map((x) => ({
        id: x.key,
        label: x.label,
        ...EXTENSION_SETTINGS_ICON,
        dot: null,
        count: 0,
        isNew: false,
      })),
    });
  }
  return groups;
}
