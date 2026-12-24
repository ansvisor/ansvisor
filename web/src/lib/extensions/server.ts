import registry from '@/extensions';
import serverRegistry from '@/extensions/server';
import type { Messages } from '@/i18n/messages';
import type { ChatTool } from '@/lib/chat/registry/define-tool';
import { extensionAccessAllowed, type ExtensionViewer } from './access';
import { extensionEnabled, extensionsOn } from './flag';
import type { Extension, ExtensionPage, ServerExtension } from './types';

/**
 * Server code only (pages, layouts, route handlers): it reads the server
 * registry and the flags. The server's side of extensions: which listed
 * ones are on for a workspace, the page a reserved address names, their
 * Chat tools and the strings of those on for a workspace. With nothing
 * listed every answer is empty, whatever the flags.
 */

/** Whether this build lists any extension and EXTENSIONS_ENABLED is on: else none is on anywhere. */
export function extensionsAvailable(list: readonly Extension[] = registry): boolean {
  return list.length > 0 && extensionsOn();
}

/** The ids of the listed extensions on for a workspace. */
export function activeExtensionIds(
  organizationId: string | null | undefined,
  list: readonly Extension[] = registry,
): string[] {
  if (list.length === 0) return [];
  return list.filter((ext) => extensionEnabled(ext.id, organizationId)).map((ext) => ext.id);
}

/**
 * The page /dashboard/x/<id>/<path>/… names, for this workspace and viewer,
 * with the segments after it; null when there is none, the extension is off,
 * or the viewer may not see it.
 */
export function resolveExtensionPage(
  slug: readonly string[],
  organizationId: string | null | undefined,
  viewer: ExtensionViewer,
  list: readonly Extension[] = registry,
  serverList: readonly ServerExtension[] = serverRegistry,
): { page: ExtensionPage; rest: string[] } | null {
  const [id, path = '', ...rest] = slug;
  if (!id || !activeExtensionIds(organizationId, list).includes(id)) return null;
  const page = serverList.find((ext) => ext.id === id)?.pages?.find((p) => p.path === path);
  if (!page || !extensionAccessAllowed(page, viewer)) return null;
  return { page, rest };
}

/** The Chat tools of the extensions on for a workspace. */
export function extensionChatTools(
  organizationId: string | null | undefined,
  list: readonly ServerExtension[] = serverRegistry,
): ChatTool[] {
  if (list.length === 0) return [];
  return list
    .filter((ext) => extensionEnabled(ext.id, organizationId))
    .flatMap((ext) => ext.chatTools ?? []);
}

/**
 * The strings of these extensions (the ones on for a workspace,
 * activeExtensionIds), by id, for the layout to hand down; none of any
 * other extension. Extension strings are never merged into the app's
 * message bundle, which every workspace gets.
 */
export function extensionMessagesFor(
  ids: readonly string[],
  list: readonly ServerExtension[] = serverRegistry,
): Record<string, Messages> {
  const out: Record<string, Messages> = {};
  if (ids.length === 0 || list.length === 0) return out;
  for (const ext of list) if (ext.messages && ids.includes(ext.id)) out[ext.id] = ext.messages;
  return out;
}
