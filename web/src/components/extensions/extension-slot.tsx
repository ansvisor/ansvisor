'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ComponentType,
  type ReactNode,
} from 'react';
import registry from '@/extensions';
import type { NavGroup, NavItem } from '@/config/dashboard';
import { RoleContext } from '@/components/providers/role-provider';
import { usePlanContext } from '@/components/providers/plan-provider';
import { TabsContent, TabsTrigger } from '@/components/ui/tabs';
import {
  activeOf,
  extensionAccessAllowed,
  extensionHref,
  extensionSettingsKey,
  extensionText,
  onExtensionPath,
  type ExtensionSettingsKey,
  type ExtensionViewer,
} from '@/lib/extensions/access';
import type { Messages } from '@/i18n/messages';
import type {
  Extension,
  ExtensionMenuSection,
  ExtensionSettingsProps,
  ExtensionSlotEntry,
  ExtensionSlotName,
  ExtensionSlotProps,
} from '@/lib/extensions/types';

/**
 * Extension slots: the places the app renders what an active extension
 * (src/extensions) adds. The dashboard's layout decides on the server which
 * extensions are on for the workspace (lib/extensions/server.ts) and hands
 * their ids down; each place then shows only the parts the viewer's plan
 * and role allow. With none listed, or none on, every place renders nothing.
 *
 * An extension's strings come the same way, and only for the extensions on
 * for the workspace (extensionMessagesFor): they are never in the app's
 * message bundle, so a workspace an extension is off for never gets them.
 */

interface ExtensionsState {
  ids: readonly string[];
  messages: Readonly<Record<string, Messages>>;
}

const NONE: ExtensionsState = { ids: [], messages: {} };
const ExtensionsContext = createContext<ExtensionsState>(NONE);

export function ExtensionsProvider({
  ids,
  messages,
  children,
}: {
  ids: readonly string[];
  /** The strings of the extensions in `ids`, by id; none of any other. */
  messages: Readonly<Record<string, Messages>>;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ ids, messages }), [ids, messages]);
  return <ExtensionsContext.Provider value={value}>{children}</ExtensionsContext.Provider>;
}

/**
 * An active extension's string by key (dots for nesting), for the slots and
 * the extension's own components; the key itself when it has none.
 */
export function useExtensionText(): (extensionId: string, key: string) => string {
  const { messages } = useContext(ExtensionsContext);
  return useCallback(
    (extensionId: string, key: string) => extensionText(messages, extensionId, key),
    [messages],
  );
}

/** The viewer as the parts' plan and role requirements read it. */
function useViewer(): ExtensionViewer {
  const { ownPlanId } = usePlanContext();
  const { role } = useContext(RoleContext);
  return { plan: ownPlanId, role };
}

/** The extensions on for this workspace, as listed; none with an empty registry. */
export function useActiveExtensions(list: readonly Extension[] = registry): Extension[] {
  const { ids } = useContext(ExtensionsContext);
  return useMemo(() => activeOf(list, ids), [list, ids]);
}

/** A slot's entries the viewer may see, each with its extension's id. */
function useSlotEntries<N extends ExtensionSlotName>(
  name: N,
  list: readonly Extension[],
): { extensionId: string; entry: ExtensionSlotEntry<ExtensionSlotProps[N]> }[] {
  const active = useActiveExtensions(list);
  const viewer = useViewer();
  return active.flatMap((ext) =>
    ((ext.slots?.[name] ?? []) as readonly ExtensionSlotEntry<ExtensionSlotProps[N]>[])
      .filter((entry) => extensionAccessAllowed(entry, viewer))
      .map((entry) => ({ extensionId: ext.id, entry })),
  );
}

/** One place's additions, rendered as listed, with what the place hands them. */
export function ExtensionSlot<N extends ExtensionSlotName>({
  name,
  props,
  list = registry,
}: {
  name: N;
  props: ExtensionSlotProps[N];
  /** The registry; tests pass their own. */
  list?: readonly Extension[];
}) {
  const entries = useSlotEntries(name, list);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(({ extensionId, entry: { id, component: Component } }) => (
        <Component key={`${extensionId}:${id}`} {...props} />
      ))}
    </>
  );
}

/** A tab's value: unique across extensions. */
const tabValue = (extensionId: string, id: string) => `x-${extensionId}-${id}`;

/** A tab place's extra triggers, for inside its TabsList. */
export function ExtensionTabTriggers({
  name,
  list = registry,
}: {
  name: 'prompts.positions.tabs';
  list?: readonly Extension[];
}) {
  const text = useExtensionText();
  const entries = useSlotEntries(name, list);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(({ extensionId, entry }) => (
        <TabsTrigger key={tabValue(extensionId, entry.id)} value={tabValue(extensionId, entry.id)}>
          {text(extensionId, entry.labelKey ?? entry.id)}
        </TabsTrigger>
      ))}
    </>
  );
}

/** A tab place's extra panels, for inside its Tabs. */
export function ExtensionTabContents<N extends 'prompts.positions.tabs'>({
  name,
  props,
  className,
  list = registry,
}: {
  name: N;
  props: ExtensionSlotProps[N];
  className?: string;
  list?: readonly Extension[];
}) {
  const entries = useSlotEntries(name, list);
  if (entries.length === 0) return null;
  return (
    <>
      {entries.map(({ extensionId, entry: { id, component: Component } }) => (
        <TabsContent
          key={tabValue(extensionId, id)}
          value={tabValue(extensionId, id)}
          className={className}
        >
          <Component {...props} />
        </TabsContent>
      ))}
    </>
  );
}

/**
 * Visibility's extra link tabs the viewer may see: label, address, and
 * whether `currentPath` (the address open now, without its locale) is that
 * tab's page or under it, so the tab bar shows it selected.
 */
export function useExtensionLinkTabs(
  list: readonly Extension[] = registry,
  currentPath?: string | null,
): { key: string; label: string; href: string; active: boolean }[] {
  const text = useExtensionText();
  const active = useActiveExtensions(list);
  const viewer = useViewer();
  return active.flatMap((ext) =>
    (ext.visibilityTabs ?? [])
      .filter((tab) => extensionAccessAllowed(tab, viewer))
      .map((tab) => {
        const href = extensionHref(ext.id, tab.path);
        return {
          key: tabValue(ext.id, tab.id),
          label: text(ext.id, tab.labelKey),
          href,
          active: onExtensionPath(href, currentPath),
        };
      }),
  );
}

/** An extension's Settings section the viewer may see, ready for Settings' list. */
export interface ExtensionSettingsEntry {
  /** Its address part and list key (extensionSettingsKey). */
  key: ExtensionSettingsKey;
  label: string;
  component: ComponentType<ExtensionSettingsProps>;
}

/**
 * The Settings sections of the extensions on for this workspace that the
 * viewer's plan and role allow, labelled, as listed; none with an empty
 * registry or the flag off.
 */
export function useExtensionSettingsSections(
  list: readonly Extension[] = registry,
): ExtensionSettingsEntry[] {
  const text = useExtensionText();
  const active = useActiveExtensions(list);
  const { plan, role } = useViewer();
  return useMemo(
    () =>
      active.flatMap((ext) =>
        (ext.settings ?? [])
          .filter((section) => extensionAccessAllowed(section, { plan, role }))
          .map((section) => ({
            key: extensionSettingsKey(ext.id, section.id),
            label: text(ext.id, section.labelKey),
            component: section.component,
          })),
      ),
    [active, plan, role, text],
  );
}

/** The menu's titled group each section joins (config/dashboard.ts). */
const SECTION_GROUPS: Record<ExtensionMenuSection, string> = {
  analytics: 'Analytics',
  execution: 'Execution',
};

/**
 * The menu with the active extensions' items at the end of their groups,
 * labelled already (an item's title shows as it is when the menu has no key
 * for it). The same menu, unchanged, when there are none.
 */
export function useExtensionNav(
  nav: NavGroup[],
  list: readonly Extension[] = registry,
): NavGroup[] {
  const text = useExtensionText();
  const active = useActiveExtensions(list);
  const { plan, role } = useViewer();
  return useMemo(() => {
    const items = active.flatMap((ext) =>
      (ext.menu ?? [])
        .filter((item) => extensionAccessAllowed(item, { plan, role }))
        .map((item) => ({
          group: SECTION_GROUPS[item.section],
          item: {
            title: text(ext.id, item.labelKey),
            href: extensionHref(ext.id, item.path),
            icon: item.icon,
          } satisfies NavItem,
        })),
    );
    if (items.length === 0) return nav;
    return nav.map((group) => {
      const extra = items.filter((x) => x.group === group.title).map((x) => x.item);
      return extra.length ? { ...group, items: [...group.items, ...extra] } : group;
    });
  }, [nav, active, plan, role, text]);
}
